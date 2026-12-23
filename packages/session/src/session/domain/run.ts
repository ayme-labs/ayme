import type { PageObjectCodeFailure } from "./listing";

/** What a Run answered: the short answer every Caller reads. */
export type RunAnswer = {
  /** Whether the page settled after the action; not while a new document
   * the action started still loads. */
  readonly settled: boolean;
  /** What the action returned, when it returned something JSON can hold. */
  readonly result?: unknown;
  /** What the action returned as text, in place of `result`, when it is not JSON. */
  readonly resultText?: string;
  /** The URL, when the action changed it. */
  readonly url?: string;
  /** How the Page Object Tree changed, as a tree. */
  readonly changes?: string;
};

/** Why a Run was refused or failed, in the sentence an agent reads today,
 * with how the Page Object Tree changed while it ran, when it changed.
 * `going` is the Run's own work when it is still under way, as after an
 * error its code left uncaught: it keeps the Tab's turn until it settles.
 * `failures` are the Page Object Code that threw on the page a refusal was
 * judged against, which the refusal's JSON answer lists. `invalidUrl` says
 * the browser refused to go to a URL that is not a whole one. */
export class RunError extends Error {
  constructor(
    message: string,
    readonly changes?: string,
    readonly going?: Promise<unknown>,
    readonly failures?: readonly PageObjectCodeFailure[],
    readonly invalidUrl?: true
  ) {
    super(message);
  }
}

/** Why a Run failed before its action started, so nothing of the action
 * ran: the project's Node Host never asked its Host to run the action's
 * method. */
export class ActionNotStarted extends RunError {}
