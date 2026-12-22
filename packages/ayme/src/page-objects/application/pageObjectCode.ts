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
import { codeLocation } from "../domain/pageObjectCodeLocation";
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

/** Where `error` was thrown, or none: the stack of a thrown value is not
 * ours to trust, and a getter of it that throws, or a thrown null,
 * must not be a second failure. */
function locationOf(
  error: unknown,
  projectDir: string | undefined
): string | undefined {
  let stack: unknown;
  try {
    stack = (error as { stack?: unknown }).stack;
  } catch {
    // Unreadable, so there is no stack to place.
  }
  return codeLocation(stack, projectDir);
}

// The error's text and place now: code that throws one Error again with a
// new message has failed anew. `projectDir` is the project folder of a
// Session, the only Host that maps stacks to the source.
function failureOf(
  where: string,
  what: PageObjectCodeKind,
  error: unknown,
  projectDir: string | undefined
): PageObjectCodeFailure {
  const location = locationOf(error, projectDir);
  return {
    where,
    what,
    error: errorText(error),
    ...(location !== undefined && { location }),
  };
}

async function run<T>(
  where: string,
  what: PageObjectCodeKind,
  code: () => T | Promise<T>,
  projectDir: string | undefined
): Promise<CodeRun<T>> {
  try {
    return { value: await code() };
  } catch (error) {
    return { failure: failureOf(where, what, error, projectDir) };
  }
}

/**
 * Asks the presence predicate `instance`'s class declares or inherits,
 * read-only; `where` names the instance. Without one, the value is
 * undefined.
 */
export function askPresent(
  instance: object,
  where: string,
  projectDir?: string
): Promise<CodeRun<boolean | undefined>> {
  const predicate = modelOption(instance.constructor, "present");
  return run(
    where,
    "present",
    async () =>
      predicate ? Boolean(await predicate(instance as never)) : undefined,
    projectDir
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
  isLocator: (value: unknown) => value is L,
  projectDir?: string
): Promise<CodeRun<L | undefined> | undefined> {
  const predicate = modelOption(instance.constructor, "root");
  if (!predicate) return undefined;
  return run(
    where,
    "root",
    async () => {
      const value: unknown = await predicate(instance as never);
      // Checking runs the answer's getters, which are Page Object Code too.
      return isLocator(value) ? value : undefined;
    },
    projectDir
  );
}

export async function askMember(
  instance: object,
  { memberName, access }: Pick<PomMemberManifest, "memberName" | "access">,
  where: string,
  projectDir?: string
): Promise<CodeRun<unknown>> {
  const method = access === "method";
  const read = await run(
    where,
    method ? "method" : "getter",
    async () => {
      const value: unknown = Reflect.get(instance, memberName);
      if (!method) return { result: await value };
      return typeof value === "function"
        ? { result: (await value.apply(instance, [])) as unknown }
        : undefined;
    },
    projectDir
  );
  if (read.failure) return read;
  // Not Page Object Code that failed but ayme's own diagnostic (#1680).
  if (!read.value)
    throw new RuntimeStateError(`POM member ${memberName} is not callable.`);
  return { value: read.value.result };
}

/**
 * What the class availability predicate `instance`'s class declares or
 * inherits answers; undefined without one. `where` names the instance.
 */
export async function askClassAvailability(
  instance: object,
  where: string,
  projectDir?: string
): Promise<PredicateAnswer | undefined> {
  const predicate = modelOption(instance.constructor, "available");
  if (!predicate) return undefined;
  return answerOf(
    await run(
      where,
      "available",
      () => predicate(instance as never),
      projectDir
    )
  );
}

export async function askAvailability(
  instance: object,
  where: string,
  tools: readonly ToolManifest[],
  projectDir?: string
): Promise<ReadonlyMap<string, PredicateAnswer>> {
  const answers = new Map<string, PredicateAnswer>();
  for (const { methodName } of tools) {
    const predicate = predicateFor(instance, methodName);
    if (!predicate) continue;
    const answered = await run(
      `${where}.${methodName}`,
      "available",
      () => predicate(instance as never),
      projectDir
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

/** What a constructor made, or its failure with what it threw, which an
 * application that asked for the instance gets as the cause of its error. */
export type Constructed<T> =
  | { readonly value: T; readonly failure?: undefined }
  | { readonly failure: PageObjectCodeFailure; readonly thrown: unknown };

export function constructPageObject<T extends object>(
  PomClass: PageObjectConstructor<T>,
  page: Page,
  projectDir?: string
): Constructed<T> {
  // Not Page Object Code that failed but ayme's own diagnostic (#1680).
  const { className } = compiledManifestOf(PomClass);
  try {
    // Synchronous, since a constructor cannot reject: `new` never awaits what it returns.
    return { value: new PomClass(page) };
  } catch (error) {
    return {
      failure: failureOf(className, "constructor", error, projectDir),
      thrown: error,
    };
  }
}
