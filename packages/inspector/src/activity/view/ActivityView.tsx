// SPIKE (one window), do not merge: concept B, "One timeline". The region
// below the page lists what happened to it, oldest first: the steps a
// person records and the Runs of every Caller, with a recording as a marked
// stretch of the list.
import { useId, type ReactNode, type RefObject } from "react";
import type {
  CommandResult,
  RecorderCommand,
  RecorderCommandType,
  RecordingOutcome,
} from "@ayme-dev/recorder/contract";
import {
  Banner,
  EntryCard,
  EntryFrame,
  entryCardOf,
  GapRow,
  INPUTS_NOT_RECORDED,
  PRIMARY_ICONS,
  reviewOf,
  type Controls,
} from "@ayme-dev/recorder-window/parts";
import {
  BoxIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  EyeIcon,
  GlobeIcon,
  HistoryIcon,
  Maximize2Icon,
  Minimize2Icon,
} from "lucide-react";

import { Button } from "@ayme-dev/design-system/components/button";
import { SegmentedControl } from "@ayme-dev/design-system/components/segmented-control";
import { cn } from "@ayme-dev/design-system/lib/utils";

import { focusRing, pressableIcon } from "../../shared/view";
import { ReadFold, RunRow, type RowProps } from "../../runs/view";
import {
  changeLines,
  happened,
  type ActivityRow,
  type ActivityShow,
  type RecordedStep,
  savedFile,
} from "../domain";

type Ask = (command: RecorderCommand) => Promise<CommandResult | null>;

export type ActivityViewProps = RowProps & {
  /** The rows to list, oldest first. */
  rows: readonly ActivityRow[];
  /** How many things happened at all, whatever the filters show. */
  total: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Whether Activity fills the window, with the page's lenses put away. */
  maximized: boolean;
  onMaximizedChange: (maximized: boolean) => void;
  show: ActivityShow;
  onShowChange: (show: ActivityShow) => void;
  scopeLabel: string;
  allRuns: boolean;
  onAllRunsChange: (all: boolean) => void;
  /** Empties the list of Runs: the recording's steps are the Recorder's. */
  onClearRuns: () => void;
  /** The Recorder's own controls, and the one that records. */
  controls: Controls;
  primary: {
    label: string;
    type: "record" | "stop" | "continue";
    enabled: boolean;
    press: () => void;
  };
  /** A Recorder runs: its controls show in place of Clear. */
  live: boolean;
  status: string | null;
  failed: boolean;
  /** What the engine says applies now, for each step's own controls. */
  commands: readonly RecorderCommandType[];
  /** What the list adds now arrives while the person watches, so it moves
   * in; what was there when the window opened does not. */
  arriving: boolean;
  /** What the Recorder says of its setup, above the recording's first page. */
  setup?: string;
  onCommand: (command: RecorderCommand) => void;
  onAsk: Ask;
  /** Leaves the Run's steps out of the recording, or puts them back. */
  onReviewRun: (steps: readonly RecordedStep[], discard: boolean) => void;
  /** Selects the Page Objects of a class in the tree above. */
  onPickClass?: (className: string) => void;
  openFolds: ReadonlySet<string>;
  toggleFold: (id: string) => void;
  shownAt: number;
  /** The list, which a focused Run scrolls into view in. */
  timeline: RefObject<HTMLOListElement | null>;
  /** The scroller, which follows the newest row. */
  scroller: RefObject<HTMLDivElement | null>;
  copied: string | undefined;
  onCopy: (id: string, text: string) => void;
};

/** A header button with an icon alone, at the header's own size. */
const iconButton = cn(
  "grid size-6.5 flex-none cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-primary/10 aria-pressed:text-primary",
  focusRing,
  pressableIcon
);

