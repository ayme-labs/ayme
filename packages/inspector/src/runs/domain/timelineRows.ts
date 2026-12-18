import { isPanelRun } from "./logRuns";
import type { Run } from "./run";

/**
 * The timeline's rows, newest first: a row per Run, except that consecutive
 * reads of the Page Object Tree by one Caller on one page share a row, so an
 * agent's reads between its calls don't outnumber the calls. A failed read
 * keeps a row of its own, where it shows, and so does a read from the panel,
 * which its run card links to.
 */
export function timelineRows(runs: readonly Run[]): (readonly Run[])[] {
  const rows: Run[][] = [];
  let previous: string | undefined;
  for (const run of runs) {
    const key = readKey(run);
    if (key !== undefined && key === previous) rows.at(-1)!.push(run);
    else rows.push([run]);
    previous = key;
  }
  return rows;
}

/** What a read shares with the reads it folds with; none for another Run. */
function readKey(run: Run) {
  return run.toolName === "page_objects" &&
    run.status !== "failed" &&
    !isPanelRun(run)
    ? `${run.by}|${run.earlierDocument === true}`
    : undefined;
}
