import type { Locator } from "@playwright/test";
import type {
  PomComponentManifest,
  PomManifest,
  PomMemberObservation,
} from "../../shared";
import type { PomInstanceObservation } from "../domain/pomInstance";
import { componentsOf, type PomTargetSource } from "../domain/pomTree";
import { elementText } from "../domain/elementText";
import { elementForest, type MintedRefs } from "../domain/elementForest";
import type {
  PageObjectTreeChild,
  PageObjectTreeNode,
  PageObjectTreeRead,
} from "../domain/pageObjectTreeText";
import type { PageDriver } from "./pageDriver";
import {
  ownDiagnostics,
  pageObjectCodeFailures,
} from "../domain/observationReport";
import type { PageObjectIds } from "./pageObjectIds";

/** A registered Page Object as its last observation found it. */
export type TreeRegistration = {
  id: string;
  manifest: PomManifest;
  instances: readonly PomInstanceObservation[] | undefined;
  memberObservations: readonly PomMemberObservation[];
  targetSources: readonly PomTargetSource[];
  rootMemberPaths: ReadonlySet<string>;
};

/**
 * Package-internal: the Page Object Tree of `registrations`, as their last
 * observation found them: each present Page Object, nested as the models
 * nest (a present one inside one that is not takes its place), one with a
 * root with its Page Object id, and each declared element child as the aria
 * snapshot of each element its Locator resolves to now. Ids are given in the
 * order the tree shows the roots.
 */
export async function readPageObjectTree(
  driver: Pick<PageDriver, "snapshots">,
  registrations: readonly TreeRegistration[],
  ids: PageObjectIds,
  refs: MintedRefs
): Promise<PageObjectTreeRead> {
  const pending: PendingChild[] = [];
  const threw = registrations.flatMap(
    ({ id, instances = [], memberObservations }) => [
      ...pageObjectCodeFailures(instances),
      ...ownDiagnostics(id, instances, memberObservations),
    ]
  );
  const reads = registrations.flatMap((registration) => {
    const instances = new Map(
      (registration.instances ?? []).map((instance) => [
        instance.path,
        instance,
      ])
    );
    const page = instances.get("");
    if (!page) return [];
    const read: Read = {
      pending,
      label: registration.manifest.className,
      components: componentsOf(registration.manifest),
      instances,
      sources: new Map(
        registration.targetSources.map((source) => [source.path, source])
      ),
      rootMemberPaths: registration.rootMemberPaths,
      roots: [],
    };
    return [{ read, page, manifest: registration.manifest }];
  });
  const tree: PageObjectTreeNode[] = [];
  for (const { read, page, manifest } of reads)
    tree.push(...readNodes(read, page, manifest));
  const snapshots = await Promise.all(
    pending.map(({ locator }) => driver.snapshots(locator).catch(() => []))
  );
  const forest = elementForest(
    pending.map(({ path }, index) => ({ path, elements: snapshots[index]! })),
    refs
  );
  pending.forEach(({ child, siblings }, index) => {
    child.elements = forest.refs[index]!.flatMap((ref, at) => {
      const text = ref === undefined ? "" : elementText(forest.tree, ref);
      const element = snapshots[index]![at]!.ref;
      return ref !== undefined && text.trim() ? [{ ref, text, element }] : [];
    });
    if (!child.collection && child.elements.length === 0)
      siblings.splice(siblings.indexOf(child), 1);
  });
  // One read of the ids for every root, in the order the tree shows them.
  const roots = reads.flatMap(({ read }) => read.roots);
  const given = await ids.rootsOf(
    roots.map(({ node, ref }) => ({ className: node.className, ref }))
  );
  roots.forEach(({ node }, index) => {
    const id = given[index]?.id;
    if (id) node.id = id;
  });
  return { objects: tree, tree: forest.tree, threw };
}

type MutableNode = {
  -readonly [K in keyof PageObjectTreeNode]: PageObjectTreeNode[K];
};

/** An element child of the tree, whose elements are read last. */
type PendingChild = {
  path: string;
  child: { -readonly [K in keyof ElementsChild]: ElementsChild[K] };
  locator: Locator;
  /** The children it is one of, which drop a single child with no element. */
  siblings: PageObjectTreeChild[];
};

