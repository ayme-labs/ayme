import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useCopy } from "../../shared/presentation";
import type { RunFocus } from "../domain/run";

/**
 * The timeline's own state: which runs are closed, which folds of reads are
 * open, which results are open, the run a focus brings into view, opened and
 * flashing briefly, the result just copied, and when the timeline last
 * opened. Once a focus is in view, `onFocusShown` lets it go, so a remount
 * doesn't show it again.
 */
export function useRunsTimeline(
  focus: RunFocus | undefined,
  open: boolean,
  onFocusShown?: () => void
) {
  const [closedRuns, setClosedRuns] = useState<ReadonlySet<string>>(new Set());
  const [openFolds, setOpenFolds] = useState<ReadonlySet<string>>(new Set());
  const [openResults, setOpenResults] = useState<ReadonlySet<string>>(
    new Set()
  );
  // The focus itself, not its run, so asking for a run again flashes anew.
  const [flashing, setFlashing] = useState<RunFocus>();
  const { copied, copy } = useCopy();
  const timeline = useRef<HTMLOListElement>(null);
  const [shownAt, setShownAt] = useState(Date.now);
  const [shown, setShown] = useState(open);
  if (open !== shown) {
    setShown(open);
    setShownAt(Date.now());
  }

  useEffect(() => {
    if (!focus) return;
    setClosedRuns((closed) => {
      const next = new Set(closed);
      next.delete(focus.runId);
      return next;
    });
    setOpenResults((opened) => new Set(opened).add(focus.runId));
    setFlashing(focus);
    const row = timeline.current?.querySelector(
      `[data-run-id="${focus.runId}"]`
    );
    row?.scrollIntoView({ block: "nearest" });
    onFocusShown?.();
  }, [focus, onFocusShown]);

  // A lone read that newer reads fold takes its row away; focus on one of
  // its controls moves to the same control in the fold, or else to the fold.
  const focused = timeline.current?.querySelector<HTMLElement>(":focus");
  useLayoutEffect(() => {
    if (focused?.isConnected === false)
      replacement(timeline.current, focused)?.focus();
  });

  useEffect(() => {
    if (!flashing) return;
    const timer = setTimeout(() => setFlashing(undefined), 1800);
    return () => clearTimeout(timer);
  }, [flashing]);

  return {
    timeline,
    closedRuns,
    openFolds,
    openResults,
    flashing: flashing?.runId,
    toggleRun: (id: string) => setClosedRuns((closed) => toggled(closed, id)),
    toggleFold: (id: string) => setOpenFolds((open) => toggled(open, id)),
    toggleResult: (id: string) => {
      setOpenResults((opened) => toggled(opened, id));
      // A read whose result was opened stays in view when later reads fold
      // it: a lone read's id becomes its fold's.
      setOpenFolds((open) => new Set(open).add(id));
    },
    copiedResult: copied,
    copyResult: (id: string, text: string) => copy(text, id),
    shownAt,
  };
}

/** The set with `id` added, or removed if it was there. */
function toggled(set: ReadonlySet<string>, id: string) {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

/**
 * The control that takes focus over from `lost`, which left the timeline:
 * the same control of the same run, or else the fold that took the run in.
 * A fold that broke up hands its card's focus to its oldest read's card.
 */
function replacement(list: HTMLElement | null, lost: HTMLElement) {
  const row = lost.closest("[data-run-id], [data-fold-id]");
  const run = CSS.escape(
    String(
      row?.getAttribute("data-run-id") ?? row?.getAttribute("data-fold-id")
    )
  );
  return (
    list?.querySelector<HTMLElement>(
      `[data-run-id="${run}"] [data-control="${lost.getAttribute("data-control")}"]`
    ) ??
    list?.querySelector<HTMLElement>(
      `[data-fold-id="${run}"] [data-control="card"]`
    )
  );
}
