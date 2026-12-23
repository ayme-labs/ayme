import type { Locator } from "@playwright/test";
import type {
  PomComponentManifest,
  PomComponentMemberManifest,
  PomManifest,
  PomMemberManifest,
  PomMemberObservation,
  ToolManifest,
} from "../../shared";
import { instanceLabel } from "../domain/observationReport";
import {
  pageObjectCodeSentence,
  type PageObjectCodeFailure,
} from "../domain/pageObjectCodeFailure";
import { pageWentAway, RuntimeStateError } from "../../shared";
import { noteMemberRead, noteRegisteredPageObject } from "../../runs/domain";
import {
  absentPomRoot,
  type ObservedPomRoot,
  type PomInstanceObservation,
} from "../domain/pomInstance";
import {
  askAvailability,
  askMember,
  askPresent,
  askRoot,
} from "./pageObjectCode";
import type { PageDriver } from "./pageDriver";
import {
  componentsOf,
  rootTargetPath,
  type PageObjectObservation,
  type PomTargetSource,
  type RegisteredPomTarget,
} from "../domain/pomTree";

/**
 * Package-internal: the elements `sources` hold now, named by Structural
 * Ref, in their order. A locator that cannot be resolved holds none; its
 * observation says why. Each element of a Locator collection is at its index
 * and named by its `nth` locator.
 */
export async function resolveTargets(
  driver: PageDriver,
  sources: readonly PomTargetSource[]
): Promise<RegisteredPomTarget[]> {
  // Each locator once: a member's root is also a source of its own.
  const resolved = new Map<Locator, Promise<string[]>>();
  const refsOf = (locator: Locator) => {
    let refs = resolved.get(locator);
    if (!refs) {
      refs = driver.refs(locator).catch(() => []);
      resolved.set(locator, refs);
    }
    return refs;
  };
  const found = await Promise.all(
    sources.map(async ({ path, locator, root, collection }) => {
      const refs = await refsOf(locator);
      if (root && isRootRef(refs, await refsOf(root))) return [];
      if (collection)
        return refs.map((ref, index) => ({
          path: `${path}[${index}]`,
          ref,
          locator: locator.nth(index).toString(),
        }));
      const name = locator.toString();
      return refs.map((ref) => ({ path, ref, locator: name }));
    })
  );
  return found.flat();
}

/**
 * Package-internal: observes the registered Page Object `instance` of
 * `manifest` once, reading the page through `driver`: its instances, its
 * members, and the elements they hold. It reads the page and the Page
 * Objects only; what to log is the caller's. A read that fails leaves the
 * Page Object absent, with a diagnostic that names it and the error, so it
 * fails no other Page Object's read. One the page went away under rejects:
 * it says nothing about the Page Object, and the Session names the load only
 * for a listing that fails.
 */
export async function observePageObject(
  driver: PageDriver,
  instance: object,
  manifest: PomManifest,
  projectDir?: string
): Promise<PageObjectObservation> {
  try {
    return await walkPageObject(driver, instance, manifest, projectDir);
  } catch (error) {
    if (pageWentAway(error)) throw error;
    return {
      instances: [],
      memberObservations: [
        rootObservation("", `${manifest.className}: ${errorMessage(error)}`),
      ],
      targetSources: [],
      rootMemberPaths: new Set(),
    };
  }
}

async function walkPageObject(
  driver: PageDriver,
  instance: object,
  manifest: PomManifest,
  projectDir: string | undefined
): Promise<PageObjectObservation> {
  // An Interaction names its member from the Page Object it was read from.
  noteRegisteredPageObject(instance, manifest.className);
  const walk: Walk = {
    driver,
    projectDir,
    label: manifest.className,
    components: componentsOf(manifest),
    instances: [],
    memberObservations: [],
    targetSources: [],
    rootMemberPaths: new Set(),
  };
  const place: InstancePlace = {
    path: "",
    className: manifest.className,
    present: true,
    page: true,
  };
  const page = await observeInstance(walk, instance, manifest.tools, place);
  if (page.walk)
    await walkMembers(walk, page.observed, manifest.members, [
      await passed(walk, page.observed),
    ]);
  return {
    instances: walk.instances,
    memberObservations: walk.memberObservations,
    targetSources: walk.targetSources,
    rootMemberPaths: walk.rootMemberPaths,
  };
}