export function ActivityView({
  rows,
  total,
  open,
  onOpenChange,
  maximized,
  onMaximizedChange,
  show,
  onShowChange,
  scopeLabel,
  allRuns,
  onAllRunsChange,
  onClearRuns,
  controls,
  primary,
  live,
  status,
  failed,
  ...list
}: ActivityViewProps) {
  const PrimaryIcon = PRIMARY_ICONS[primary.type];
  const recording = live && primary.type === "stop";
  const expand = maximized ? "Show the page" : "Give Activity the whole window";
  return (
    <>
      <div
        role="toolbar"
        aria-label="Activity"
        className={cn(
          "flex min-h-region-header flex-none flex-wrap items-center gap-x-2 gap-y-1 py-1 pr-2.5 pl-3.5 text-xs font-semibold text-muted-foreground",
          open && "border-b"
        )}
      >
        <button
          type="button"
          aria-expanded={open}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1.5 rounded-sm tracking-wider uppercase",
            focusRing
          )}
          onClick={() => onOpenChange(!open)}
        >
          <ChevronRightIcon
            className={cn("size-3", open && "rotate-90")}
            aria-hidden
          />
          {recording ? (
            <span
              aria-label="Recording"
              role="img"
              className="size-2 rounded-full bg-destructive motion-safe:animate-pulse"
            />
          ) : (
            <HistoryIcon className="size-3.5" aria-hidden />
          )}
          Activity · {total}
        </button>
        <Button
          variant="secondary"
          size="xs"
          disabled={!primary.enabled}
          onClick={primary.press}
        >
          <PrimaryIcon className="fill-current" />
          {primary.label === "Continue recording" ? "Continue" : primary.label}
        </Button>
        {controls.assert && (
          <button
            type="button"
            className={iconButton}
            aria-label={controls.assert.label}
            title={controls.assert.label}
            aria-pressed={controls.assert.pressed}
            disabled={!controls.assert.enabled}
            onClick={() => list.onCommand(controls.assert!.command)}
          >
            <EyeIcon className="size-3.5" aria-hidden />
          </button>
        )}
        {(status ?? (live && primary.type === "continue")) && (
          <p
            role="status"
            className={cn(
              "m-0 min-w-0 flex-1 truncate font-normal",
              failed && "text-destructive"
            )}
            title={status ?? undefined}
          >
            {status ?? "Paused"}
          </p>
        )}
        <span className="flex-1" />
        {open && (
          <>
            <SegmentedControl
              aria-label="Show"
              value={show}
              onValueChange={onShowChange}
              options={[
                { value: "all", label: "All" },
                { value: "steps", label: "Steps" },
                { value: "runs", label: "Runs" },
              ]}
            />
            <SegmentedControl
              aria-label="Activity scope"
              value={allRuns ? "all" : "selection"}
              onValueChange={(scope) => onAllRunsChange(scope === "all")}
              options={[
                { value: "selection", label: scopeLabel },
                { value: "all", label: "All" },
              ]}
            />
          </>
        )}
        <button
          type="button"
          className={iconButton}
          aria-label={expand}
          title={expand}
          aria-pressed={maximized}
          onClick={() => onMaximizedChange(!maximized)}
        >
          {maximized ? (
            <Minimize2Icon className="size-3.5" aria-hidden />
          ) : (
            <Maximize2Icon className="size-3.5" aria-hidden />
          )}
        </button>
        {live && controls.finish ? (
          <Button
            size="xs"
            disabled={!controls.finish.enabled}
            onClick={() => list.onCommand(controls.finish!.command)}
          >
            {controls.finish.label}
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="xs"
            disabled={!rows.some((row) => row.kind === "runs")}
            onClick={onClearRuns}
          >
            Clear
          </Button>
        )}
      </div>
      {open && (
        <ActivityList
          rows={rows}
          controls={controls}
          empty={
            total > 0 ? (
              allRuns ? (
                "Nothing to show with this filter."
              ) : (
                "Nothing touched this selection yet. Switch to All to see everything."
              )
            ) : (
              <>
                <b className="mb-1 block text-sm text-foreground">
                  Nothing has happened yet.
                </b>
                Runs from this window and from your agent show here, and so does
                what you record.
              </>
            )
          }
          {...list}
        />
      )}
    </>
  );
}

