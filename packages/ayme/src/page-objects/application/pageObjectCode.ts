// Page Object Code (GLOSSARY.md) runs here and nowhere else, which lint
// enforces (eslint.config.js): each run answers a value or a failure, so no
// caller can swallow a throw or word its own message, and every output
// names it with the one sentence of pageObjectCodeFailure.ts.
import { modelOption } from "../domain/decorators";
import type {
  PageObjectCodeFailure,
  PageObjectCodeKind,
} from "../domain/pageObjectCodeFailure";

/** What a run of Page Object Code answered, or how it failed. */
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
    return { failure: { where, what, error } };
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

/** Whether `PomClass` declares or inherits a `root` option. Reads the
 * declaration only, so it runs no code. */
export function declaresRoot(PomClass: unknown): boolean {
  return modelOption(PomClass, "root") !== undefined;
}

/**
 * What the root predicate `instance`'s class declares or inherits answers,
 * which may be anything; `where` names the instance. Without one, the value
 * is undefined.
 */
export function askRoot(
  instance: object,
  where: string
): Promise<CodeRun<unknown>> {
  const predicate = modelOption(instance.constructor, "root");
  return run(where, "root", () => predicate?.(instance as never));
}