/** One walk over a registered Page Object's tree, and what it found. */
type Walk = PageObjectObservation & {
  driver: PageDriver;
  projectDir: string | undefined;
  /** The registered Page Object's name, which its targets' paths start with. */
  label: string;
  components: ReadonlyMap<string, PomComponentManifest>;
};

/**
 * Where an instance is observed: the registered Page Object itself, a
 * single child, or a collection item. `present` is the presence a root-less
 * one with no predicate takes.
 */
type InstancePlace = Pick<PomInstanceObservation, "path" | "className"> & {
  present: boolean;
  page: boolean;
};

/** What observing one instance found, and whether to walk its members. */
type ObservedInstance = {
  observed: PomInstanceObservation;
  walk: boolean;
};

/**
 * Observes `instance` at `place`, records it in `walk`, and says whether its
 * members are walked. Its presence predicate is asked before its root is
 * read or any member is: an instance it withdraws costs one call, and its
 * members are not walked. It is present then while its root is, a root-less
 * one with a predicate by the predicate alone, and a root-less one with
 * neither as `place` says. A child whose root cannot be read is absent and
 * not walked, and the observation says why; the registered Page Object
 * itself is walked anyway. A child absent by its root is still walked:
 * a present Page Object inside one that is not on the page stays listed
 * (ADR-0061).
 */
async function observeInstance(
  walk: Walk,
  instance: object,
  tools: readonly ToolManifest[],
  { page, ...place }: InstancePlace
): Promise<ObservedInstance> {
  const observed: PomInstanceObservation = {
    path: place.path,
    instance,
    className: place.className,
    present: false,
    memberFailures: new Map(),
    root: undefined,
    predicates: new Map(),
  };
  const label = instanceLabel(place.className, walk.label, place.path);
  const at = place.path ? `${walk.label}.${place.path}` : walk.label;
  const presence = await askPresent(instance, label, walk.projectDir);
  if (presence.failure || presence.value === false) {
    observed.threw = presence.failure;
    walk.instances.push(observed);
    return { observed, walk: false };
  }
  const root = await observeRoot(walk, instance, place.className, label);
  if (root) {
    observed.root = root.root;
    observed.rootLocator = root.locator;
    observed.rootCount = root.count;
    if (root.locator)
      walk.targetSources.push({
        path: rootTargetPath(at),
        locator: root.locator,
      });
    if (!root.locator) {
      observed.threw = root.failure;
      walk.memberObservations.push(
        unreadRootObservation(place.path, label, root)
      );
      walk.instances.push(observed);
      return { observed, walk: page };
    }
    if (!page) {
      walk.memberObservations.push({
        memberName: `${place.path}.root`,
        kind: "component-root",
        count: root.count,
      });
    }
  }
  observed.present = root
    ? root.root.present
    : (presence.value ?? place.present);
  // A root a click would not reach decides availability before any
  // predicate does, so its predicates are not asked: behind a layer each read
  // can wait out the action timeout, for an answer nobody uses (#962).
  if (observed.present && observed.root?.available !== false)
    observed.predicates = await askAvailability(
      instance,
      at,
      tools,
      walk.projectDir
    );
  walk.instances.push(observed);
  return {
    observed,
    walk: true,
  };
}

/** An instance's root observation that says why it is absent, a
 * diagnostic the console logs unless `diagnostic` is false. */
function rootObservation(
  path: string,
  error: string,
  diagnostic = true
): PomMemberObservation {
  return {
    memberName: path ? `${path}.root` : "root",
    kind: "component-root",
    count: 0,
    error,
    ...(diagnostic && { diagnostic }),
  };
}

/** Why a declared root gave no locator it reads: its predicate's failure,
 * which is logged as its instance's failure and not again here. */
