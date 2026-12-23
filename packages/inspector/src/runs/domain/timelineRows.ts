import { isPanelRun } from "./logRuns";
import { pageObjectsToolName } from "../../shared/domain";
import type { Run } from "./run";

/**
 * The timeline's rows of the `shown` runs, newest first: a row per Run,
 * except that consecutive reads of the Page Object Tree by one Caller share
 * a row, so an agent's reads between its calls don't outnumber the calls.
 * Reads fold across all of `runs`, so a call that `shown` leaves out, as a
 * scope does, still ends a fold. Reads on the current
 * page and reads on an earlier one don't share a row; reads on two earlier
 * pages do, since a Run records only whether its page is the current one.
 * A failed read keeps a row of its own, where it shows, and so does a read
 * from the panel, which its run card links to.
 */
export function timelineRows(
  runs: readonly Run[],
  shown: readonly Run[] = runs
): (readonly Run[])[] {
  const rows: Run[][] = [];
  let previous: string | undefined;
  for (const run of runs) {
    const key = readKey(run);
    if (key !== undefined && key === previous) rows.at(-1)!.push(run);
    else rows.push([run]);
    previous = key;
  }
  const showing = new Set(shown);
  return rows
    .map((row) => row.filter((run) => showing.has(run)))
    .filter((row) => row.length > 0);
}

/** What a read shares with the reads it folds with; none for another Run. */
function readKey(run: Run) {
  return run.toolName === pageObjectsToolName &&
    run.status !== "failed" &&
    !isPanelRun(run)
    ? `${run.by}|${run.earlierDocument === true}`
    : undefined;
}
