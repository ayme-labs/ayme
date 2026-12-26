// Page Object Code (GLOSSARY.md) that threw or rejected, and the one
// sentence and the one block every output names it with: the console, the
// page_objects answer and a Session's listings read these, never a wording
// of their own.

// What a sentence calls each kind of Page Object Code. A kind added here
// needs a case in the exhaustive test of playwright.runtime.test.ts, which its
// type check asks for.
const codeNames = {
  constructor: "constructor",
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

export function pageObjectCodeSentence(failure: PageObjectCodeFailure): string {
  return `${failure.where}: ${pageObjectCodeError(failure)}`;
}

/** The sentence without the path it starts with, for a place that names the
 * Page Object or child itself, as its row in the Inspector does. */
export function pageObjectCodeError(
  { what, error, location }: Omit<PageObjectCodeFailure, "where">,
  possessive: "its" | "their" = "its"
): string {
  const sentence = `Error in ${possessive} ${codeNames[what]}: ${error}.`;
  return location === undefined ? sentence : `${sentence} (${location})`;
}

const NAMED = 3;

function groupLine(group: readonly PageObjectCodeFailure[]): string {
  const [first] = group;
  const names = [...new Set(group.map(({ where }) => where))];
  if (names.length === 1) return pageObjectCodeSentence(first!);
  const who =
    names.length > NAMED
      ? `${names.slice(0, NAMED).join(", ")} and ${names.length - NAMED} more`
      : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `${who}: ${pageObjectCodeError(first!, "their")}`;
}

/**
 * One of ayme's own diagnostics that leaves something absent or unreadable,
 * in the wording the console gives it. It is not Page Object Code that
 * threw, so it has no `where` or `what` to group by and stays out of the
 * failures a Session's `--json` answers carry.
 */
export type PageObjectDiagnostic = { readonly diagnostic: string };

/** What the block lists: Page Object Code that threw, or a diagnostic. */
export type PageObjectCodeEntry = PageObjectCodeFailure | PageObjectDiagnostic;

function isDiagnostic(
  entry: PageObjectCodeEntry
): entry is PageObjectDiagnostic {
  return "diagnostic" in entry;
}

/** The Page Object Code that threw among `entries`, in their order. */
export function failuresIn(
  entries: readonly PageObjectCodeEntry[]
): PageObjectCodeFailure[] {
  return entries.filter(
    (entry): entry is PageObjectCodeFailure => !isDiagnostic(entry)
  );
}

function failureLines(failures: readonly PageObjectCodeFailure[]): string[] {
  // One line for the same code, error and place, so one broken base class
  // does not flood the answer, and one error thrown at two places keeps both.
  const groups = new Map<string, PageObjectCodeFailure[]>();
  for (const failure of failures) {
    const key = JSON.stringify([failure.what, failure.error, failure.location]);
    const group = groups.get(key);
    if (group) group.push(failure);
    else groups.set(key, [failure]);
  }
  return [...groups.values()].map(groupLine);
}

/** The block that lists `entries`, which follows a listing's Tab line;
 * undefined while none failed. */
export function pageObjectCodeBlock(
  entries: readonly PageObjectCodeEntry[]
): string | undefined {
  if (entries.length === 0) return undefined;
  const diagnostics = entries.filter(isDiagnostic);
  const heading =
    diagnostics.length === 0
      ? "Page Object Code threw on this Tab, so ayme leaves out what it reads:"
      : "ayme leaves out what it can't read on this Tab:";
  return [
    heading,
    ...[
      ...failureLines(failuresIn(entries)),
      ...new Set(diagnostics.map(({ diagnostic }) => diagnostic)),
    ].map((line) => `- ${line}`),
  ].join("\n");
}
