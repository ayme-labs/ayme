import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  callers,
  type Run as LogRun,
  type JsonValue,
} from "@ayme-dev/ayme/inspector";

import { inspectorClient, useTabState } from "../../shared/infrastructure";
import {
  rowIdOf,
  shownRuns,
  type RunNotes,
  type RunTarget,
} from "../domain/logRuns";
import type { CollectionItem, Run, ToolArguments } from "../domain/run";
import { decodeRuns, encodeRuns, runsKey } from "../domain/storedRuns";

/** The key of when Runs was last cleared in the tab's storage. */
const clearedKey = "ayme-inspector:runs-cleared";

const NO_RUNS: readonly LogRun[] = Object.freeze([]);
const NO_NOTES: ReadonlyMap<string, RunNotes> = new Map();

/**
 * A run the panel asked for and has no answer to yet. The log lists it once
 * the Tab starts it, since a Tab runs one tool at a time.
 */
type PendingRun = {
  toolName: string;
  /** Its input as JSON, which tells it from another run of the tool. */
  input: string;
  item?: CollectionItem;
  /** The log Run it became, by row id, once listed. */
  rowId?: string;
};

/**
 * Runs as the panel shows them, newest first: the page's Run log, every
 * Caller's Runs with the Runs they started nested under them, each on the
 * collection item its ref named when it started, and each Run's
 * Interactions. The rows shown are kept for the tab, so a reload still shows
 * them, as earlier page rows. `invoke` runs a
 * tool as the Inspector; until the log lists that Run it is in `waiting`. A
 * Run refused before it started, which the log never lists, shows as failed
 * with why.
 */
export function useRuns({
  onSettled,
  itemOf,
}: {
  onSettled: () => void;
  /** The item of the rooted tool `toolName` that the Page Object id `id` names now. */
  itemOf: (toolName: string, id: string) => CollectionItem | undefined;
}) {
  const [stored, setStored] = useTabState(runsKey, decodeRuns, encodeRuns);
  // The rows kept from before the panel mounted, read once.
  const [earlier, setEarlier] = useState(stored);
  const [clearedAt, setClearedAt] = useTabState(clearedKey, decodeTime);
  const [log, setLog] = useState<{
    runs: readonly LogRun[];
    notes: ReadonlyMap<string, RunNotes>;
  }>({ runs: NO_RUNS, notes: NO_NOTES });
  const pending = useRef<PendingRun[]>([]);
  // The pending ones the log has not listed, as the panel shows them.
  const [waiting, setWaiting] = useState<readonly PendingRun[]>([]);
  const showWaiting = useCallback(
    () => setWaiting(pending.current.filter((run) => !run.rowId)),
    []
  );
  // The panel's Runs refused before they started, newest first.
  const [refused, setRefused] = useState<readonly Run[]>([]);

  useEffect(() => {
    /**
     * The item a new Run is on: a run of the panel's has the item it was
     * started on; any other, the item its `id` names on the page now.
     */
    const itemOfNewRun = (run: LogRun, rowId: string): RunNotes => {
      const panelRun =
        run.by === callers.inspector && run.status === "running"
          ? pending.current.find(
              (candidate) =>
                candidate.rowId === undefined &&
                candidate.toolName === run.tool &&
                candidate.input === JSON.stringify(run.input)
            )
          : undefined;
      if (panelRun) panelRun.rowId = rowId;
      const id = (run.input as { id?: unknown } | undefined)?.id;
      const item =
        panelRun?.item ??
        (typeof id === "string" ? itemOf(run.tool, id) : undefined);
      return item ? { item } : {};
    };

    const client = inspectorClient();
    // The Runs seen so far, by row id.
    const seen = new Set<string>();
    const read = (runs: readonly LogRun[]) => {
      const listed = new Set(runs.map(rowIdOf));
      // What the panel knows of a Run goes when the log drops the Run.
      for (const rowId of seen) if (!listed.has(rowId)) seen.delete(rowId);
      const fresh = new Map<string, RunNotes>();
      for (const run of runs) {
        const rowId = rowIdOf(run);
        if (seen.has(rowId)) continue;
        seen.add(rowId);
        fresh.set(rowId, {
          ...targetOf(run.tool),
          ...itemOfNewRun(run, rowId),
        });
      }
      setLog((current) => {
        const notes = new Map(
          [...current.notes].filter(([rowId]) => listed.has(rowId))
        );
        for (const [rowId, runNotes] of fresh)
          notes.set(rowId, { ...notes.get(rowId), ...runNotes });
        return { runs, notes };
      });
      showWaiting();
    };

    // The Run log comes through the Inspector contract: its state lists the
    // Runs, and says again whenever anything else in it changed.
    let followed: readonly LogRun[] | undefined;
    const follow = () => {
      const runs = client.current().runs as readonly LogRun[];
      if (runs === followed) return;
      followed = runs;
      read(runs);
    };
    const unsubscribeFromLog = client.subscribe(follow);
    follow();
    return unsubscribeFromLog;
  }, [itemOf, showWaiting]);

  const runs = useMemo(
    () =>
      [
        ...refused.filter((run) => run.startedAt > clearedAt),
        ...shownRuns({
          log: log.runs,
          notes: log.notes,
          earlier,
          clearedAt,
        }),
      ].sort((a, b) => b.startedAt - a.startedAt),
    [refused, log, earlier, clearedAt]
  );
  useEffect(() => setStored(runs), [runs, setStored]);

  const invoke = useCallback(
    async (toolName: string, args: ToolArguments, item?: CollectionItem) => {
      const panelRun: PendingRun = {
        toolName,
        input: JSON.stringify(args),
        ...(item ? { item } : {}),
      };
      pending.current.push(panelRun);
      showWaiting();
      const startedAt = Date.now();
      try {
        // A failed Run is the log's to record, which the panel shows.
        await inspectorClient().runTool({
          name: toolName,
          input: args as JsonValue,
          by: callers.inspector,
        });
      } catch (error) {
        // Refused before it started, as at a dialog: the log never had it.
        if (panelRun.rowId === undefined)
          setRefused((current) => [
            {
              id: `refused-${startedAt}-${current.length}`,
              by: callers.inspector,
              toolName,
              ...(item ? { item, objectPath: item.path } : {}),
              arguments: args,
              status: "failed",
              error: error instanceof Error ? error.message : String(error),
              startedAt,
              interactions: [],
              children: [],
            },
            ...current,
          ]);
      } finally {
        pending.current.splice(pending.current.indexOf(panelRun), 1);
        showWaiting();
        onSettled();
      }
    },
    [onSettled, showWaiting]
  );

  const clear = useCallback(() => {
    setClearedAt(Date.now());
    setEarlier([]);
    setRefused([]);
  }, [setClearedAt]);

  return { runs, waiting, invoke, clear };
}

/** When Runs was last cleared, from its stored value; never by default. */
function decodeTime(stored: unknown): number {
  return typeof stored === "number" ? stored : 0;
}

/**
 * The Page Object Model and Page Object a Page Object tool runs on, from
 * the registry as it is now. The ref identifies its instance separately.
 */
function targetOf(toolName: string): { target?: RunTarget } {
  const pomTool = inspectorClient()
    .current()
    .tools.find(
      (candidate) =>
        candidate.name === toolName && candidate.className !== undefined
    );
  if (!pomTool) return {};
  return {
    target: {
      className: pomTool.className!,
    },
  };
}
