import type { Locator } from "@playwright/test";
import type { PomManifest, PomMemberManifest } from "../../shared";
import {
  pageObjectCodeSentence,
  type PageObjectCodeFailure,
} from "./pageObjectCodeFailure";
import {
  obstructionReason,
  type ToolAvailability,
} from "../../page-state/domain";

/** What an action's availability predicate answered. */
export type PredicateAnswer = {
  available: boolean;
  reason?: string;
  failure?: PageObjectCodeFailure;
};

/**
 * Package-internal: what one observation of a Page Object Root found
 * (ADR-0062): whether it is on the page, whether a click would reach it,
 * and, for a present root a click would not reach, what is in the way. The
 * runtime reports the measurement, never a kind of widget.
 */
export type ObservedPomRoot = {
  /**
   * The Structural Ref of its element, while the locator resolved to that
   * one element throughout.
   */
  ref: string | undefined;
  present: boolean;
  available: boolean;
  /**
   * What an Availability Reason names as in the way of a present root a
   * click would not reach, by its role and name, when the probe gave it.
   */
  inTheWay?: string;
};

/** Package-internal: a Page Object Root that is not on the page. */
export const absentPomRoot: ObservedPomRoot = {
  ref: undefined,
  present: false,
  available: false,
};

/**
 * Package-internal: one live Page Object instance as the last observation
 * found it: the page's own, or a component instance. It holds the facts its
 * Action Availability is decided from and nothing joins them later.
 */
export type PomInstanceObservation = {
  /** Its path from the page, e.g. "items[1].details"; "" for the page's own. */
  path: string;
  /** The live Page Object the observation read: what a call on it acts on. */
  instance: object;
  /** The class whose tools act on this instance. */
  className: string;
  /**
   * Whether it is on the page (Page Object Presence): its presence
   * predicate, when its class declares one, holds, and its root, when it has
   * one, is present.
   */
  present: boolean;
  /**
   * Its presence or root predicate, when that threw or rejected: it is
   * absent, and every output names the failure.
   */
  threw?: PageObjectCodeFailure;
  memberFailures: Map<string, PageObjectCodeFailure>;
  /**
   * Its root, or undefined for a Page Object without a declared root, or one
   * whose presence predicate failed before the root was read.
   */
  root: ObservedPomRoot | undefined;
  /**
   * The locator its root predicate answered with the observation: what a
   * call measures reach at, so no call runs the predicate again. Undefined
   * without a root, or when the predicate threw or answered no locator.
   */
  rootLocator?: Locator;
  /** How many elements its root locator matched; 0 when it answered none. */
  rootCount?: number;
  /**
   * What its class's availability predicate answered, asked only while the
   * instance is present; undefined without one.
   */
  classAnswer?: PredicateAnswer;
  /**
   * What each action's availability predicate answered, by method name.
   * Asked only while the instance is present, its class's own predicate
   * holds and a click would reach its root, if it has one; actions without
   * one are absent.
   */
  predicates: ReadonlyMap<string, PredicateAnswer>;
};

/**
 * Package-internal: whether the action `methodName` can run on `instance`
 * now, by precedence: an absent Page Object, then the class's own predicate,
 * then a root a click would not reach, then the action's predicate. It reads
 * only the observation.
 */
export function availabilityOf(
  instance: PomInstanceObservation,
  methodName: string
): ToolAvailability {
  const { root, classAnswer } = instance;
  if (!instance.present) return { present: false, available: false };
  if (classAnswer?.available === false)
    return { present: true, available: false, reason: classAnswer.reason };
  if (root !== undefined && !root.available)
    return {
      present: true,
      available: false,
      reason: obstructionReason(root.inTheWay),
    };
  const answer = instance.predicates.get(methodName);
  if (!answer || answer.available) return { present: true, available: true };
  return { present: true, available: false, reason: answer.reason };
}

/**
 * Package-internal: one tool's availability over the instances it stands
 * for: available while any is; when none is, the first present instance's
 * reason.
 */
export function combinedAvailability(
  states: readonly ToolAvailability[]
): ToolAvailability {
  const available = states.some((state) => state.available);
  const [first] = states.filter((state) => state.present);
  if (available || first === undefined)
    return { present: first !== undefined, available };
  return { present: true, available: false, reason: first.reason };
}

/**
 * Package-internal: whether two observations of the same instance found the
 * same facts, so a probe that found nothing new notifies nobody.
 */
