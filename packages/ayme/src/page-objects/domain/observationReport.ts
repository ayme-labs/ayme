import { joinPath, type PomMemberObservation } from "../../shared";
import {
  failuresOf,
  sameInstance,
  threwSentences,
  type PomInstanceObservation,
} from "./pomInstance";
import type {
  PageObjectCodeFailure,
  PageObjectDiagnostic,
} from "./pageObjectCodeFailure";
import type { PageObjectObservation } from "./pomTree";

/** Names a page once, or a child by its class and full member path. */
export function instanceLabel(className: string, pomId: string, path: string) {
  return path ? `${className} at ${joinPath(pomId, path)}` : className;
}

/** What the last observation of a registered Page Object found. */
export type LastObservation = {
  /** Every instance it found; undefined before the first observation. */
  instances: readonly PomInstanceObservation[] | undefined;
  memberObservations: readonly PomMemberObservation[];
};

/**
 * Package-internal: whether `observation` found the same facts as `last`, so
 * a probe that found nothing new notifies nobody.
 */
export function sameObservation(
  last: LastObservation,
  { instances, memberObservations }: PageObjectObservation
): boolean {
  const previous = last.instances;
  return (
    previous?.length === instances.length &&
    previous.every((instance, index) =>
      sameInstance(instance, instances[index]!)
    ) &&
    sameMemberObservations(last.memberObservations, memberObservations)
  );
}

function sameMemberObservations(
  left: readonly PomMemberObservation[],
  right: readonly PomMemberObservation[]
) {
  return (
    left.length === right.length &&
    left.every((observation, index) => {
      const candidate = right[index];
      return (
        candidate !== undefined &&
        observation.memberName === candidate.memberName &&
        observation.kind === candidate.kind &&
        observation.count === candidate.count &&
        observation.access === candidate.access &&
        observation.error === candidate.error &&
        // Stryker disable next-line ConditionalExpression: equivalent, a warning follows from the member, its count and diagnostic, all compared here.
        observation.warning === candidate.warning &&
        observation.diagnostic === candidate.diagnostic
      );
    })
  );
}

/** A console diagnostic, at the console level it is logged at. */
export type ObservationMessage = { level: "error" | "warn"; text: string };

/**
 * Package-internal: what `observation` of the registered Page Object `pomId`
 * found wrong that `last` did not, one message each: Page Object Code that
 * threw, an invalid member or root, or a root matching several elements, as
 * errors, and a Locator declared as one matching several elements, as a
 * warning. A problem is reported again only when it changed, or was gone and
 * is back. A root matching none is ordinary absence, never reported.
 */
export function newObservationMessages(
  pomId: string,
  last: LastObservation,
  { instances, memberObservations }: PageObjectObservation
): ObservationMessage[] {
  const messages: ObservationMessage[] = [];
  const previous = new Map(
    last.instances?.map((instance) => [instance.path, instance])
  );
  for (const instance of instances) {
    const before = previous.get(instance.path);
    const threwBefore = new Set(before && threwSentences(before));
    for (const threw of threwSentences(instance))
      if (!threwBefore.has(threw))
        messages.push({ level: "error", text: threw });
    const several = rootMatchesSeveral(pomId, instance);
    if (several && instance.rootCount !== before?.rootCount)
      messages.push({ level: "error", text: several });
  }
  const previousErrors = new Set(
    last.memberObservations
      .filter(({ diagnostic }) => diagnostic)
      .map(diagnosticText)
  );
  for (const observation of memberObservations) {
    const text = diagnosticText(observation);
    if (
      observation.diagnostic &&
      // Stryker disable next-line ConditionalExpression: equivalent, a diagnostic always has an error or a warning; this narrows the type.
      text !== undefined &&
      !previousErrors.has(text)
    )
      messages.push({ level: observation.error ? "error" : "warn", text });
  }
  return messages;
}

function rootMatchesSeveral(
  pomId: string,
  { className, path, rootCount }: PomInstanceObservation
): string | undefined {
  return rootCount === undefined || rootCount < 2
    ? undefined
    : `${instanceLabel(className, pomId, path)}: its root matches ${rootCount} elements.`;
}

/**
 * Package-internal: ayme's own diagnostics that leave something absent or
 * unreadable in the last observation of the registered Page Object `pomId`,
 * in the console's wording: a root that matches several elements, a root or
 * a child that is not a Locator, and a child Page Object that is not an
 * object. A Locator child that matches several elements is a warning that
 * leaves nothing out, so it is not listed.
 */
export function ownDiagnostics(
  pomId: string,
  instances: readonly PomInstanceObservation[],
  memberObservations: readonly PomMemberObservation[]
): PageObjectDiagnostic[] {
  const texts = [
    ...instances.map((instance) => rootMatchesSeveral(pomId, instance)),
    ...memberObservations.map(({ diagnostic, error }) =>
      diagnostic ? error : undefined
    ),
  ];
  return texts.flatMap((text) => (text ? [{ diagnostic: text }] : []));
}

/**
 * Package-internal: the Page Object Code that failed in `instances`, the
 * last observation of the registered Page Objects, in their order.
 */
export function pageObjectCodeFailures(
  instances: readonly PomInstanceObservation[]
): PageObjectCodeFailure[] {
  return instances.flatMap(failuresOf);
}

/** What a member observation's console diagnostic says. */
function diagnosticText({ error, warning }: PomMemberObservation) {
  return error ?? warning;
}
