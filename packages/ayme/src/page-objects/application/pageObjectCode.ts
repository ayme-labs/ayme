// Page Object Code (GLOSSARY.md) runs here and nowhere else, which lint
// enforces (eslint.config.js): each run answers a value or a failure, so no
// caller can swallow a throw or word its own message, and every output
// names it with the one sentence of pageObjectCodeFailure.ts.
import type { Page } from "@playwright/test";
import {
  errorText,
  RuntimeStateError,
  type PomMemberManifest,
  type ToolManifest,
} from "../../shared";
import {
  availabilityPredicateOf,
  modelOption,
} from "../domain/rawPageObjectCode";
import {
  pageObjectCodeSentence,
  type PageObjectCodeFailure,
  type PageObjectCodeKind,
} from "../domain/pageObjectCodeFailure";
import type { PredicateAnswer } from "../domain/pomInstance";
import { compiledManifestOf, type PageObjectConstructor } from "./compiledPoms";

export type CodeRun<T> =
  | { readonly value: T; readonly failure?: undefined }
  | { readonly failure: PageObjectCodeFailure };

async function run<T>(
  where: string,
  what: PageObjectCodeKind,
  code: () => T | Promise<T>
): Promise<CodeRun<T>> {
  try {
    return { value: await code() };
  } catch (error) {
    // Its text now: code that throws one Error again with a new message
    // has failed anew.
    return { failure: { where, what, error: errorText(error) } };
  }
}

/**
 * Asks the presence predicate `instance`'s class declares or inherits,
 * read-only; `where` names the instance. Without one, the value is
 * undefined.
 */
export function askPresent(
  instance: object,
  where: string
): Promise<CodeRun<boolean | undefined>> {
  const predicate = modelOption(instance.constructor, "present");
  return run(where, "present", async () =>
    predicate ? Boolean(await predicate(instance as never)) : undefined
  );
}

/**
 * The locator the root predicate `instance`'s class declares or inherits
 * answers, or undefined when it answers anything else; `where` names the
 * instance. Undefined without a predicate.
 */
export async function askRoot<L>(
  instance: object,
  where: string,
  isLocator: (value: unknown) => value is L
): Promise<CodeRun<L | undefined> | undefined> {
  const predicate = modelOption(instance.constructor, "root");
  if (!predicate) return undefined;
  return run(where, "root", async () => {
    const value: unknown = await predicate(instance as never);
    // Checking runs the answer's getters, which are Page Object Code too.
    return isLocator(value) ? value : undefined;
  });
}

export async function askMember(
  instance: object,
  { memberName, access }: Pick<PomMemberManifest, "memberName" | "access">,
  where: string
): Promise<CodeRun<unknown>> {
  const method = access === "method";
  const read = await run(where, method ? "method" : "getter", async () => {
    const value: unknown = Reflect.get(instance, memberName);
    if (!method) return { result: await value };
    return typeof value === "function"
      ? { result: (await value.apply(instance, [])) as unknown }
      : undefined;
  });
  if (read.failure) return read;
  // Not Page Object Code that failed but ayme's own diagnostic (#1680).
  if (!read.value)
    throw new RuntimeStateError(`POM member ${memberName} is not callable.`);
  return { value: read.value.result };
}

export async function askAvailability(
  instance: object,
  where: string,
  tools: readonly ToolManifest[]
): Promise<ReadonlyMap<string, PredicateAnswer>> {
  const answers = new Map<string, PredicateAnswer>();
  for (const { methodName } of tools) {
    const predicate = predicateFor(instance, methodName);
    if (!predicate) continue;
    const answered = await run(`${where}.${methodName}`, "available", () =>
      predicate(instance as never)
    );
    answers.set(methodName, answerOf(answered));
  }
  return answers;
}

function answerOf(answered: CodeRun<boolean | string>): PredicateAnswer {
  if (answered.failure)
    return {
      available: false,
      reason: pageObjectCodeSentence(answered.failure),
      failure: answered.failure,
    };
  const verdict = answered.value;
  return typeof verdict === "string" && verdict !== ""
    ? { available: false, reason: verdict }
    : { available: Boolean(verdict) };
}

// Along the prototype chain, so an inherited action keeps its predicate and a copy bound in the constructor does not hide it.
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

/**
 * Makes the Page Object of `PomClass` on `page`. A constructor that throws
 * still throws, until #1679 makes its failure one of the list.
 */
export function constructPageObject<T extends object>(
  PomClass: PageObjectConstructor<T>,
  page: Page
): T {
  compiledManifestOf(PomClass);
  return new PomClass(page);
}
