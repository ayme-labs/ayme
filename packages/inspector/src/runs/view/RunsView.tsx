import { useId, type ReactNode, type RefObject } from "react";
import type { BuiltInCaller, Caller } from "@ayme-dev/ayme/inspector";
import {
  AppWindowIcon,
  BotIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  HistoryIcon,
  KeyboardIcon,
  ListChecksIcon,
  LoaderCircleIcon,
  MousePointer2Icon,
  MousePointerIcon,
  MoveIcon,
  SquareCheckIcon,
  TypeIcon,
  UploadIcon,
  UserIcon,
  XIcon,
} from "lucide-react";

import { Button } from "@ayme-dev/design-system/components/button";
import { SegmentedControl } from "@ayme-dev/design-system/components/segmented-control";
import { cn } from "@ayme-dev/design-system/lib/utils";

import type { HighlightTarget, OnHover } from "../../navigation/domain";
import {
  focusRing,
  pressable,
  QualifiedName,
  rowFocusRing,
  rowPress,
} from "../../shared/view";
import { formatDuration } from "../domain/duration";
import { readableResult } from "../domain/readableResult";
import type { ChildRun, Run, RunInteraction } from "../domain/run";
import { runPresentation } from "../domain/runPresentation";
import { timelineRows } from "../domain/timelineRows";

export type RunsViewProps = {
  /** The runs to show, newest first. */
  runs: readonly Run[];
  /**
   * Every run, newest first, when `runs` are the scope's: a call the scope
   * leaves out still ends a fold of reads.
   */
  unscopedRuns?: readonly Run[];
  /** What the selection scope is called, e.g. "This object". */
  scopeLabel: string;
  /** Whether every run shows, rather than the selection's. */
  allRuns: boolean;
  onAllRunsChange: (allRuns: boolean) => void;
  /** Whether the timeline shows, or only the header. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onClear: () => void;
  /** Highlights an Interaction's member on the page while it's hovered. */
  onHover: OnHover;
  canHighlight: (target: HighlightTarget) => boolean;
  /** The timeline list, which a focused run scrolls into view in. */
  timeline: RefObject<HTMLOListElement | null>;
  /** The runs whose details are closed. */
  closedRuns: ReadonlySet<string>;
  /** The folds of reads that show their reads, by their oldest read's id. */
  openFolds: ReadonlySet<string>;
  /** The runs whose Result shows its value. */
  openResults: ReadonlySet<string>;
  /** The run that flashes, having just been brought into view. */
  flashing: string | undefined;
  toggleRun: (id: string) => void;
  toggleFold: (id: string) => void;
  toggleResult: (id: string) => void;
  copyResult: (id: string, text: string) => void;
  /** The run whose result was just copied, whose Copy says so. */
  copiedResult: string | undefined;
  /** When the timeline last opened: a run that starts after it fades in. */
  shownAt: number;
};

/** Runs: the timeline of the page's Runs, by any Caller, newest first. */
export function RunsView({
  runs,
  scopeLabel,
  allRuns,
  onAllRunsChange,
  open,
  onOpenChange,
  onClear,
  timeline,
  ...row
}: RunsViewProps) {
  return (
    <>
      <div
        className={cn(
          // Narrower than its controls, as Runs' narrowest column, the scope
          // and Clear wrap below the title.
          // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
          "flex min-h-region-header flex-none flex-wrap items-center gap-2 py-1 pr-2.5 pl-3.5 text-xs font-semibold text-muted-foreground",
          open && "border-b"
        )}
      >
        <button
          type="button"
          aria-expanded={open}
          className={cn(
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "inline-flex cursor-pointer items-center gap-1.5 rounded-sm tracking-wider uppercase",
            focusRing
          )}
          onClick={() => onOpenChange(!open)}
        >
          <ChevronRightIcon
            // Stryker disable next-line StringLiteral,ConditionalExpression,LogicalOperator: Tailwind classes are styling, which no test reads.
            className={cn("size-3", open && "rotate-90")}
            aria-hidden
          />
          <HistoryIcon className="size-3.5" aria-hidden />
          Runs · {runs.length}
        </button>
        <span className="flex-1" />
        {open && (
          <>
            <SegmentedControl
              aria-label="Runs scope"
              value={allRuns ? "all" : "selection"}
              onValueChange={(scope) => onAllRunsChange(scope === "all")}
              options={[
                { value: "selection", label: scopeLabel },
                { value: "all", label: "All" },
              ]}
            />
            <Button
              variant="ghost"
              size="xs"
              disabled={!runs.length}
              onClick={onClear}
            >
              Clear
            </Button>
          </>
        )}
      </div>
      {open && (
        <Timeline
          runs={runs}
          empty={
            allRuns || scopeLabel === "This page"
              ? "No runs yet. Runs from this panel and from agents show here."
              : "No runs for this selection yet. Switch to All to see every run."
          }
          timeline={timeline}
          {...row}
        />
      )}
    </>
  );
}

