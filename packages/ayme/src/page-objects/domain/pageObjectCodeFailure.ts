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
  /**
   * The file and line of the user's code that threw, relative to the
   * project folder; only a Session gives one, because only its stack is
   * mapped to the source (pageObjectCodeLocation.ts).
   */
  location?: string;
};

/**
 * `failure` as the one sentence every output names it with. With
 * `named: false` it leaves out the Page Object, for a sentence that has
 * named it already, such as a refusal of its tool.
 */
export function pageObjectCodeSentence(
  failure: PageObjectCodeFailure,
  { named = true }: { named?: boolean } = {}
): string {
  return sentenceFor(named ? failure.where : undefined, "its", failure);
}

function sentenceFor(
  who: string | undefined,
  possessive: "its" | "their",
  { what, error, location }: Omit<PageObjectCodeFailure, "where">
): string {
  const named = who === undefined ? "" : `${who}: `;
  const sentence = `${named}${possessive} ${codeNames[what]} threw ${error}.`;
  return location === undefined ? sentence : `${sentence} (${location})`;
}

const NAMED = 3;

function groupLine(group: readonly PageObjectCodeFailure[]): string {
  const [first] = group;
  // One line cannot give each failure its own location.
  const shared = group.every(({ location }) => location === first!.location);
  const line = { ...first!, location: shared ? first!.location : undefined };
  const names = [...new Set(group.map(({ where }) => where))];
  if (names.length === 1) return pageObjectCodeSentence(line);
  const who =
    names.length > NAMED
      ? `${names.slice(0, NAMED).join(", ")} and ${names.length - NAMED} more`
      : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return sentenceFor(who, "their", line);
}

/** The block that lists `failures`, which follows a listing's Tab line;
 * undefined while none failed. */
export function pageObjectCodeBlock(
  failures: readonly PageObjectCodeFailure[]
): string | undefined {
  if (failures.length === 0) return undefined;
  // One line for the same code and error, so one broken base class does not
  // flood the answer.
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
