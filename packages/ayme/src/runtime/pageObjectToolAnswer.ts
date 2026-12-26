// What a Page Object Tool's Run answers, whoever its Caller: application
// code, the Inspector and a Session's `ayme` commands all get this answer, and the
// Run log records it as the Run's result.
import {
  elementRefsOf,
  failuresIn,
  renderPageObjectTreeChanges,
  type PageObjectCodeFailure,
  type PageObjectTreeRead,
} from "../page-objects/domain";
import { InPageVersionError } from "../in-page";
import type { ActionResult } from "../page-state/domain";
import { failedAfterFullLoad, wasRefused } from "../runs/application";
import type { JsonValue } from "../shared";

/** The page as a Page Object Tool's Run reaches it, inside the Run's turn. */
type PageObjectToolPage = {
  /**
   * The Page Object Tree now, and the capture of the page it was read from,
   * with each ref of `follow` followed to the ref its element has now.
   */
  readPageObjectTree(follow?: readonly string[]): Promise<PageObjectTreeRead>;
  url(): string;
};

export type PageObjectToolAnswer = {
  /**
   * Whether the page settled after the action. `false` while a new document
   * loads, too.
   */
  settled: boolean;
  /** What the Page Object Action returned, as JSON, when JSON can hold it. */
  result?: JsonValue;
  /**
   * What the action returned as Node prints it, in place of `result`, when it
   * is not JSON: a field of its own, so it cannot be taken for a string the
   * action returned. Absent for a Page Object the action is declared to
   * return.
   */
  resultText?: string;
  /** The URL, when the action changed it. */
  url?: string;
  /** The Page Objects that appeared or went away, the values that changed, and the collections that only changed order, as a tree. */
  changes?: string;
};

/**
 * Runs `act`, a Page Object Tool's action with its settle wait, between two
 * reads of `page`'s Page Object Tree, and answers with how the tree changed.
 * Its refusal or failure is the error, with `changes` when the tree changed,
 * and, as `pageObjectCodeFailures`, the Page Object Code that threw on the
 * page it was judged against: what a Session lists in a refused call's JSON
 * answer.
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
  // A refusal may throw before `act` returns a promise.
  const acting = new Promise<ActionResult>((resolve) => resolve(act()));
  const result = await acting.catch(async (error: unknown) => {
    if (failedAfterFullLoad(error))
      throw withFields(error, {
        changes: undefined,
        pageObjectCodeFailures: undefined,
      });
    const after = await page
      .readPageObjectTree(before && elementRefsOf(before))
      .catch(() => undefined);
    const failures = failuresIn(before?.threw ?? []);
    throw withFields(error, {
      changes:
        (before && after && renderPageObjectTreeChanges(before, after)) ||
        undefined,
      pageObjectCodeFailures:
        wasRefused(error) && failures.length ? failures : undefined,
    });
  });
  return answerOf(page, result, before, url);
}

type ErrorFields = {
  changes: string | undefined;
  pageObjectCodeFailures: readonly PageObjectCodeFailure[] | undefined;
};

/**
 * A failed action's error with how the Page Object Tree changed while it
 * ran, as a successful call's answer carries it, so a Caller sees what a
 * half-run action did, and the Page Object Code that threw on a refusal's
 * page; without a field, the error has none, not even one an earlier call
 * left on an error the action threw again. A thrown value that is no Error
 * becomes one with its text, keeping the value as its `cause`, and a frozen
 * Error is carried by one that inherits from it.
 */
function withFields(error: unknown, fields: ErrorFields): unknown {
  const entries = Object.entries(fields);
  const given = Object.fromEntries(
    entries.filter(([, value]) => value !== undefined)
  );
  if (!(error instanceof Error))
    return Object.keys(given).length === 0
      ? error
      : Object.assign(new Error(String(error), { cause: error }), given);
  try {
    for (const [key] of entries)
      delete (error as unknown as Record<string, unknown>)[key];
    return Object.assign(error, given);
  } catch {
    return Object.create(
      error,
      Object.fromEntries(
        entries.map(([key, value]) => [
          key,
          { value, enumerable: value !== undefined },
        ])
      )
    ) as Error;
  }
}

async function answerOf(
  page: PageObjectToolPage,
  { settled, result, resultText, loading }: ActionResult,
  before: PageObjectTreeRead | undefined,
  url: string
): Promise<PageObjectToolAnswer> {
  const answer: PageObjectToolAnswer = {
    settled,
    ...(result === undefined ? {} : { result }),
    ...(resultText === undefined ? {} : { resultText }),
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
  const after = await page
    .readPageObjectTree(before && elementRefsOf(before))
    .catch(() => undefined);
  const changes = before && after && renderPageObjectTreeChanges(before, after);
  if (changes) answer.changes = changes;
  return answer;
}