function ActivityList({
  rows,
  empty,
  controls,
  commands,
  arriving,
  setup,
  onCommand,
  onAsk,
  onReviewRun,
  onPickClass,
  openFolds,
  toggleFold,
  shownAt,
  timeline,
  scroller,
  copied,
  onCopy,
  ...row
}: Omit<
  ActivityViewProps,
  | "total"
  | "open"
  | "onOpenChange"
  | "maximized"
  | "onMaximizedChange"
  | "show"
  | "onShowChange"
  | "scopeLabel"
  | "allRuns"
  | "onAllRunsChange"
  | "onClearRuns"
  | "primary"
  | "live"
  | "status"
  | "failed"
> & { empty: ReactNode }) {
  if (happened(rows) === 0 && !rows.some((item) => item.kind === "recording"))
    return (
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto">
        <p className="m-0 px-3.5 py-7 text-center text-xs text-muted-foreground">
          {empty}
        </p>
      </div>
    );
  return (
    <div
      ref={scroller}
      className="min-h-0 flex-1 overflow-auto px-3.5 pt-2.5 pb-3"
    >
      <ol
        ref={timeline}
        aria-label="Activity"
        className="m-0 flex flex-col gap-2.5 p-0"
      >
        {rows.map((item, index) => {
          // The line down from a step's icon reaches the next row of the
          // recording, and stops where the list or the page ends.
          const next = rows[index + 1];
          const line =
            next !== undefined &&
            next.kind !== "visit" &&
            next.kind !== "recording";
          switch (item.kind) {
            case "recording":
              return (
                <li key={item.key} className="list-none">
                  <RecordingMark
                    at={item.at}
                    live={item.live}
                    number={item.recording}
                    clear={item.live ? controls.clear : null}
                    onCommand={onCommand}
                  />
                  {item.live && setup && (
                    <div className="mt-2.5">
                      <Banner note={setup} />
                    </div>
                  )}
                </li>
              );
            case "visit":
              return (
                <li key={item.key} className="flex list-none flex-col gap-2.5">
                  <h3 className="sticky top-0 z-1 m-0 flex items-center gap-3 bg-background py-0.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase after:h-px after:flex-1 after:bg-border">
                    Page {item.number}
                  </h3>
                  {item.visit.inputsNotRecorded && (
                    <Banner note={INPUTS_NOT_RECORDED} />
                  )}
                  <EntryFrame Icon={GlobeIcon} line={line} arriving={arriving}>
                    <p className="m-0 text-xs break-all text-muted-foreground">
                      {item.visit.cause === "openPage"
                        ? "Opened"
                        : "Navigated to"}{" "}
                      {item.visit.url}
                    </p>
                  </EntryFrame>
                </li>
              );
            case "entry": {
              const { entry } = item;
              if (entry.kind === "gap")
                return (
                  <li key={item.key} className="list-none">
                    <GapRow
                      arriving={arriving}
                      id={entry.id}
                      line={line}
                      review={reviewOf(entry, item.live ? commands : [])}
                      onCommand={onAsk}
                    />
                  </li>
                );
              const changes = entry.discarded
                ? undefined
                : entry.pageObjectChanges;
              return (
                <li key={item.key} className="list-none">
                  <EntryCard
                    arriving={arriving}
                    entry={entry}
                    line={line}
                    card={entryCardOf(entry, item.live ? commands : [])}
                    onCommand={onAsk}
                    foldChanges={Boolean(changes)}
                    before={
                      <>
                        {item.by && (
                          <p className="m-0 mt-1 text-xs text-muted-foreground">
                            Made by the Run{" "}
                            <code className="font-mono">
                              {item.by.toolName}
                            </code>
                            .
                          </p>
                        )}
                        <PageObjectChanges
                          changes={changes}
                          onPickClass={onPickClass}
                        />
                      </>
                    }
                  />
                </li>
              );
            }
            case "runs": {
              const { runs, steps } = item;
              // A fold's oldest read, which stays as later reads join it.
              const id = runs.at(-1)!.id;
              const entering = runs[0]!.startedAt > shownAt;
              return runs.length === 1 ? (
                <RunRow
                  key={item.key}
                  run={runs[0]!}
                  entering={entering}
                  after={
                    <RecordedSteps
                      steps={steps}
                      commands={commands}
                      onReviewRun={onReviewRun}
                    />
                  }
                  {...row}
                />
              ) : (
                <ReadFold
                  key={item.key}
                  reads={runs}
                  open={openFolds.has(id)}
                  onToggle={() => toggleFold(id)}
                  entering={entering}
                  {...row}
                />
              );
            }
            case "ended":
              return (
                <li key={item.key} className="list-none">
                  <Ended
                    outcome={item.outcome}
                    copied={copied === "package"}
                    onCopy={(text) => onCopy("package", text)}
                  />
                </li>
              );
          }
        })}
      </ol>
    </div>
  );
}

