// What an action came to, as every host reads it (ADR-0049).

/** One document's identity: a new token is a new document. */
export type DocumentToken = string & { readonly __brand: "DocumentToken" };

/**
 * What an action came to, once its page settled or a full load started:
 * `stable` says whether the page went quiet before the deadline. `threw`
 * carries what perform threw.
 */
export type ActionOutcome<T> =
  | { kind: "settled"; result: T; stable: boolean }
  | { kind: "threw"; error: unknown; stable: boolean }
  | { kind: "loading"; url: string };
