// Page Object Code (GLOSSARY.md) runs here and nowhere else, which lint
// enforces (eslint.config.js): each run answers a value or a failure, so no
// caller can swallow a throw or word its own message, and every output
// names it with the one sentence of pageObjectCodeFailure.ts.
import type { Page } from "@playwright/test";
import { errorText } from "../../shared";
import { modelOption } from "../domain/rawPageObjectCode";
import type {
  PageObjectCodeFailure,
  PageObjectCodeKind,
} from "../domain/pageObjectCodeFailure";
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
