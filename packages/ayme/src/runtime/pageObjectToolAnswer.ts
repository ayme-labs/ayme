// What a Page Object Tool's Run answers, whoever its Caller: application
// code, the Inspector and a Session's `ayme` commands all get this answer, and the
// Run log records it as the Run's result.
import {
  renderPageObjectTreeChanges,
  type PageObjectTreeRead,
} from "../page-objects/domain";
import { InPageVersionError } from "../in-page";
import type { ActionResult } from "../page-state/domain";
import { failedAfterFullLoad } from "../runs/application";
import type { JsonValue } from "../shared";

/** The page as a Page Object Tool's Run reaches it, inside the Run's turn. */
type PageObjectToolPage = {
  /** The Page Object Tree now, and the capture of the page it was read from. */
  readPageObjectTree(): Promise<PageObjectTreeRead>;
  url(): string;
};

export type PageObjectToolAnswer = {
  /**
   * Whether the page settled after the action. `false` while a new document
   * the action started loads, too.
   */
  settled: boolean;
  /** What the Page Object Action returned, when it returned something. */
  result?: JsonValue;
  /** The URL, when the action changed it. */
  url?: string;
  /** The Page Objects that appeared or went away, and the values that changed, as a tree. */
  changes?: string;
};

/**
 * Runs `act`, a Page Object Tool's action with its settle wait, between two
 * reads of `page`'s Page Object Tree, and answers with how the tree changed.
 * Its refusal or failure is the error, with `changes` when the tree changed.
 * The caller runs this inside the Run's turn, so the changes are that
 * action's alone; the read before it probes the page, so `act` looks its
 * tool up against current availability.
 */
export async function answerPageObjectTool(
  page: PageObjectToolPage,
  act: () => Promise<ActionResult>
): Promise<PageObjectToolAnswer> {
  // A page of another in-page version runs no tool, so its error is the
  // answer; any other failed read only leaves out the changes.
  const before = await page.readPageObjectTree().catch((error: unknown) => {
    if (error instanceof InPageVersionError) throw error;
    return undefined;
  });
  const url = page.url();
  const result = await act().catch(async (error: unknown) => {
    if (failedAfterFullLoad(error)) throw withChanges(error, undefined);
    const after = await page.readPageObjectTree().catch(() => undefined);
    throw withChanges(
      error,
      (before && after && renderPageObjectTreeChanges(before, after)) ||
        undefined
    );
  });
  return answerOf(page, result, before, url);
}

/**
 * A failed action's error with how the Page Object Tree changed while it
 * ran, as a successful call's answer carries it, so a Caller sees what a
 * half-run action did; without `changes`, the error has none, not even
 * one an earlier call left on an error the action threw again. A thrown
 * value that is no Error becomes one with its text, keeping the value as
 * its `cause`, and a frozen Error is carried by one that inherits from it.
 */
function withChanges(error: unknown, changes: string | undefined): unknown {
  if (!(error instanceof Error))
    return changes === undefined
      ? error
      : Object.assign(new Error(String(error), { cause: error }), { changes });
  try {
    if (changes === undefined) delete (error as { changes?: string }).changes;
    else Object.assign(error, { changes });
    return error;
  } catch {
    return Object.create(error, {
      changes: { value: changes, enumerable: changes !== undefined },
    }) as Error;
  }
}

async function answerOf(
  page: PageObjectToolPage,
  { settled, result, loading }: ActionResult,
  before: PageObjectTreeRead | undefined,
  url: string
): Promise<PageObjectToolAnswer> {
  const answer: PageObjectToolAnswer = {
    settled,
    ...(result === undefined ? {} : { result }),
  };
  // A full load ends this document: its tree is not read again, and the
  // page has not settled until the new one has loaded.
  if (loading !== undefined)
    return {
      ...answer,
      settled: false,
      ...(loading === url ? {} : { url: loading }),
    };
  const now = page.url();
  if (now !== url) answer.url = now;
  const after = await page.readPageObjectTree().catch(() => undefined);
  const changes = before && after && renderPageObjectTreeChanges(before, after);
  if (changes) answer.changes = changes;
  return answer;
}
