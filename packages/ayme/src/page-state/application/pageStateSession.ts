import { isJsonValue, type ActionOutcome } from "../../shared";
import type { ActionResult } from "../domain/actionResult";

/**
 * The Page State Session's port for its actions: `begin` arms the watch for
 * a full load, and its `perform` runs the action and waits for a Settled
 * Page, bounded by a deadline, or answers at once when the action starts a
 * full page load.
 */
export type ActionPage = {
  begin(): Promise<PageAction>;
};

/** An action begun on the page. */
export type PageAction = {
  /** Never throws what `perform` throws: that comes back as `threw`. */
  perform<T>(perform: () => T | Promise<T>): Promise<ActionOutcome<T>>;
};

/** A document's Page State Session: the actions it runs, through `actionPage`. */
export class PageStateSession {
  constructor(private readonly actionPage: ActionPage) {}

  /**
   * Run `perform` as an action: wait for a Settled Page after it and answer
   * with what it returned, when that is JSON, and whether the page settled
   * before the deadline. What `perform` throws travels on once the page
   * settled.
   *
   * An action that starts a full page load answers at once when the page
   * reports the load start, before the old document goes away, else once
   * `perform` returns, with the URL that is loading. `perform` and the
   * settle wait are left to finish on their own; their outcome is never
   * reported. A navigation that stays in the document leaves the action to
   * settle as usual.
   */
  async runAction(perform: () => unknown): Promise<ActionResult> {
    const action = await this.actionPage.begin();
    const outcome = await action.perform(perform);
    if (outcome.kind === "loading")
      return { settled: false, loading: outcome.url };
    if (outcome.kind === "threw") throw outcome.error;
    return {
      settled: outcome.stable,
      ...(outcome.result !== undefined && isJsonValue(outcome.result)
        ? { result: outcome.result }
        : {}),
    };
  }
}
