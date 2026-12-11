import type { ToolManifest } from "../../shared";
// The availability predicates run here until #1677 moves them into
// pageObjectCode.ts.
import { availabilityPredicateOf } from "../domain/rawPageObjectCode";
import { errorText } from "../../shared";
import type { PredicateAnswer } from "../domain/pomInstance";

/**
 * Package-internal: asks each action's availability predicate about
 * `instance`, read-only. A predicate that throws makes its action
 * unavailable, with the error as the reason, so the author sees it.
 */
export async function askPredicates(
  instance: object,
  tools: readonly ToolManifest[]
): Promise<ReadonlyMap<string, PredicateAnswer>> {
  const answers = new Map<string, PredicateAnswer>();
  for (const tool of tools) {
    const predicate = predicateFor(instance, tool.methodName);
    if (!predicate) continue;
    let verdict: boolean | string;
    try {
      verdict = await predicate(instance as never);
    } catch (error) {
      verdict = errorText(error);
    }
    answers.set(
      tool.methodName,
      typeof verdict === "string" && verdict !== ""
        ? { available: false, reason: verdict }
        : { available: Boolean(verdict) }
    );
  }
  return answers;
}

/**
 * The predicate `@ayme.action` kept for the class method `methodName`, read
 * along the prototype chain so inherited actions keep theirs and an
 * instance's own copy of the method, such as one bound in the constructor,
 * does not hide it.
 */
function predicateFor(instance: object, methodName: string) {
  const prototype = Object.getPrototypeOf(instance) as Record<
    string,
    unknown
  > | null;
  return (
    availabilityPredicateOf(prototype?.[methodName]) ??
    availabilityPredicateOf((instance as Record<string, unknown>)[methodName])
  );
}
