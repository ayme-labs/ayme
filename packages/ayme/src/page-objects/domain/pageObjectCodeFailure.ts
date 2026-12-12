// Page Object Code (GLOSSARY.md) that threw or rejected, and the one
// sentence and the one block every output names it with: the console, the
// page_objects answer and a Session's listings read these, never a wording
// of their own.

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
  /** What it threw or rejected with, as `errorText` gives it when it did. */
  error: string;
  /**
   * The file and line of the user's code that threw, relative to the
   * project folder; only a Session gives one, because only its stack is
   * mapped to the source (pageObjectCodeLocation.ts).
   */
  location?: string;
};

export function pageObjectCodeSentence({
  where,
  what,
  error,
  location,
}: PageObjectCodeFailure): string {
  const sentence = `${where}: its ${codeNames[what]} threw ${error}.`;
  return location === undefined ? sentence : `${sentence} (${location})`;
}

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