type ElementsChild = Extract<PageObjectTreeChild, { kind: "elements" }>;

type Read = {
  /** The element children of the tree, read once it stands. */
  pending: PendingChild[];
  label: string;
  components: ReadonlyMap<string, PomComponentManifest>;
  instances: ReadonlyMap<string, PomInstanceObservation>;
  sources: ReadonlyMap<string, PomTargetSource>;
  rootMemberPaths: ReadonlySet<string>;
  /** The nodes with a root, in tree order, and the ref their root had. */
  roots: { node: MutableNode; ref: string }[];
};

const join = (prefix: string, name: string) =>
  prefix ? `${prefix}.${name}` : name;

function addRoot(
  read: Read,
  node: MutableNode,
  instance: PomInstanceObservation
) {
  const rootRef = instance.root?.present ? instance.root.ref : undefined;
  if (rootRef) read.roots.push({ node, ref: rootRef });
}

function readNode(
  read: Read,
  instance: PomInstanceObservation,
  manifest: Pick<PomComponentManifest, "members">
): PageObjectTreeNode {
  const children: PageObjectTreeChild[] = [];
  const node: MutableNode = { className: instance.className, children };
  addRoot(read, node, instance);
  for (const member of manifest.members) {
    const path = join(instance.path, member.memberName);
    const failure = instance.memberFailures.get(member.memberName);
    if (failure) {
      children.push({
        kind: "threw",
        name: member.memberName,
        error: failure.error,
      });
      continue;
    }
    if (member.kind === "locator") {
      if (read.rootMemberPaths.has(path)) continue;
      const source = read.sources.get(join(read.label, path));
      if (!source) continue;
      const child: PendingChild["child"] = {
        kind: "elements",
        name: member.memberName,
        collection: member.collection === true,
        elements: [],
      };
      children.push(child);
      read.pending.push({
        path: source.path,
        child,
        locator: source.locator,
        siblings: children,
      });
      continue;
    }
    const component = read.components.get(member.componentClassName);
    if (!component) continue;
    const instances = childInstances(read, path, member.collection === true);
    const objects = instances.flatMap((child) =>
      readNodes(read, child, component)
    );
    const [only] = instances;
    if (!member.collection && only?.present && objects[0])
      children.push({
        kind: "object",
        name: member.memberName,
        object: objects[0],
      });
    // An absent single member shows the present Page Objects inside it as
    // a list, which a change matches by id, however many there are.
    else if (member.collection || objects.length > 0)
      children.push({ kind: "objects", name: member.memberName, objects });
  }
  return node;
}

/** The instances observed at a child member's `path`: its one, or a collection's in order. */
function childInstances(
  read: Read,
  path: string,
  collection: boolean
): PomInstanceObservation[] {
  if (!collection) {
    const child = read.instances.get(path);
    return child ? [child] : [];
  }
  const children: PomInstanceObservation[] = [];
  for (
    let index = 0, child = read.instances.get(`${path}[0]`);
    child;
    child = read.instances.get(`${path}[${++index}]`)
  )
    children.push(child);
  return children;
}

/**
 * `instance` as the tree shows it: its node while it is present; else, in
 * its place, the present Page Objects inside it, since a child can be on
 * the page while the Page Object it is reached through is not (ADR-0061),
 * and its tools are listed.
 */
function readNodes(
  read: Read,
  instance: PomInstanceObservation,
  manifest: Pick<PomComponentManifest, "members">
): PageObjectTreeNode[] {
  if (instance.present) return [readNode(read, instance, manifest)];
  const nodes: PageObjectTreeNode[] = [];
  for (const member of manifest.members) {
    if (member.kind === "locator") continue;
    const failure = instance.memberFailures.get(member.memberName);
    if (failure) {
      // The child gives no Page Object to promote, and its parent is not on
      // the page, so the marker stands where the child would have gone.
      nodes.push({
        className: failure.where,
        threw: failure.error,
        children: [],
      });
      continue;
    }
    const component = read.components.get(member.componentClassName);
    if (!component) continue;
    const path = join(instance.path, member.memberName);
    for (const child of childInstances(read, path, member.collection === true))
      nodes.push(...readNodes(read, child, component));
  }
  return nodes;
}
