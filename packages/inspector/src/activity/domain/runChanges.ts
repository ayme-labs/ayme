// SPIKE (one window), do not merge: what a Run changed, read from what its
// Caller received, and why a later Run could not find its Page Object.
import { pageObjectsToolName, type Run } from "../../runs/domain";
import { rowsOf, type ActivityBlock } from "./activityRows";
import { removedIds } from "./pageObjectChanges";

/** How the Page Objects changed with the Run, in the notation of a Page
 * Object Tool's `changes`; undefined when its result names none. */
export function runChanges(
  run: Pick<Run, "result" | "toolName">
): string | undefined {
  // A read of the page answers with the whole tree, which is no change.
  if (run.result === undefined || run.toolName === pageObjectsToolName)
    return undefined;
  try {
    const told = JSON.parse(run.result) as unknown;
    const changes =
      typeof told === "string"
        ? told
        : told !== null && typeof told === "object" && "changes" in told
          ? told.changes
          : undefined;
    return typeof changes === "string" && changes.trim() !== ""
      ? changes
      : undefined;
  } catch {
    // A result that is no JSON names no changes.
    return undefined;
  }
}

/** The ids of the Page Objects a Run names: the one it ran on, and those
 * its error tells of. */
function idsNamed(run: Run): string[] {
  const own = typeof run.arguments.id === "string" ? [run.arguments.id] : [];
  const told = `${run.error ?? ""} ${run.cause ?? ""}`.match(/\bpo\d+\b/g);
  return [...new Set([...own, ...(told ?? [])])];
}

/**
 * For each failed Run that names a Page Object an earlier row of the list
 * removed: what removed it and when, by the Run's id. A person who reads a
 * failure then sees its cause without scrolling back for it.
 */
export function removalCauses(
  blocks: readonly ActivityBlock[]
): Map<string, { id: string; by: string; at: number }> {
  const causes = new Map<string, { id: string; by: string; at: number }>();
  const removed = new Map<string, { by: string; at: number }>();
  const rows = rowsOf(blocks).sort((a, b) => a.at - b.at);
  for (const row of rows) {
    if (row.kind === "visit") continue;
    if (row.kind === "entry") {
      const changes = row.entry.pageObjectChanges;
      if (changes)
        for (const id of removedIds(changes))
          removed.set(id, { by: "a recorded step", at: row.at });
      continue;
    }
    for (const run of [...row.runs].reverse()) {
      if (run.status === "failed") {
        const id = idsNamed(run).find((named) => removed.has(named));
        if (id) causes.set(run.id, { id, ...removed.get(id)! });
      }
      const changes = runChanges(run);
      if (changes)
        for (const id of removedIds(changes))
          removed.set(id, { by: run.toolName, at: run.startedAt });
    }
  }
  return causes;
}