function unreadRootObservation(
  path: string,
  label: string,
  { failure, framed }: RootObservation
) {
  if (failure)
    return rootObservation(path, pageObjectCodeSentence(failure), false);
  return rootObservation(
    path,
    framed
      ? `${label}: its root is inside a frame, which ayme does not read.`
      : `${label}: its root is not a browser locator.`
  );
}

/** An instance the walk passed on its way down. `elements` names what its
 * root matches, or the nearest root around a root-less one: undefined while
 * that is nothing. */
type Passed = Pick<PomInstanceObservation, "instance" | "className"> & {
  elements: string | undefined;
};

async function passed(
  { driver }: Walk,
  { instance, className, root, rootCount, rootLocator }: PomInstanceObservation,
  around?: Passed
): Promise<Passed> {
  let elements = root ? root.ref : around?.elements;
  // A root that matches several elements has no ref of its own.
  if (root && !elements && rootCount && rootLocator)
    elements = (await driver.refs(rootLocator)).join(" ");
  return { instance, className, elements };
}

/**
 * Whether walking on from `next` would repeat what the walk did on the way
 * down to it: it is an instance of the way, or `fresh`, one its owner may make
 * on each read, of a class passed at the same elements. A class that reaches
 * itself through a getter would otherwise be walked without end, since each
 * read gives an instance never seen before. So below a fresh one that is not
 * on the page, what another of its class that is not there either holds is not
 * read. One a field holds is not fresh: it was made with its owner, so the walk
 * through fields ends by itself.
 */
const repeats = (next: Passed, fresh: boolean, way: readonly Passed[]) =>
  way.some(
    ({ instance, className, elements }) =>
      instance === next.instance ||
      (fresh && className === next.className && elements === next.elements)
  );

/** Walks the members of `observed`, the last instance of `way`. */
async function walkMembers(
  walk: Walk,
  observed: PomInstanceObservation,
  members: readonly PomMemberManifest[],
  way: readonly Passed[]
): Promise<void> {
  const { instance } = observed;
  const rootRef = observed.root?.ref;
  for (const member of members) {
    const memberPath = joinPath(observed.path, member.memberName);
    let diagnostic = false;
    try {
      const read = await askMember(
        instance,
        member,
        joinPath(walk.label, memberPath),
        walk.projectDir
      );
      if (read.failure) {
        // Logged as its instance's failure and not again here.
        observed.memberFailures.set(member.memberName, read.failure);
        walk.memberObservations.push(
          failedObservation(
            member,
            memberPath,
            pageObjectCodeSentence(read.failure),
            false
          )
        );
        continue;
      }
      // Noted as a call's read would be: a field's value, which its
      // decorator cannot reach in legacy mode, stays the same object.
      const value = noteMemberRead(
        instance,
        member.memberName,
        member.collection === true,
        read.value
      );
      if (member.kind === "locator") {
        if (!walk.driver.isLocator(value)) {
          diagnostic = true;
          throw new RuntimeStateError(
            `its ${member.memberName} is not a browser locator.`
          );
        }
        // Kept even while it is the root: it may not be on a later read.
        walk.targetSources.push({
          path: joinPath(walk.label, memberPath),
          locator: value,
          root: observed.rootLocator,
          ...(member.collection === true && { collection: true }),
        });
        const refs = await walk.driver.refs(value);
        if (isRootRef(refs, [rootRef])) {
          walk.rootMemberPaths.add(memberPath);
          continue;
        }
        const count = refs.length;
        walk.memberObservations.push({
          memberName: memberPath,
          kind: "locator",
          access: member.access,
          count,
          // A Locator declared as one element that matches several.
          ...(member.collection === false &&
            count >= 2 && {
              diagnostic: true,
              warning: `${instanceLabel(observed.className, walk.label, observed.path)}: its ${member.memberName} matches ${count} elements.`,
            }),
        });
      } else await walkComponentMember(walk, value, member, observed, way);
    } catch (error) {
      walk.memberObservations.push(
        failedObservation(
          member,
          memberPath,
          `${instanceLabel(observed.className, walk.label, observed.path)}: ${errorMessage(error)}`,
          diagnostic
        )
      );
    }
  }
}