export function sameInstance(
  left: PomInstanceObservation,
  right: PomInstanceObservation
): boolean {
  return (
    left.path === right.path &&
    left.present === right.present &&
    sameSentences(left, right) &&
    sameRoot(left.root, right.root) &&
    left.classAnswer?.available === right.classAnswer?.available &&
    left.classAnswer?.reason === right.classAnswer?.reason &&
    left.predicates.size === right.predicates.size &&
    [...left.predicates].every(([methodName, answer]) => {
      const other = right.predicates.get(methodName);
      return (
        other !== undefined &&
        other.available === answer.available &&
        other.reason === answer.reason
      );
    })
  );
}

export function failuresOf(
  instance: PomInstanceObservation
): PageObjectCodeFailure[] {
  return [
    ...(instance.threw ? [instance.threw] : []),
    ...(instance.classAnswer?.failure ? [instance.classAnswer.failure] : []),
    ...[...instance.predicates.values()].flatMap(({ failure }) =>
      failure ? [failure] : []
    ),
    ...instance.memberFailures.values(),
  ];
}

type ObservedRegistration = {
  manifest: PomManifest;
  instances: readonly PomInstanceObservation[] | undefined;
};

type ClassGraph = {
  holds(from: string): boolean;
  member(className: string, memberName: string): PomMemberManifest | undefined;
};

function classGraph(manifest: PomManifest, target: string): ClassGraph {
  const classes = new Map<string, { members: readonly PomMemberManifest[] }>([
    [manifest.className, manifest],
    ...manifest.components.map(
      (component) => [component.className, component] as const
    ),
  ]);
  const membersOf = (className: string) =>
    classes.get(className)?.members ?? [];
  // `seen` stops classes that hold each other.
  const holds = (from: string, seen: Set<string>): boolean => {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return membersOf(from).some(
      (member) =>
        member.kind === "component" && holds(member.componentClassName, seen)
    );
  };
  return {
    holds: (from) => holds(from, new Set()),
    member: (className, memberName) =>
      membersOf(className).find((member) => member.memberName === memberName),
  };
}

function failureThatHides(
  instance: PomInstanceObservation,
  graph: ClassGraph
): PageObjectCodeFailure | undefined {
  if (instance.threw && graph.holds(instance.className)) return instance.threw;
  for (const [name, failure] of instance.memberFailures) {
    const member = graph.member(instance.className, name);
    if (member?.kind === "component" && graph.holds(member.componentClassName))
      return failure;
  }
  return undefined;
}

/**
 * Package-internal: the sentence of the Page Object Code that threw, which
 * is why no Page Object of the class `className` is on the page, for a
 * refused call; undefined when it is simply absent. A class's own
 * predicates come first. A class registered on its own is absent for its
 * own reasons, so no ancestor is blamed. Any other was left out by an
 * ancestor whose predicate, getter or method threw before it could give
 * it, though it was observed once, as a member.
 */
export function absenceRefusal(
  className: string,
  registrations: readonly ObservedRegistration[]
): string | undefined {
  const observed = registrations.flatMap(({ manifest, instances = [] }) =>
    instances.map((instance) => ({ manifest, instance }))
  );
  const own = observed.filter(
    ({ instance }) => instance.className === className
  );
  const registeredOnItsOwn = registrations.some(
    ({ manifest }) => manifest.className === className
  );
  const failure =
    own.find(({ instance }) => instance.threw)?.instance.threw ??
    (registeredOnItsOwn
      ? undefined
      : observed
          .map(({ manifest, instance }) =>
            failureThatHides(instance, classGraph(manifest, className))
          )
          .find(Boolean));
  return failure && pageObjectCodeSentence(failure);
}

export function threwSentences(instance: PomInstanceObservation): string[] {
  return failuresOf(instance).map(pageObjectCodeSentence);
}

function sameSentences(
  left: PomInstanceObservation,
  right: PomInstanceObservation
) {
  const [before, now] = [threwSentences(left), threwSentences(right)];
  return (
    before.length === now.length &&
    before.every((sentence, index) => sentence === now[index])
  );
}

function sameRoot(
  left: ObservedPomRoot | undefined,
  right: ObservedPomRoot | undefined
) {
  if (left === undefined || right === undefined) return left === right;
  return (
    left.ref === right.ref &&
    left.present === right.present &&
    left.available === right.available &&
    left.inTheWay === right.inTheWay
  );
}
