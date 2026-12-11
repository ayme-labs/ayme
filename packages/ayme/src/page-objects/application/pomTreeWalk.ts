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
import { RuntimeStateError } from "../../shared";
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
 * Objects only; what to log is the caller's.
 */
export async function observePageObject(
  driver: PageDriver,
  instance: object,
  manifest: PomManifest
): Promise<PageObjectObservation> {
  // An Interaction names its member from the Page Object it was read from.
  noteRegisteredPageObject(instance, manifest.className);
  const walk: Walk = {
    driver,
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
    await walkMembers(
      walk,
      instance,
      manifest.members,
      {
        path: place.path,
        className: place.className,
        present: page.observed.present,
        rootRef: page.observed.root?.ref,
        rootLocator: page.observed.rootLocator,
        memberFailures: page.observed.memberFailures,
      },
      new Set()
    );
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
  /** The registered Page Object's name, which its targets' paths start with. */
  label: string;
  components: ReadonlyMap<string, PomComponentManifest>;
};

/** Where in the walk an instance's members are. */
type Place = Pick<
  PomInstanceObservation,
  "path" | "className" | "memberFailures"
> & {
  /**
   * Whether the instance is present: what a root-less single child with no
   * predicate follows.
   */
  present: boolean;
  /**
   * The ref of the one element the instance's root locator resolved to, when
   * it did: a locator member resolving to that element alone is the root, not
   * a child.
   */
  rootRef?: string;
  /** The instance's root locator, which its member targets are read against. */
  rootLocator?: Locator;
};

/**
 * Where an instance is observed: the registered Page Object itself, a
 * single child, or a collection item. `present` is the presence a root-less
 * one with no predicate takes.
 */
type InstancePlace = Omit<
  Place,
  "rootRef" | "rootLocator" | "memberFailures"
> & {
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
  const presence = await askPresent(instance, label);
  if (presence.failure || presence.value === false) {
    observed.threw = presence.failure;
    walk.instances.push(observed);
    return { observed, walk: false };
  }
  const root = await observeRoot(walk.driver, instance, place.className, label);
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
        unreadRootObservation(place.path, label, root.failure)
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
    observed.predicates = await askAvailability(instance, at, tools);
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

/** Why a declared root gave no locator: `failure`, when its predicate threw,
 * which is logged as its instance's failure and not again here. */
function unreadRootObservation(
  path: string,
  label: string,
  failure: PageObjectCodeFailure | undefined
) {
  return failure
    ? rootObservation(path, pageObjectCodeSentence(failure), false)
    : rootObservation(path, `${label}: its root is not a browser locator.`);
}

async function walkMembers(
  walk: Walk,
  instance: object,
  members: readonly PomMemberManifest[],
  place: Place,
  ancestors: ReadonlySet<object>
): Promise<void> {
  if (ancestors.has(instance)) return;
  const nextAncestors = new Set(ancestors).add(instance);
  for (const member of members) {
    const memberPath = joinPath(place.path, member.memberName);
    let diagnostic = false;
    try {
      const read = await askMember(
        instance,
        member,
        joinPath(walk.label, memberPath)
      );
      if (read.failure) {
        // Logged as its instance's failure and not again here.
        place.memberFailures.set(member.memberName, read.failure);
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
          root: place.rootLocator,
          ...(member.collection === true && { collection: true }),
        });
        const refs = await walk.driver.refs(value);
        if (place.rootRef !== undefined && isRootRef(refs, [place.rootRef])) {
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
              warning: `${instanceLabel(place.className, walk.label, place.path)}: its ${member.memberName} matches ${count} elements.`,
            }),
        });
      } else
        await walkComponentMember(walk, value, member, place, nextAncestors);
    } catch (error) {
      walk.memberObservations.push(
        failedObservation(
          member,
          memberPath,
          `${instanceLabel(place.className, walk.label, place.path)}: ${errorMessage(error)}`,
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
function isRootRef(refs: readonly string[], rootRefs: readonly string[]) {
  return rootRefs.length === 1 && refs.length === 1 && refs[0] === rootRefs[0];
}

/**
 * Walks the component, or each component of the collection, a member of
 * the instance at `place` holds.
 */
async function walkComponentMember(
  walk: Walk,
  value: unknown,
  member: PomComponentMemberManifest,
  place: Place,
  ancestors: ReadonlySet<object>
) {
  const manifest = walk.components.get(member.componentClassName);
  if (!manifest)
    throw new RuntimeStateError(
      `No metadata found for component ${member.componentClassName}.`
    );
  const memberPath = joinPath(place.path, member.memberName);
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
      present: place.present,
    });
    const { observed } = child;
    if (!child.walk) continue;
    await walkMembers(
      walk,
      component,
      manifest.members,
      {
        path,
        className: observed.className,
        present: observed.present,
        rootRef: observed.root?.ref,
        rootLocator: observed.rootLocator,
        memberFailures: observed.memberFailures,
      },
      ancestors
    );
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
};

/**
 * Observes `instance`'s declared root. A root the predicate throws on, or
 * answers no locator for, never falls back to rootless activation: it is
 * absent.
 */
async function observeRoot(
  driver: PageDriver,
  instance: object,
  label: string,
  where: string
): Promise<RootObservation | undefined> {
  const answered = await askRoot(instance, where, driver.isLocator);
  // A rootless Page Object with no predicate is on every page.
  if (!answered) return undefined;
  if (answered.failure)
    return { root: absentPomRoot, count: 0, failure: answered.failure };
  const locator = answered.value;
  if (!locator) return { root: absentPomRoot, count: 0 };
  const { count, present, available, ref, inTheWay } = await driver.probe(
    locator,
    label
  );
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