/**
 * Whether `refs` is the one element a root holds, `rootRefs`. By element, not
 * by Locator identity: a getter may build a fresh Locator on each read.
 */
function isRootRef(
  refs: readonly string[],
  rootRefs: readonly (string | undefined)[]
) {
  return rootRefs.length === 1 && refs.length === 1 && refs[0] === rootRefs[0];
}

/**
 * Walks the component, or each component of the collection, a member of
 * the instance `owner` holds.
 */
async function walkComponentMember(
  walk: Walk,
  value: unknown,
  member: PomComponentMemberManifest,
  owner: PomInstanceObservation,
  way: readonly Passed[]
) {
  const manifest = walk.components.get(member.componentClassName);
  if (!manifest)
    throw new RuntimeStateError(
      `No metadata found for component ${member.componentClassName}.`
    );
  const memberPath = joinPath(owner.path, member.memberName);
  const values = member.collection ? asComponents(value) : [value];
  if (member.collection)
    walk.memberObservations.push({
      memberName: memberPath,
      kind: "component-collection",
      access: member.access,
      count: values.length,
    });
  for (const [index, component] of values.entries()) {
    const path = member.collection ? `${memberPath}[${index}]` : memberPath;
    if (!isRecord(component)) {
      walk.memberObservations.push(
        rootObservation(
          path,
          `${instanceLabel(manifest.className, walk.label, path)}: it is not an object.`
        )
      );
      continue;
    }
    const child = await observeInstance(walk, component, manifest.tools, {
      page: false,
      path,
      className: manifest.className,
      present: owner.present,
    });
    const { observed } = child;
    if (!child.walk) continue;
    const next = await passed(walk, observed, way.at(-1));
    // As declared, not as found: a getter may have kept its answer in a field.
    if (repeats(next, member.access !== "field", way)) observed.repeated = true;
    else await walkMembers(walk, observed, manifest.members, [...way, next]);
  }
}

function failedObservation(
  member: PomMemberManifest,
  memberPath: string,
  error: string,
  diagnostic: boolean
): PomMemberObservation {
  return {
    diagnostic,
    memberName:
      member.kind === "component" && !member.collection
        ? `${memberPath}.root`
        : memberPath,
    kind:
      member.kind === "locator"
        ? "locator"
        : member.collection
          ? "component-collection"
          : "component-root",
    access: member.access,
    count: 0,
    error,
  };
}

/** What observing an instance's declared root found. */
type RootObservation = {
  root: ObservedPomRoot;
  /** How many elements the root locator matched. */
  count: number;
  /** The locator the root predicate answered, when it answered one. */
  locator?: Locator;
  /** The root predicate, when it threw or rejected. */
  failure?: PageObjectCodeFailure;
  /** Whether the locator resolves inside a frame, which ayme does not read. */
  framed?: true;
};

/**
 * Observes `instance`'s declared root. A root the predicate throws on, or
 * answers no locator for, never falls back to rootless activation: it is
 * absent.
 */
async function observeRoot(
  { driver, projectDir }: Walk,
  instance: object,
  label: string,
  where: string
): Promise<RootObservation | undefined> {
  const answered = await askRoot(instance, where, driver.isLocator, projectDir);
  // A rootless Page Object with no predicate is on every page.
  if (!answered) return undefined;
  if (answered.failure)
    return { root: absentPomRoot, count: 0, failure: answered.failure };
  const locator = answered.value;
  if (!locator) return { root: absentPomRoot, count: 0 };
  const { count, present, available, ref, inTheWay, framed } =
    await driver.probe(locator, label);
  if (framed) return { root: absentPomRoot, count: 0, framed };
  const root: ObservedPomRoot = {
    ref,
    present,
    available,
    ...(inTheWay !== undefined ? { inTheWay } : {}),
  };
  return { root, count, locator };
}

function joinPath(prefix: string, name: string) {
  return prefix ? `${prefix}.${name}` : name;
}

function asComponents(value: unknown): unknown[] {
  if (!Array.isArray(value))
    throw new RuntimeStateError("Expected a component collection array.");
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