/** Where a recording starts in the list: the rows below it, down to where
 * it ends, are its stretch. While it runs it offers the Recorder's Clear,
 * which throws away the steps and keeps the Runs. */
function RecordingMark({
  number,
  at,
  live,
  clear,
  onCommand,
}: {
  number: number;
  at: number;
  live: boolean;
  clear: Controls["clear"];
  onCommand: (command: RecorderCommand) => void;
}) {
  return (
    <div className="flex items-center gap-2 text-xs font-semibold text-foreground after:h-px after:flex-1 after:bg-border">
      <span
        aria-hidden
        className={cn(
          "size-2 flex-none rounded-full",
          live ? "bg-destructive" : "bg-muted-foreground"
        )}
      />
      Recording {number}
      {at < Number.MAX_SAFE_INTEGER && (
        <span className="font-normal text-muted-foreground tabular-nums">
          {clockTime(at)}
        </span>
      )}
      {clear && (
        <Button
          variant="ghost"
          size="xs"
          disabled={!clear.enabled}
          title="Throw away the steps recorded so far"
          onClick={() => onCommand(clear.command)}
        >
          Clear steps
        </Button>
      )}
    </div>
  );
}

/** How the project's Page Objects changed with a step, in the notation of a
 * Page Object Tool's `changes`: what came is green, what went is struck
 * through. A Page Object's class selects its objects in the tree above. */