export type RowProps = Pick<
  RunsViewProps,
  | "closedRuns"
  | "openResults"
  | "flashing"
  | "toggleRun"
  | "toggleResult"
  | "copyResult"
  | "copiedResult"
  | "onHover"
  | "canHighlight"
>;

/**
 * The timeline, while it shows. A run that starts while it shows slides in
 * at the top; the runs it shows as it opens don't, since it opens again on
 * every expand.
 */
function Timeline({
  runs,
  unscopedRuns = runs,
  empty,
  timeline,
  shownAt,
  openFolds,
  toggleFold,
  ...row
}: Pick<
  RunsViewProps,
  "runs" | "unscopedRuns" | "timeline" | "shownAt" | "openFolds" | "toggleFold"
> &
  RowProps & {
    /** What it says when there are no runs. */
    empty: string;
  }) {
  return (
    <div className="min-h-0 flex-1 overflow-auto px-3.5 pt-2.5 pb-3">
      {runs.length ? (
        <ol ref={timeline} aria-label="Runs timeline" className="m-0 p-0">
          {timelineRows(unscopedRuns, runs).map((entry) => {
            // A fold's oldest read, which stays as later reads join it.
            const id = entry.at(-1)!.id;
            const entering = entry[0]!.startedAt > shownAt;
            return entry.length === 1 ? (
              <RunRow key={id} run={entry[0]!} entering={entering} {...row} />
            ) : (
              <ReadFold
                key={`reads:${id}`}
                reads={entry}
                open={openFolds.has(id)}
                onToggle={() => toggleFold(id)}
                entering={entering}
                {...row}
              />
            );
          })}
        </ol>
      ) : (
        <p className="m-0 p-3.5 text-center text-xs text-muted-foreground">
          {empty}
        </p>
      )}
    </div>
  );
}

const statusIcon = {
  running: {
    Icon: LoaderCircleIcon,
    label: "Running",
    className: "text-primary [&_svg]:animate-spin",
  },
  succeeded: { Icon: CheckIcon, label: "Succeeded", className: "text-success" },
  failed: { Icon: XIcon, label: "Failed", className: "text-destructive" },
} as const;

/** A row of the timeline, which slides in when `entering`. */
function timelineItem(entering: boolean) {
  return cn(
    // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
    "flex list-none gap-2.5",
    entering &&
      "transition-[opacity,translate] duration-(--duration-normal) ease-(--ease-out) starting:opacity-0 motion-safe:starting:-translate-y-1"
  );
}

const cardToggle = cn(
  // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
  "flex min-h-8 w-full cursor-pointer flex-wrap items-center gap-x-2 gap-y-0.5 px-2.5 py-1.5 text-left hover:bg-muted/60",
  rowFocusRing,
  rowPress
);

/** A row's status icon, and the line down to the next row. */
function RunStatus({ status }: { status: ChildRun["status"] }) {
  const { Icon, label, className } = statusIcon[status];
  return (
    <div className="flex w-6.5 flex-none flex-col items-center">
      <span
        role="img"
        aria-label={label}
        className={cn(
          // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
          "mt-1 grid size-6.5 flex-none place-items-center rounded-full border bg-card",
          className
        )}
      >
        <Icon className="size-3.5" aria-hidden />
      </span>
      {/* The last Run of a list has nothing below it to join. */}
      <span className="my-0.75 w-px flex-1 bg-border [li:last-child>div>&]:hidden" />
    </div>
  );
}

