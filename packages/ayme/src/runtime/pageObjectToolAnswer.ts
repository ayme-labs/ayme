// What a Page Object Tool's Run answers, whoever its Caller: application
// code, WebMCP and a Session's `ayme` commands all get this answer, and the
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
export type PageObjectToolPage = {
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
    const failure = withoutChanges(error);
    if (failedAfterFullLoad(error)) throw failure;
    throw withTreeChanges(
      failure,
      before,
      await page.readPageObjectTree().catch(() => undefined)
    );
  });
  return answerOf(page, result, before, url);
}

/**
 * A failed action's error without the `changes` it already carried, such as
 * one an earlier call left on an error the action threw again: what this
 * call's error says changed is this call's alone.
 */
function withoutChanges(error: unknown): unknown {
  if (error instanceof Error) delete (error as { changes?: string }).changes;
  return error;
}

/**
 * A failed action's error with how the Page Object Tree changed while it
 * ran, when it changed, as a successful call's answer carries it: a Caller
 * sees what a half-run action did.
 */
function withTreeChanges(
  error: unknown,
  before: PageObjectTreeRead | undefined,
  after: PageObjectTreeRead | undefined
): unknown {
  const changes = before && after && renderPageObjectTreeChanges(before, after);
  if (changes && error instanceof Error)
    (error as Error & { changes?: string }).changes = changes;
  return error;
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
