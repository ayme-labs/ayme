// SPIKE (one window), do not merge.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TimelineEntry } from "@ayme-dev/recorder/contract";
import { timelineOf, useArriving } from "@ayme-dev/recorder-window/parts";

import { useCopy } from "../../shared/presentation";
import { timelineRows } from "../../runs/domain";
import { type RunsProps, useRunsTimeline } from "../../runs/presentation";
import {
  activityBlocks,
  namedClasses,
  removalCauses,
  rowsOf,
  RUNS_KEPT,
  tally,
  type ActivitySettings,
  type ActivityShow,
} from "../domain";
import { ActivityView } from "../view";
import { Pulse } from "./Pulse";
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
  settings: ActivitySettings;
  onSettingsChange: (settings: ActivitySettings) => void;
  hasPageObjects: boolean;
  /** The classes of the Page Objects the selection names; none for a
   * selection that names the whole page, which every step belongs to. */
  scopeClasses?: ReadonlySet<string> | undefined;
  onPickClass?: ((className: string) => void) | undefined;
};

/** How near its newest end the list is still "at" it, in pixels. */
const NEAR_END = 48;
/** How long after a press what grows in the list counts as the person's
 * doing, in milliseconds: a card opens within a frame or two. */
const TOUCH_MS = 400;

/**
 * The region below the page: the Session's Runs and the recordings' steps
 * as one list, which follows its newest row while the person is at that
 * end of it, and counts what came while they read further back.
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
  settings,
  onSettingsChange,
  hasPageObjects,
  scopeClasses,
  onPickClass,
}: ActivityProps) {
  const [show, setShow] = useState<ActivityShow>("all");
  const [failedOnly, setFailedOnly] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [chapters, setChapters] = useState<ReadonlyMap<number, boolean>>(
    new Map()
  );
  // What the person saw last before they left the list's newest end.
  const [since, setSince] = useState<number | null>(null);
  const timeline = useRunsTimeline(focus, open, onFocusShown);
  const { copied, copy } = useCopy();
  const { state, recordings } = recording;
  const { commands, setup } = timelineOf(state);
  const { order } = settings;

  const blocks = useMemo(() => {
    const inScope = (entry: TimelineEntry) => {
      if (allRuns || !scopeClasses) return true;
      const changes = entry.pageObjectChanges;
      if (!changes) return false;
      const named = namedClasses(changes);
      return [...scopeClasses].some((name) => named.has(name));
    };
    return activityBlocks(timelineRows(unscopedRuns, runs), recordings, {
      show,
      order,
      failedOnly,
      stepsApart: settings.runSteps === "apart",
      inScope,
    });
  }, [
    unscopedRuns,
    runs,
    recordings,
    show,
    order,
    failedOnly,
    settings.runSteps,
    allRuns,
    scopeClasses,
  ]);
  const everything = useMemo(
    () => activityBlocks(timelineRows(unscopedRuns), recordings),
    [unscopedRuns, recordings]
  );
  const total = useMemo(() => tally(everything), [everything]);
  const causes = useMemo(() => removalCauses(everything), [everything]);
  // When anything last happened, whatever the filters show.
  const latest = useMemo(
    () => rowsOf(everything).reduce((at, row) => Math.max(at, row.at), 0),
    [everything]
  );
  const rows = useMemo(() => rowsOf(blocks), [blocks]);
  const newest = rows.reduce((at, row) => Math.max(at, row.at), 0);
  const fresh =
    since === null
      ? 0
      : rows.filter((row) => row.kind !== "visit" && row.at > since).length;
  const running = unscopedRuns.find((run) => run.status === "running");

  // The list follows its newest end while the person is there: a step or a
  // Run that arrives stays in view. One who scrolled away is left where
  // they are, and told how much came since.
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const seen = useRef(0);
  const empty = blocks.length === 0;
  const toEnd = (element: HTMLElement) => {
    element.scrollTop = order === "oldest" ? element.scrollHeight : 0;
  };
  useEffect(() => {
    seen.current = newest;
  }, [newest]);
  // When the person last pressed or typed in the list: what grows right
  // after is theirs, a card they opened, and does not move the list.
  const touched = useRef(0);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    let lastTop = element.scrollTop;
    const note = () => {
      const top = element.scrollTop;
      // A person leaves the newest end by scrolling away from it. A scroll
      // the other way is the list's own: it grew, or it was moved here.
      const away = order === "oldest" ? top < lastTop : top > lastTop;
      lastTop = top;
      const at =
        order === "oldest"
          ? element.scrollHeight - element.clientHeight - top < NEAR_END
          : top < NEAR_END;
      if (at === atEnd.current) return;
      if (!at && !away) {
        toEnd(element);
        return;
      }
      atEnd.current = at;
      setSince(at ? null : seen.current);
    };
    const touch = () => {
      touched.current = performance.now();
    };
    element.addEventListener("scroll", note, { passive: true });
    element.addEventListener("pointerdown", touch, { passive: true });
    element.addEventListener("keydown", touch, { passive: true });
    // A window made smaller or larger keeps the newest row in view, and so
    // does a row that grows after it arrived, as a step does when its
    // changes are read.
    // Where no ResizeObserver is, as in jsdom, the list follows new rows
    // alone.
    const resized =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => {
            if (!atEnd.current) return;
            if (performance.now() - touched.current < TOUCH_MS) note();
            else toEnd(element);
          });
    resized?.observe(element);
    if (element.firstElementChild) resized?.observe(element.firstElementChild);
    return () => {
      element.removeEventListener("scroll", note);
      element.removeEventListener("pointerdown", touch);
      element.removeEventListener("keydown", touch);
      resized?.disconnect();
    };
    // The scroller is another element once the list has rows, and when
    // the region takes the window or gives it back.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toEnd reads the order alone, which is listed
  }, [open, empty, order, maximized]);
  // What the list gained moves it to its newest end.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && atEnd.current) toEnd(element);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- toEnd reads the order alone, which is listed
  }, [rows.length, newest, order, open, maximized]);

  const arriving = useArriving(state);

  // The failed Run to show where it happened, once the list holds
  // everything again.
  const [revealed, setRevealed] = useState<string | null>(null);
  useEffect(() => {
    if (revealed === null) return;
    const row = scroller.current?.querySelector(
      `[data-run-id="${CSS.escape(revealed)}"]`
    );
    if (!row) return;
    atEnd.current = false;
    setSince(seen.current);
    row.scrollIntoView({ block: "center" });
    const done = setTimeout(() => setRevealed(null), 1600);
    return () => clearTimeout(done);
  }, [revealed, blocks]);

  const giveRoom = (next: boolean) => {
    if (next) onOpenChange(true);
    onMaximizedChange(next);
  };
  // E gives Activity the window or takes it back, while no text field has
  // the key. A folded region opens first: the window would show nothing.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.composedPath()[0];
      if (
        event.key.toLowerCase() !== "e" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        (target instanceof HTMLElement &&
          (target.isContentEditable ||
            ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)))
      )
        return;
      event.preventDefault();
      giveRoom(!open || !maximized);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- giveRoom calls the two handlers the Inspector hands down, which it makes anew each render
  }, [open, maximized]);

  return (
    <ActivityView
      arriving={arriving}
      blocks={blocks}
      total={total}
      settings={settings}
      onSettingsChange={onSettingsChange}
      hasPageObjects={hasPageObjects}
      open={open}
      onOpenChange={onOpenChange}
      maximized={maximized}
      onMaximizedChange={giveRoom}
      show={show}
      onShowChange={setShow}
      failedOnly={failedOnly}
      onFailedOnlyChange={setFailedOnly}
      scopeLabel={scopeLabel}
      allRuns={allRuns}
      onAllRunsChange={onAllRunsChange}
      onClearRuns={onClear}
      controls={recording.controls}
      primary={recording.primary}
      live={recording.live}
      status={recording.status}
      problem={recording.problem}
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
      expanded={expanded}
      onExpandedChange={(id, opened) =>
        setExpanded((known) => {
          const next = new Set(known);
          if (opened) next.add(id);
          else next.delete(id);
          return next;
        })
      }
      chapters={chapters}
      onChapterChange={(number, opened) =>
        setChapters((known) => new Map(known).set(number, opened))
      }
      since={since}
      fresh={fresh}
      onShowNewest={() => {
        const element = scroller.current;
        if (!element) return;
        atEnd.current = true;
        setSince(null);
        toEnd(element);
      }}
      causes={causes}
      runsDropped={unscopedRuns.length >= RUNS_KEPT}
      onReveal={(runId) => {
        setFailedOnly(false);
        setShow("all");
        const chapter = everything.find(
          (block) =>
            block.kind === "chapter" &&
            block.rows.some(
              (row) =>
                row.kind === "runs" && row.runs.some((run) => run.id === runId)
            )
        );
        if (chapter?.kind === "chapter")
          setChapters((known) => new Map(known).set(chapter.recording, true));
        setRevealed(runId);
      }}
      pulse={
        <Pulse
          lastAt={latest > 0 ? latest : null}
          running={
            running
              ? { name: running.toolName, since: running.startedAt }
              : null
          }
        />
      }
      timeline={timeline.timeline}
      closedRuns={timeline.closedRuns}
      openFolds={timeline.openFolds}
      openResults={timeline.openResults}
      flashing={revealed ?? timeline.flashing}
      toggleRun={timeline.toggleRun}
      toggleFold={timeline.toggleFold}
      toggleResult={timeline.toggleResult}
      copyResult={timeline.copyResult}
      copiedResult={timeline.copiedResult}
      shownAt={timeline.shownAt}
    />
  );
}
