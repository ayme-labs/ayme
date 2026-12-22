// SPIKE (one window), do not merge.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TimelineEntry } from "@ayme-dev/recorder/contract";
import { timelineOf, useArriving } from "@ayme-dev/recorder-window/parts";

import { useCopy } from "../../shared/presentation";
import { timelineRows } from "../../runs/domain";
import { type RunsProps, useRunsTimeline } from "../../runs/presentation";
import {
  activityRows,
  happened,
  namedClasses,
  type ActivityShow,
} from "../domain";
import { ActivityView } from "../view";
import type { Recording } from "./useRecording";

export type ActivityProps = Pick<
  RunsProps,
  | "runs"
  | "unscopedRuns"
  | "scopeLabel"
  | "allRuns"
  | "onAllRunsChange"
  | "open"
  | "onOpenChange"
  | "onClear"
  | "focus"
  | "onFocusShown"
  | "onHover"
  | "canHighlight"
> & {
  recording: Recording;
  maximized: boolean;
  onMaximizedChange: (maximized: boolean) => void;
  /** The classes of the Page Objects the selection names; none for a
   * selection that names the whole page, which every step belongs to. */
  scopeClasses?: ReadonlySet<string> | undefined;
  onPickClass?: ((className: string) => void) | undefined;
};

/** How near the end the list is still "at the end", in pixels. */
const NEAR_END = 48;

/**
 * Concept B's region: the Session's Runs and the recording's steps as one
 * list, oldest first, which follows its newest row while the person is at
 * the end of it.
 */
export function Activity({
  runs,
  unscopedRuns = runs,
  scopeLabel,
  allRuns,
  onAllRunsChange,
  open,
  onOpenChange,
  onClear,
  focus,
  onFocusShown,
  onHover,
  canHighlight,
  recording,
  maximized,
  onMaximizedChange,
  scopeClasses,
  onPickClass,
}: ActivityProps) {
  const [show, setShow] = useState<ActivityShow>("all");
  const timeline = useRunsTimeline(focus, open, onFocusShown);
  const { copied, copy } = useCopy();
  const { state, recordings } = recording;
  const { commands, setup } = timelineOf(state);

  const rows = useMemo(() => {
    const inScope = (entry: TimelineEntry) => {
      if (allRuns || !scopeClasses) return true;
      const changes = entry.pageObjectChanges;
      if (!changes) return false;
      const named = namedClasses(changes);
      return [...scopeClasses].some((name) => named.has(name));
    };
    return activityRows(timelineRows(unscopedRuns, runs), recordings, {
      show,
      inScope,
    });
  }, [unscopedRuns, runs, recordings, show, allRuns, scopeClasses]);
  const total = useMemo(
    () => happened(activityRows(timelineRows(unscopedRuns), recordings)),
    [unscopedRuns, recordings]
  );

  // The list follows its end while the person is there: a step or a Run
  // that arrives stays in view. One who scrolled up is left where they are.
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const empty = rows.length === 0;
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const note = () => {
      atEnd.current =
        element.scrollHeight - element.clientHeight - element.scrollTop <
        NEAR_END;
    };
    element.addEventListener("scroll", note, { passive: true });
    return () => element.removeEventListener("scroll", note);
    // The scroller is another element once the list has rows.
  }, [open, empty]);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && atEnd.current) element.scrollTop = element.scrollHeight;
  });

  const arriving = useArriving(state);

  return (
    <ActivityView
      arriving={arriving}
      rows={rows}
      total={total}
      open={open}
      onOpenChange={onOpenChange}
      maximized={maximized}
      onMaximizedChange={(next) => {
        if (next) onOpenChange(true);
        onMaximizedChange(next);
      }}
      show={show}
      onShowChange={setShow}
      scopeLabel={scopeLabel}
      allRuns={allRuns}
      onAllRunsChange={onAllRunsChange}
      onClearRuns={onClear}
      controls={recording.controls}
      primary={recording.primary}
      live={recording.live}
      status={recording.status}
      failed={recording.failed}
      commands={commands}
      {...(setup === undefined ? {} : { setup })}
      onCommand={recording.send}
      onAsk={recording.ask}
      onReviewRun={(steps, discard) => {
        for (const step of steps)
          if (Boolean(step.discarded) !== discard)
            recording.send({
              type: discard ? "discard" : "restore",
              entry: step.id,
            });
      }}
      onPickClass={onPickClass}
      onHover={onHover}
      canHighlight={canHighlight}
      scroller={scroller}
      copied={copied}
      onCopy={(id, text) => copy(text, id)}
      timeline={timeline.timeline}
      closedRuns={timeline.closedRuns}
      openFolds={timeline.openFolds}
      openResults={timeline.openResults}
      flashing={timeline.flashing}
      toggleRun={timeline.toggleRun}
      toggleFold={timeline.toggleFold}
      toggleResult={timeline.toggleResult}
      copyResult={timeline.copyResult}
      copiedResult={timeline.copiedResult}
      shownAt={timeline.shownAt}
    />
  );
}
