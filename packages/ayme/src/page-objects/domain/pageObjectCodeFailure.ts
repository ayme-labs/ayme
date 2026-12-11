// Page Object Code (GLOSSARY.md) that threw or rejected, and the one
// sentence and the one block every output names it with: the console, the
// page_objects answer and a Session's listings read these, never a wording
// of their own.
import { errorText } from "../../shared";

// What a sentence calls each kind of Page Object Code. A kind added here
// needs a case in the exhaustive test of playwright.node.test.ts, which its
// type check asks for.
const codeNames = {
  present: "present predicate",
  root: "root predicate",
} as const;

/** A kind of Page Object Code ayme runs while it reads the page. */
export type PageObjectCodeKind = keyof typeof codeNames;

/** Page Object Code that threw or rejected. */
export type PageObjectCodeFailure = {
  /** The Page Object it belongs to, by its class and the path to it. */
  where: string;
  what: PageObjectCodeKind;
  /** What it threw, or what its promise rejected with. */
  error: unknown;
};

/** The one sentence that names `failure`. */
export const pageObjectCodeSentence = ({
  where,
  what,
  error,
}: PageObjectCodeFailure): string =>
  `${where}: its ${codeNames[what]} threw ${errorText(error)}.`;

/** The block that lists `failures`, which follows a listing's Tab line;
 * undefined while none failed. */
export function pageObjectCodeBlock(
  failures: readonly PageObjectCodeFailure[]
): string | undefined {
  if (failures.length === 0) return undefined;
  return [
    "Page Object Code threw on this Tab, so ayme leaves out what it reads:",
    ...failures.map((failure) => `- ${pageObjectCodeSentence(failure)}`),
  ].join("\n");
}

/** `tree`, the Page Object Tree's text, after the block that lists
 * `failures`, as the page_objects tool answers it. */
export function withPageObjectCodeBlock(
  failures: readonly PageObjectCodeFailure[],
  tree: string
): string {
  const block = pageObjectCodeBlock(failures);
  return block === undefined ? tree : `${block}\n${tree}`;
}