/**
 * Consecutive reads of the Page Object Tree, newest first, as one row that
 * says how many there were and when the newest ran; open, a line per read
 * in the same card, with its time and Result. Its reads share their Caller
 * and tool, so a line repeats neither.
 */
export function ReadFold({
  reads,
  open,
  onToggle,
  entering,
  openResults,
  toggleResult,
  copyResult,
  copiedResult,
}: Pick<
  RowProps,
  "openResults" | "toggleResult" | "copyResult" | "copiedResult"
> & {
  reads: readonly Run[];
  open: boolean;
  onToggle: () => void;
  entering: boolean;
}) {
  const newest = reads[0]!;
  return (
    <li
      aria-label={newest.toolName}
      // By its oldest read: a lone read that newer reads fold hands it focus.
      data-fold-id={reads.at(-1)!.id}
      className={timelineItem(entering)}
    >
      <RunStatus status={newest.status} />
      <div className="mb-2 flex min-w-0 flex-1 flex-col gap-2">
        <div
          data-run-card=""
          className="overflow-hidden rounded-lg border bg-card"
        >
          <button
            type="button"
            aria-expanded={open}
            data-control="card"
            className={cardToggle}
            onClick={onToggle}
          >
            <CallerMark by={newest.by} />
            <QualifiedName
              name={newest.toolName}
              className="font-mono text-xs font-semibold"
            />
            <span className="rounded-md border px-1.5 text-xs whitespace-nowrap text-muted-foreground">
              {reads.length} reads
            </span>
            <span className="flex-1" />
            {newest.earlierDocument && <EarlierPage />}
            <span className="ml-auto flex-none text-xs whitespace-nowrap text-muted-foreground tabular-nums">
              {clockTime(newest.startedAt)}
            </span>
          </button>
          {open && (
            <ol aria-label="Reads" className="m-0 p-0">
              {reads.map((read) => (
                <li
                  key={read.id}
                  data-run-id={read.id}
                  className="list-none border-t pt-2"
                >
                  {read.status !== "running" && read.result !== undefined ? (
                    <RunResult
                      text={read.result}
                      open={openResults.has(read.id)}
                      onToggle={() => toggleResult(read.id)}
                      onCopy={(text) => copyResult(read.id, text)}
                      copied={read.id === copiedResult}
                      aside={<RunTime run={read} />}
                    />
                  ) : (
                    <div className="mx-2.5 mb-2 flex">
                      <RunTime run={read} />
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </li>
  );
}

/**
 * A run: its card, and under it, while it's open, the runs it started, each
 * a run of its own.
 */
export function RunRow({
  run,
  earlierDocument = run.earlierDocument === true,
  nested = false,
  entering = false,
  after,
  inside,
  closedRuns,
  openResults,
  flashing,
  toggleRun,
  toggleResult,
  copyResult,
  copiedResult,
  onHover,
  canHighlight,
}: RowProps & {
  /** A top-level Run names its Caller; a child Run doesn't. */
  run: ChildRun & Partial<Pick<Run, "by" | "earlierDocument">>;
  /** Inherited only for highlighting; the top-level Run owns the page badge. */
  earlierDocument?: boolean;
  /** Whether it's a child run, nested under the run that started it. */
  nested?: boolean;
  /** Whether it slides in as it appears. */
  entering?: boolean;
  /** SPIKE (one window): what the row says under its card, such as the
   * steps a recording took of it. */
  after?: ReactNode;
  /** SPIKE (one window): what its open card says before its Result, such
   * as how the Page Objects changed. */
  inside?: ReactNode;
}) {
  const open = !closedRuns.has(run.id);
  return (
    <li
      aria-label={run.toolName}
      data-run-id={run.id}
      className={timelineItem(entering)}
    >
      <RunStatus status={run.status} />
      <div
        className={cn("flex min-w-0 flex-1 flex-col gap-2", !nested && "mb-2")}
      >
        <RunEntryCard
          run={run}
          open={open}
          inside={inside}
          resultOpen={openResults.has(run.id)}
          flashing={flashing === run.id}
          onToggle={() => toggleRun(run.id)}
          onToggleResult={() => toggleResult(run.id)}
          onCopyResult={(text) => copyResult(run.id, text)}
          resultCopied={run.id === copiedResult}
          onHover={earlierDocument ? () => {} : onHover}
          canHighlight={earlierDocument ? () => false : canHighlight}
        />
        {open && run.children.length > 0 && (
          <ol aria-label="Child runs" className="m-0 flex flex-col gap-2 p-0">
            {run.children.map((child) => (
              <RunRow
                key={child.id}
                run={child}
                earlierDocument={earlierDocument}
                nested
                closedRuns={closedRuns}
                openResults={openResults}
                flashing={flashing}
                toggleRun={toggleRun}
                toggleResult={toggleResult}
                copyResult={copyResult}
                copiedResult={copiedResult}
                onHover={onHover}
                canHighlight={canHighlight}
              />
            ))}
          </ol>
        )}
        {after}
      </div>
    </li>
  );
}

/** What a run ran, with what, and how it went, with its own Interactions. */
function RunEntryCard({
  run,
  open,
  inside,
  resultOpen,
  flashing,
  onToggle,
  onToggleResult,
  onCopyResult,
  resultCopied,
  onHover,
  canHighlight,
}: {
  run: ChildRun & Partial<Pick<Run, "by" | "earlierDocument">>;
  open: boolean;
  inside?: ReactNode;
  /** Whether its Result shows its value, rather than only its label. */
  resultOpen: boolean;
  flashing: boolean;
  onToggle: () => void;
  onToggleResult: () => void;
  onCopyResult: (text: string) => void;
  /** Whether its result was just copied. */
  resultCopied: boolean;
  onHover: OnHover;
  canHighlight: RunsViewProps["canHighlight"];
}) {
  const { arguments: args } = runPresentation(run);
  return (
    <div
      data-run-card=""
      data-flashing={flashing}
      className={cn(
        // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
        "overflow-hidden rounded-lg border bg-card transition-shadow duration-(--duration-normal) ease-(--ease-out)",
        flashing && "ring-2 ring-ring"
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        data-control="card"
        className={cardToggle}
        onClick={onToggle}
      >
        {run.by !== undefined && <CallerMark by={run.by} />}
        <QualifiedName
          name={run.toolName}
          className="font-mono text-xs font-semibold"
        />
        {run.item && (
          <span
            className="max-w-[45%] min-w-0 truncate rounded-md border px-1.5 font-mono text-xs text-muted-foreground"
            title={run.item.pathBelowPage}
          >
            {run.item.pathBelowPage}
          </span>
        )}
        <span className="flex-1" />
        {run.earlierDocument && <EarlierPage />}
        <RunTime run={run} />
      </button>
      {open && (
        <>
          {Object.keys(args).length > 0 && (
            <figure
              aria-label="Arguments"
              // SPIKE (one window): capped, since one long argument took the
              // whole region from the Run's own name.
              // Focusable, so a keyboard can scroll it.
              tabIndex={0}
              className="mx-2.5 mt-0 mb-1.5 max-h-16 overflow-auto rounded-md bg-muted px-2 py-1.25 font-mono text-xs wrap-anywhere focus-visible:outline-2 focus-visible:outline-ring"
            >
              {JSON.stringify(args)}
            </figure>
          )}
          {run.error && (
            <p
              role="note"
              aria-label="Error"
              className="mx-2.5 mt-0 mb-2 font-mono text-xs whitespace-pre-wrap text-destructive wrap-anywhere"
            >
              {run.error}
            </p>
          )}
          {run.cause && (
            <p
              role="note"
              aria-label="Cause"
              className="mx-2.5 mt-0 mb-2 font-mono text-xs whitespace-pre-wrap text-muted-foreground wrap-anywhere"
            >
              Its action failed with: {run.cause}
            </p>
          )}
          {run.interactions.length > 0 && (
            <ol
              aria-label="Interactions"
              className="m-0 flex flex-col gap-0.5 px-2.5 pb-2"
            >
              {run.interactions.map((interaction, index) => (
                <InteractionRow
                  key={index}
                  interaction={interaction}
                  onHover={onHover}
                  canHighlight={canHighlight}
                />
              ))}
            </ol>
          )}
          {inside}
          {run.status !== "running" && run.result !== undefined && (
            <RunResult
              text={run.result}
              open={resultOpen}
              onToggle={onToggleResult}
              onCopy={onCopyResult}
              copied={resultCopied}
            />
          )}
        </>
      )}
    </div>
  );
}

function RunTime({ run }: { run: ChildRun }) {
  return (
    <span className="ml-auto flex-none text-xs whitespace-nowrap text-muted-foreground tabular-nums">
      {run.status === "running"
        ? "Running…"
        : `${run.durationMs === undefined ? "" : `${formatDuration(run.durationMs)} · `}${clockTime(run.startedAt)}`}
    </span>
  );
}

export function clockTime(at: number) {
  return new Date(at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function EarlierPage() {
  return (
    <span
      title="Run before the page last loaded"
      className="rounded-md border px-1.5 text-xs whitespace-nowrap text-muted-foreground"
    >
      Earlier page
    </span>
  );
}

// ayme's own Callers, keyed on the names `callers` exports.
const callerIcons = {
  inspector: { Icon: UserIcon, label: "Run by you from the Inspector" },
  app: { Icon: AppWindowIcon, label: "Run by the app" },
  webmcp: { Icon: BotIcon, label: "Run by an agent through WebMCP" },
} satisfies Record<BuiltInCaller, { Icon: typeof UserIcon; label: string }>;

/** Who started a run: an icon for ayme's own Callers, the name for another. */
export function CallerMark({ by }: { by: Caller }) {
  const builtIn = Object.hasOwn(callerIcons, by)
    ? callerIcons[by as BuiltInCaller]
    : undefined;
  if (!builtIn)
    return (
      <span
        title={`Run by ${by}`}
        className="max-w-30 flex-none truncate rounded-sm bg-muted px-1.5 text-xs leading-5 text-muted-foreground"
      >
        {by}
      </span>
    );
  return (
    <span
      role="img"
      aria-label={builtIn.label}
      title={builtIn.label}
      className="grid size-5 flex-none place-items-center rounded-sm bg-muted text-muted-foreground"
    >
      <builtIn.Icon className="size-3" aria-hidden />
    </span>
  );
}

/** What a run returned: its label and Copy, and its JSON when open. */
function RunResult({
  text,
  open,
  onToggle,
  onCopy,
  copied,
  aside,
}: {
  text: string;
  open: boolean;
  onToggle: () => void;
  onCopy: (text: string) => void;
  /** Whether it was just copied, which its Copy says. */
  copied: boolean;
  /** What shows before its Copy, such as a read's time in a fold. */
  aside?: ReactNode;
}) {
  // Describes its controls, so a screen reader tells a fold's lines apart.
  const asideId = useId();
  return (
    <div className="mx-2.5 mb-2 flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          aria-expanded={open}
          aria-describedby={asideId}
          data-control="result"
          className={cn(
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "inline-flex cursor-pointer items-center gap-1 rounded-md px-1 py-px text-xs font-semibold hover:bg-muted",
            focusRing,
            pressable
          )}
          onClick={onToggle}
        >
          <ChevronRightIcon
            // Stryker disable next-line StringLiteral,ConditionalExpression,LogicalOperator: Tailwind classes are styling, which no test reads.
            className={cn("size-3", open && "rotate-90")}
            aria-hidden
          />
          Result
        </button>
        <span className="flex-1" />
        <span id={asideId} className="flex-none">
          {aside}
        </span>
        <span role="status" className="sr-only">
          {copied ? "Copied" : ""}
        </span>
        <Button
          variant="quiet"
          size="xs"
          data-control="copy"
          aria-describedby={asideId}
          onClick={() => onCopy(text)}
        >
          {copied ? (
            <>
              <CheckIcon className="size-3.5" aria-hidden />
              Copied
            </>
          ) : (
            <>
              <CopyIcon className="size-3.5" aria-hidden />
              Copy
            </>
          )}
        </Button>
      </div>
      {open && (
        <figure aria-label="Result" className="m-0">
          <pre
            // Focusable, so a keyboard can scroll a long result.
            tabIndex={0}
            data-control="result-value"
            className="m-0 max-h-55 overflow-auto rounded-md bg-muted px-2.5 py-2 font-mono text-xs leading-normal focus-visible:outline-2 focus-visible:outline-ring"
          >
            {readableResult(text)}
          </pre>
        </figure>
      )}
    </div>
  );
}

// An Interaction's operation is the method it called; the rest show a chevron.
// Stryker disable next-line ObjectLiteral: a lookup table of the icons Interactions show.
const interactionIcons: Record<string, typeof TypeIcon> = {
  click: MousePointer2Icon,
  dblclick: MousePointer2Icon,
  tap: MousePointer2Icon,
  "mouse.click": MousePointer2Icon,
  "mouse.dblclick": MousePointer2Icon,
  hover: MousePointerIcon,
  "mouse.move": MousePointerIcon,
  check: SquareCheckIcon,
  uncheck: SquareCheckIcon,
  setChecked: SquareCheckIcon,
  dragTo: MoveIcon,
  dragAndDrop: MoveIcon,
  fill: TypeIcon,
  clear: TypeIcon,
  type: TypeIcon,
  "keyboard.type": TypeIcon,
  "keyboard.insertText": TypeIcon,
  press: KeyboardIcon,
  pressSequentially: KeyboardIcon,
  "keyboard.press": KeyboardIcon,
  "keyboard.down": KeyboardIcon,
  "keyboard.up": KeyboardIcon,
  selectOption: ListChecksIcon,
  setInputFiles: UploadIcon,
};

function InteractionRow({
  interaction,
  onHover,
  canHighlight,
}: {
  interaction: RunInteraction;
  onHover: OnHover;
  canHighlight: RunsViewProps["canHighlight"];
}) {
  const Icon = interactionIcons[interaction.operation] ?? ChevronRightIcon;
  const value =
    interaction.value === undefined
      ? undefined
      : JSON.stringify(interaction.value);
  return (
    <li className="flex min-h-6 list-none flex-wrap items-center gap-2 text-xs">
      <Icon className="size-3.5 flex-none text-muted-foreground" aria-hidden />
      <span className="flex-none text-muted-foreground">
        {interaction.operation}
      </span>
      <InteractionTarget
        interaction={interaction}
        onHover={onHover}
        canHighlight={canHighlight}
      />
      {value !== undefined && (
        <span
          className="truncate font-mono text-xs text-muted-foreground"
          title={interaction.value}
        >
          {value}
        </span>
      )}
    </li>
  );
}

/** An Interaction's target: the member it acted on, else its locator. */
function InteractionTarget({
  interaction,
  onHover,
  canHighlight,
}: {
  interaction: RunInteraction;
  onHover: OnHover;
  canHighlight: RunsViewProps["canHighlight"];
}) {
  const { member, locator } = interaction;
  if (locator === undefined) return null;
  const label = member ?? locator;
  const highlight = highlightOf(interaction, canHighlight);
  const title = highlight
    ? `${label}: ${locator}. Hover to highlight it on the page.`
    : `Not available to highlight: ${locator}`;
  return (
    <>
      <button
        type="button"
        data-gone={!highlight || undefined}
        aria-label={label}
        title={title}
        className="max-w-full min-w-0 cursor-crosshair truncate rounded-sm border bg-background px-1.5 py-px font-mono text-xs hover:border-ring data-gone:cursor-default data-gone:border-dashed data-gone:text-muted-foreground"
        onMouseEnter={() => highlight && onHover(highlight)}
        onMouseLeave={() => highlight && onHover(undefined)}
        onFocus={() => highlight && onHover(highlight)}
        onBlur={() => highlight && onHover(undefined)}
      >
        {member ? <QualifiedName name={member} title={title} /> : label}
      </button>
    </>
  );
}

/**
 * The member's element, while the page shows it. For a member read from a
 * collection, such as `items[1]`, that is the element the call acted on, by
 * the key recorded as it started, wherever the Run has moved it since.
 */
function highlightOf(
  { member, elementKey }: RunInteraction,
  canHighlight: RunsViewProps["canHighlight"]
): HighlightTarget | undefined {
  const candidate = !member
    ? undefined
    : !/\[\d+\]/.test(member)
      ? { path: member }
      : elementKey === undefined
        ? undefined
        : { elementKey };
  return candidate && canHighlight(candidate) ? candidate : undefined;
}
