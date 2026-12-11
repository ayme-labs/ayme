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
  getter: "getter",
  method: "method",
  available: "available predicate",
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
};

export function pageObjectCodeSentence(failure: PageObjectCodeFailure): string {
  return sentenceFor(failure.where, "its", failure);
}

function sentenceFor(
  who: string,
  possessive: "its" | "their",
  { what, error }: Pick<PageObjectCodeFailure, "what" | "error">
): string {
  return `${who}: ${possessive} ${codeNames[what]} threw ${error}.`;
}

/** How many Page Objects a grouped line names before "and N more". */
const NAMED = 3;

/** One line for the failures with the same code and error: one Page Object
 * alone, or several, which name up to `NAMED` and count the rest. */
function groupLine(group: readonly PageObjectCodeFailure[]): string {
  const [first] = group;
  if (group.length === 1) return pageObjectCodeSentence(first!);
  const names = group.map(({ where }) => where);
  const who =
    names.length > NAMED
      ? `${names.slice(0, NAMED).join(", ")} and ${names.length - NAMED} more`
      : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return sentenceFor(who, "their", first!);
}

/** The block that lists `failures`, which follows a listing's Tab line;
 * undefined while none failed. Failures with the same code and error share
 * a line, where the first of them stood, so one broken base class does not
 * flood the answer. */
export function pageObjectCodeBlock(
  failures: readonly PageObjectCodeFailure[]
): string | undefined {
  if (failures.length === 0) return undefined;
  const groups = new Map<string, PageObjectCodeFailure[]>();
  for (const failure of failures) {
    const key = JSON.stringify([failure.what, failure.error]);
    const group = groups.get(key);
    if (group) group.push(failure);
    else groups.set(key, [failure]);
  }
  return [
    "Page Object Code threw on this Tab, so ayme leaves out what it reads:",
    ...[...groups.values()].map((group) => `- ${groupLine(group)}`),
  ].join("\n");
}