function PageObjectChanges({
  changes,
  onPickClass,
}: {
  changes: string | null | undefined;
  onPickClass?: ((className: string) => void) | undefined;
}) {
  const heading = useId();
  if (changes === undefined || changes === "") return null;
  return (
    <section aria-labelledby={heading} className="mt-2 border-t pt-2">
      <h4
        id={heading}
        className="m-0 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
      >
        <BoxIcon className="size-3" aria-hidden />
        Page Objects
      </h4>
      {changes === null ? (
        <p className="m-0 mt-1 text-xs text-muted-foreground">
          How they changed with this step could not be read.
        </p>
      ) : (
        <div className="mt-1.5 overflow-hidden rounded-md font-mono text-xs leading-relaxed">
          {changeLines(changes).map((line, index) => (
            <div
              key={index}
              data-mark={line.mark ?? undefined}
              className="flex px-1.5 wrap-anywhere data-[mark=added]:bg-success/12 data-[mark=removed]:bg-destructive/10"
            >
              <span
                aria-hidden
                className={cn(
                  "w-3.5 flex-none text-muted-foreground",
                  line.mark === "added" && "text-success",
                  line.mark === "removed" && "text-destructive",
                  line.mark === "changed" && "text-warning"
                )}
              >
                {line.mark === "added"
                  ? "+"
                  : line.mark === "removed"
                    ? "−"
                    : line.mark === "changed"
                      ? "~"
                      : ""}
              </span>
              {/* The notation's own indent, a space a level, in the list's
                  monospace font. */}
              <span aria-hidden className="flex-none whitespace-pre">
                {" ".repeat(line.indent)}
              </span>
              <span
                dir="auto"
                className={cn(
                  line.mark === "removed" &&
                    "line-through decoration-destructive/60"
                )}
              >
                <ChangeText text={line.text} onPickClass={onPickClass} />
                {line.mark && <span className="sr-only"> ({line.mark})</span>}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** A line's text, with the class of the Page Object it names as a link to
 * that class in the tree. */
function ChangeText({
  text,
  onPickClass,
}: {
  text: string;
  onPickClass?: ((className: string) => void) | undefined;
}) {
  const named = /^([A-Z][\w$]*)(\s+\w+)?$/.exec(text);
  if (!named || !onPickClass) return <>{text}</>;
  return (
    <>
      <button
        type="button"
        title={`Show ${named[1]} above`}
        className={cn(
          "cursor-pointer rounded-xs font-mono underline decoration-dotted underline-offset-3 hover:text-primary",
          focusRing
        )}
        onClick={() => onPickClass(named[1]!)}
      >
        {named[1]}
      </button>
      {named[2]}
    </>
  );
}

/** Under a Run's card: the steps the recording took of the Run's own
 * Interactions, with one Discard for them all. */
function RecordedSteps({
  steps,
  commands,
  onReviewRun,
}: {
  steps: readonly RecordedStep[];
  commands: readonly RecorderCommandType[];
  onReviewRun: (steps: readonly RecordedStep[], discard: boolean) => void;
}) {
  if (steps.length === 0) return null;
  const left = steps.every((step) => step.discarded);
  const count = `${steps.length} ${steps.length === 1 ? "step" : "steps"}`;
  const can = commands.includes(left ? "restore" : "discard");
  return (
    <p className="m-0 -mt-1 flex flex-wrap items-center gap-2 pl-0.5 text-xs text-muted-foreground">
      <span
        aria-hidden
        className={cn(
          "size-2 flex-none rounded-full",
          left ? "border border-muted-foreground" : "bg-destructive"
        )}
      />
      {left ? (
        <span>
          <s>Recorded as {count}</s> Left out of the recording.
        </span>
      ) : (
        <span>Recorded as {count}</span>
      )}
      {can && (
        <button
          type="button"
          className={cn(
            "ml-auto cursor-pointer rounded px-1 hover:text-foreground",
            focusRing
          )}
          onClick={() => onReviewRun(steps, !left)}
        >
          {left ? "Restore" : "Discard"}
        </button>
      )}
    </p>
  );
}

/** Where a recording ends: what it saved and where, or why it saved
 * nothing. Runs made after it follow it in the list. */
function Ended({
  outcome,
  copied,
  onCopy,
}: {
  outcome: RecordingOutcome;
  copied: boolean;
  onCopy: (text: string) => void;
}) {
  if (outcome.kind === "saved") {
    const { file, short } = savedFile(outcome.folder);
    const less = [
      outcome.recordedWithLess > 0
        ? `${outcome.recordedWithLess} recorded with less`
        : "",
      outcome.gaps > 0 ? `${outcome.gaps} may be missing something` : "",
    ].filter(Boolean);
    return (
      <div
        role="status"
        className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-success/45 bg-success/10 px-3 py-2 text-xs"
      >
        <CheckIcon className="size-3.5 flex-none text-success" aria-hidden />
        <b>Saved</b>
        <span title={file} className="min-w-0 font-mono wrap-anywhere">
          {short}
        </span>
        <Button
          variant="ghost"
          size="xs"
          className="ml-auto"
          onClick={() => onCopy(file)}
        >
          <CopyIcon />
          {copied ? "Copied" : "Copy path"}
        </Button>
        <span className="basis-full text-muted-foreground">
          {outcome.steps} {outcome.steps === 1 ? "step" : "steps"}
          {less.length > 0 ? `: ${less.join(", ")}` : ""}. Your agent can read
          it now.
          {outcome.storageNotSaved === undefined
            ? ""
            : ` The storage state was not saved: ${outcome.storageNotSaved}`}
        </span>
      </div>
    );
  }
  return (
    <div
      role="status"
      className={cn(
        "rounded-lg border px-3 py-2 text-xs",
        outcome.kind === "failed" &&
          "border-destructive/50 bg-destructive/10 text-destructive"
      )}
    >
      {outcome.kind === "failed"
        ? `The recording failed: ${outcome.reason}`
        : "The recording ended with nothing recorded, so no package was saved."}
    </div>
  );
}

function clockTime(at: number) {
  return new Date(at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}
