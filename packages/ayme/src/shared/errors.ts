/**
 * What an ayme failure is about. Browser action failures are not ayme errors:
 * Playwright Lite's errors pass through with their own name.
 */
export type AymeErrorKind = "input" | "resolution" | "runtime";

/** A failure ayme raises itself. `name` is the class name. */
export abstract class AymeError extends Error {
  abstract override readonly name: string;
  abstract readonly kind: AymeErrorKind;
}

/** The caller's arguments are wrong. */
export class ToolInputError extends AymeError {
  override readonly name = "ToolInputError";
  readonly kind = "input";
}

/** A Structural Ref or a Page Object instance does not match the live page. */
export class RefResolutionError extends AymeError {
  override readonly name = "RefResolutionError";
  readonly kind = "resolution";
}

/**
 * A `RuntimeStateError` that callers recognise without matching its message.
 * `active-owner`: another runtime session is already started in the document.
 */
export type RuntimeStateErrorCode = "active-owner" | "same-named-class";

/** ayme is not set up for this call. */
export class RuntimeStateError extends AymeError {
  override readonly name = "RuntimeStateError";
  readonly kind = "runtime";
  readonly code?: RuntimeStateErrorCode;

  constructor(
    message: string,
    options?: ErrorOptions & { code?: RuntimeStateErrorCode }
  ) {
    super(message, options);
    this.code = options?.code;
  }
}

/** Whether `error` is Playwright's for a call whose context a navigation destroyed. */
export function contextDestroyed(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message.includes("Execution context was destroyed")
  );
}

// What Playwright says of a call whose page or browser closed under it.
const CLOSED = [
  // Not Playwright's whole sentence: builtEntries.check.test.ts takes a
  // built entry that holds it for one that bundles Playwright Lite.
  "browser has been closed",
  // Playwright before 1.40, which ayme's peer range allows: the page closed,
  // and the browser's process ended.
  "Target closed",
  "Browser closed",
];

/** Whether `error` is Playwright's for a call whose page loaded or closed under it. */
export function pageWentAway(error: unknown): boolean {
  return (
    contextDestroyed(error) ||
    (error instanceof Error &&
      CLOSED.some((words) => error.message.includes(words)))
  );
}

/**
 * A thrown error as text: its full message, prefixed with its name unless
 * that is plain "Error".
 */
export function errorText(error: unknown): string {
  try {
    if (!(error instanceof Error)) return String(error);
    if (!error.name || error.name === "Error") return error.message;
    return `${error.name}: ${error.message}`;
  } catch {
    // A thrown value can have no text, such as an object with no prototype,
    // and a report of what threw must not throw in its turn.
    return "an unreadable value";
  }
}

/** `text` closed with a full stop, unless it already ends in `.`, `?` or `!`,
 * which a trailing ` (file:line)` may follow. */
export const asSentence = (text: string): string =>
  /[.?!](\s\([^()]*\))?$/.test(text) ? text : `${text}.`;
