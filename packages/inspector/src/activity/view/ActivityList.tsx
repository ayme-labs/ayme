// SPIKE (one window), do not merge: the list of Activity. A Run is one line
// that opens into its card; a recording is a chapter that holds its steps
// and the Runs made while it ran, and folds into one line once it ended.
import { Fragment, useId, type ReactNode, type RefObject } from "react";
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
  reviewOf,
  type Controls,
} from "@ayme-dev/recorder-window/parts";
import {
  BotIcon,
  BoxIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  GlobeIcon,
  LoaderCircleIcon,
  XIcon,
} from "lucide-react";

import { Button } from "@ayme-dev/design-system/components/button";
import { Tip } from "@ayme-dev/design-system/components/tip";
import { cn } from "@ayme-dev/design-system/lib/utils";

import {
  focusRing,
  QualifiedName,
  rowFocusRing,
  rowPress,
} from "../../shared/view";
import { pageObjectsToolName, type Run } from "../../runs/domain";
import {
  CallerMark,
  clockTime,
  ReadFold,
  RunRow,
  type RowProps,
} from "../../runs/view";
import {
  changeCounts,
  changeLines,
  howLong,
  runChanges,
  savedFile,
  type ActivityBlock,
  type ActivityRow,
  type ActivitySettings,
  type Chapter,
  type RecordedStep,
} from "../domain";

type Ask = (command: RecorderCommand) => Promise<CommandResult | null>;

/** What removed the Page Object a failed Run asked for. */
export type Cause = { id: string; by: string; at: number };

export type ActivityListProps = RowProps & {
  /** The blocks to list, in the order the settings ask for. */
  blocks: readonly ActivityBlock[];
  settings: ActivitySettings;
  /** The Recorder's own controls, for the chapter of the recording that
   * runs. */
  controls: Controls;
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
  onPickClass?: ((className: string) => void) | undefined;
  openFolds: ReadonlySet<string>;
  toggleFold: (id: string) => void;
  shownAt: number;
  /** The list, which a focused Run scrolls into view in. */
  timeline: RefObject<HTMLOListElement | null>;
  copied: string | undefined;
  onCopy: (id: string, text: string) => void;
  /** The Runs whose line is open as a card, by their id. */
  expanded: ReadonlySet<string>;
  onExpandedChange: (id: string, open: boolean) => void;
  /** The chapters the person opened or folded, by the recording's number;
   * the others fold once they ended. */
  chapters: ReadonlyMap<number, boolean>;
  onChapterChange: (recording: number, open: boolean) => void;
  /** The time of the newest row the person saw before they scrolled away
   * from the list's newest end; null while they are there. */
  since: number | null;
  causes: ReadonlyMap<string, Cause>;
  /** Only failed Runs show: every chapter that holds one is open. */
  failedOnly: boolean;
  /** Shows a failed Run among everything else, where it happened. */
  onReveal: (runId: string) => void;
};

type Shared = Omit<
  ActivityListProps,
  "blocks" | "timeline" | "chapters" | "onChapterChange"
>;

export function ActivityList({
  blocks,
  timeline,
  chapters,
  onChapterChange,
  ...shared
}: ActivityListProps) {
  const { settings, since } = shared;
  return (
    <ol
      ref={timeline}
      aria-label="Activity"
      className="m-0 flex flex-col gap-1 p-0"
    >
      {blocks.map((block, index) => {
        const before = blocks[index - 1];
        const mark = before !== undefined && isNewBetween(before, block, since);
        if (block.kind === "loose")
          return (
            <Fragment key={block.key}>
              {mark && <NewMark />}
              <Row
                item={block.row}
                lines={settings.density !== "cards"}
                live={false}
                line={false}
                {...shared}
              />
            </Fragment>
          );
        const open =
          settings.shape === "stretch" ||
          (chapters.get(block.recording) ?? (block.live || shared.failedOnly));
        return (
          <Fragment key={block.key}>
            {mark && <NewMark />}
            <ChapterBlock
              chapter={block}
              open={open}
              onOpenChange={(next) => onChapterChange(block.recording, next)}
              {...shared}
            />
          </Fragment>
        );
      })}
    </ol>
  );
}

/** Whether the person's last look falls between two neighbours of the list,
 * whichever end is the newest. */
function isNewBetween(
  a: { readonly at: number },
  b: { readonly at: number },
  since: number | null
) {
  return since !== null && a.at > since !== b.at > since;
}

/** The line between what the person saw and what came while they read
 * further back. */
function NewMark() {
  return (
    <li
      aria-label="New since you scrolled away"
      className="flex list-none items-center gap-2 py-0.5 text-xs font-semibold text-primary before:h-px before:flex-1 before:bg-primary/40 after:h-px after:flex-1 after:bg-primary/40"
    >
      New
    </li>
  );
}

/** A recording: one line that says what it amounts to, and under it, while
 * it is open, everything that happened while it ran. */
function ChapterBlock({
  chapter,
  open,
  onOpenChange,
  ...shared
}: Shared & {
  chapter: Chapter;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { settings, controls, onCommand, setup, since, copied, onCopy } =
    shared;
  const heading = useId();
  const { summary, live, outcome, recording } = chapter;
  const folds = settings.shape === "chapter";
  const saved = outcome?.kind === "saved" ? outcome : undefined;
  const copyId = `package:${recording}`;
  const clear = live ? controls.clear : null;
  const title = (
    <>
      <span
        aria-hidden
        className={cn(
          "size-2 flex-none rounded-full",
          live && !chapter.paused
            ? "bg-destructive motion-safe:animate-pulse"
            : live
              ? "border border-destructive"
              : "bg-muted-foreground"
        )}
      />
      <span id={heading} className="flex-none font-semibold text-foreground">
        Recording {recording}
      </span>
      <span className="min-w-0 truncate text-muted-foreground tabular-nums">
        {spanText(chapter)}
      </span>
    </>
  );
  // Each line of what is in it takes room only while there is some.
  const counts = [
    plural(summary.steps, "step"),
    summary.discarded > 0 ? `${summary.discarded} left out` : "",
    summary.runs > 0 ? plural(summary.runs, "Run") : "",
    summary.pages > 1 ? plural(summary.pages, "page") : "",
  ].filter(Boolean);
  // The rows of a list that puts the newest first end at the recording's
  // start, so what it saved leads them.
  const ended = outcome && (
    <Ended
      outcome={outcome}
      copied={copied === copyId}
      onCopy={(text) => onCopy(copyId, text)}
    />
  );
  return (
    <li className="list-none">
      <section
        aria-labelledby={heading}
        data-live={live || undefined}
        className={cn(
          "rounded-lg border bg-card/40",
          live && "border-destructive/40",
          !folds && "rounded-none border-x-0 border-b-0 bg-transparent"
        )}
      >
        <header
          className={cn(
            "sticky top-0 z-2 flex min-h-8 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg bg-background px-2 py-1 text-xs",
            !folds && "px-0"
          )}
        >
          {folds ? (
            <button
              type="button"
              aria-expanded={open}
              className={cn(
                "-ml-1 flex min-w-0 cursor-pointer items-center gap-2 rounded-md py-0.5 pr-1.5 pl-1 hover:bg-muted/60",
                focusRing
              )}
              onClick={() => onOpenChange(!open)}
            >
              <ChevronRightIcon
                className={cn(
                  "size-3 flex-none text-muted-foreground transition-transform duration-(--duration-fast) ease-(--ease-out)",
                  open && "rotate-90"
                )}
                aria-hidden
              />
              {title}
            </button>
          ) : (
            <span className="flex min-w-0 items-center gap-2">{title}</span>
          )}
          <span className="min-w-0 truncate text-muted-foreground">
            {counts.join(", ")}
          </span>
          {summary.failed > 0 && (
            <span className="flex-none font-semibold text-destructive">
              {summary.failed} failed
            </span>
          )}
          <span className="flex-1" />
          {chapter.paused && (
            <span className="flex-none text-muted-foreground">Paused</span>
          )}
          {clear && (
            <Tip label="Throw away the steps recorded so far. Runs stay.">
              <Button
                variant="quiet"
                size="xs"
                disabled={!clear.enabled}
                onClick={() => onCommand(clear.command)}
              >
                Clear steps
              </Button>
            </Tip>
          )}
          {saved && (
            <>
              <span className="flex flex-none items-center gap-1 text-success">
                <CheckIcon className="size-3.5" aria-hidden />
                Saved
              </span>
              <Tip label="Copies a sentence with the file's whole path, to paste to your agent">
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() =>
                    onCopy(copyId, forAgent(savedFile(saved.folder).file))
                  }
                >
                  {copied === copyId ? <CheckIcon /> : <CopyIcon />}
                  {copied === copyId ? "Copied" : "Copy for your agent"}
                </Button>
              </Tip>
            </>
          )}
          {outcome?.kind === "failed" && (
            <span className="flex-none font-semibold text-destructive">
              Not saved
            </span>
          )}
        </header>
        {open && (
          <div
            className={cn(
              "flex flex-col gap-2 px-2 pt-1 pb-2",
              !folds && "px-0"
            )}
          >
            {settings.order === "newest" && ended}
            {live && setup && <Banner note={setup} />}
            {chapter.rows.some(
              (row) =>
                row.kind === "entry" && row.entry.pageObjectChanges === null
            ) && (
              <p className="m-0 text-xs text-muted-foreground">
                How the Page Objects changed could not be read for some of these
                steps.
              </p>
            )}
            {chapter.rows.length === 0 && live && (
              <p className="m-0 py-3 text-center text-xs text-muted-foreground">
                Recording. What you do in the app shows here as you do it.
              </p>
            )}
            <ol
              aria-label={`Recording ${recording}`}
              className="m-0 flex flex-col gap-1 p-0"
            >
              {chapter.rows.map((item, index) => {
                const before = chapter.rows[index - 1];
                const next = chapter.rows[index + 1];
                return (
                  <Fragment key={item.key}>
                    {before !== undefined &&
                      isNewBetween(before, item, since) && <NewMark />}
                    <Row
                      item={item}
                      lines={
                        settings.density === "lines" ||
                        (settings.density === "auto" && !live)
                      }
                      live={live}
                      // The line down from a step's icon reaches the next
                      // step, and stops where the page ends.
                      line={next !== undefined && next.kind === "entry"}
                      {...shared}
                    />
                  </Fragment>
                );
              })}
            </ol>
            {settings.order === "oldest" && ended}
          </div>
        )}
      </section>
    </li>
  );
}

/** When a recording ran: its start, and its end once it has one. */
function spanText({ at, until }: Chapter) {
  if (at >= Number.MAX_SAFE_INTEGER) return "";
  return until === undefined
    ? `since ${clockTime(at)}`
    : `${clockTime(at)} to ${clockTime(until)}`;
}

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** What a person pastes to their agent: a sentence, since a bare path says
 * nothing of what the file is. */
const forAgent = (file: string) =>
  `I recorded what I did in the app. Read the recording at ${file} before you go on.`;

function Row({
  item,
  lines,
  live,
  line,
  ...shared
}: Shared & {
  item: ActivityRow;
  /** Runs read as lines that open into their card. */
  lines: boolean;
  /** The row is of the recording that runs: its steps can be left out. */
  live: boolean;
  line: boolean;
}) {
  const {
    settings,
    commands,
    arriving,
    onAsk,
    onReviewRun,
    onPickClass,
    openFolds,
    toggleFold,
    shownAt,
    expanded,
    onExpandedChange,
    causes,
    failedOnly,
    onReveal,
    closedRuns,
    openResults,
    flashing,
    toggleRun,
    toggleResult,
    copyResult,
    copiedResult,
    onHover,
    canHighlight,
  } = shared;
  const row: RowProps = {
    closedRuns,
    openResults,
    flashing,
    toggleRun,
    toggleResult,
    copyResult,
    copiedResult,
    onHover,
    canHighlight,
  };
  switch (item.kind) {
    case "visit":
      return (
        <li className="flex list-none flex-col gap-2 pt-1">
          <h3 className="m-0 flex items-center gap-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase after:h-px after:flex-1 after:bg-border">
            Page {item.number}
          </h3>
          {item.visit.inputsNotRecorded && (
            <Banner note={INPUTS_NOT_RECORDED} />
          )}
          <EntryFrame Icon={GlobeIcon} line={line} arriving={arriving}>
            <p className="m-0 text-xs break-all text-muted-foreground">
              {item.visit.cause === "openPage" ? "Opened" : "Navigated to"}{" "}
              {item.visit.url}
            </p>
          </EntryFrame>
        </li>
      );
    case "entry": {
      const { entry } = item;
      if (entry.kind === "gap")
        return (
          <li className="list-none">
            <GapRow
              arriving={arriving}
              id={entry.id}
              line={line}
              review={reviewOf(entry, live ? commands : [])}
              onCommand={onAsk}
            />
          </li>
        );
      // Changes that could not be read are said once, by the chapter.
      const changes = entry.discarded
        ? undefined
        : (entry.pageObjectChanges ?? undefined);
      return (
        <li className="list-none">
          <EntryCard
            arriving={arriving}
            entry={entry}
            line={line}
            card={entryCardOf(entry, live ? commands : [])}
            onCommand={onAsk}
            foldChanges={Boolean(changes)}
            before={
              <>
                {item.by && (
                  <p className="m-0 mt-1 text-xs text-muted-foreground">
                    Made by the Run{" "}
                    <code className="font-mono">{item.by.toolName}</code>.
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
      // In the recording that runs, a card is for a Run the recording took
      // steps of: the others are history there too.
      const asLine =
        lines || (settings.density === "auto" && steps.length === 0);
      const open = !asLine || expanded.has(id);
      if (runs.length > 1)
        return open ? (
          <ReadFold
            reads={runs}
            open={asLine || openFolds.has(id)}
            onToggle={() =>
              asLine ? onExpandedChange(id, false) : toggleFold(id)
            }
            entering={entering}
            {...row}
          />
        ) : (
          <RunLine
            run={runs[0]!}
            foldId={id}
            reads={runs.length}
            steps={[]}
            flashing={false}
            onOpen={() => onExpandedChange(id, true)}
          />
        );
      const run = runs[0]!;
      const cause = causes.get(run.id);
      if (!open)
        return (
          <RunLine
            run={run}
            steps={steps}
            cause={cause}
            flashing={row.flashing === run.id}
            onOpen={() => onExpandedChange(id, true)}
            {...(failedOnly ? { onReveal: () => onReveal(run.id) } : {})}
          />
        );
      return (
        <RunRow
          run={run}
          entering={entering}
          inside={
            <RunChanges changes={runChanges(run)} onPickClass={onPickClass} />
          }
          after={
            <>
              {cause && <CauseNote run={run} cause={cause} />}
              <RecordedSteps
                steps={steps}
                listed={settings.runSteps === "listed"}
                commands={live ? commands : []}
                onReviewRun={onReviewRun}
                onAsk={onAsk}
              />
            </>
          }
          {...row}
          // A line's card folds back into its line.
          {...(asLine
            ? {
                closedRuns: withoutId(row.closedRuns, run.id),
                toggleRun: (toggled: string) =>
                  toggled === run.id
                    ? onExpandedChange(id, false)
                    : row.toggleRun(toggled),
              }
            : {})}
        />
      );
    }
  }
}

function withoutId(ids: ReadonlySet<string>, id: string): ReadonlySet<string> {
  if (!ids.has(id)) return ids;
  const rest = new Set(ids);
  rest.delete(id);
  return rest;
}

const firstLine = (text: string | undefined) =>
  (text ?? "").split("\n").find((line) => line.trim() !== "") ?? "";

const statusGlyph = {
  running: {
    Icon: LoaderCircleIcon,
    label: "Running",
    className: "text-primary [&_svg]:animate-spin",
  },
  succeeded: { Icon: CheckIcon, label: "Succeeded", className: "text-success" },
  failed: { Icon: XIcon, label: "Failed", className: "text-destructive" },
} as const;

/**
 * A Run as one line: who ran what on what, how it went and what it changed.
 * It opens into the Run's card. A failed one says its error's first line,
 * so a person scanning a long list reads why without opening each.
 */
function RunLine({
  run,
  foldId,
  reads,
  steps,
  cause,
  flashing,
  onOpen,
  onReveal,
}: {
  run: Run;
  /** For consecutive reads: their oldest read's id. */
  foldId?: string;
  reads?: number;
  steps: readonly RecordedStep[];
  cause?: Cause | undefined;
  flashing: boolean;
  onOpen: () => void;
  /** Leaves the filter and shows the Run where it happened. */
  onReveal?: () => void;
}) {
  const { Icon, label, className } = statusGlyph[run.status];
  const failed = run.status === "failed";
  const changes = runChanges(run);
  const counts = changes ? changeCounts(changes) : undefined;
  const args = { ...run.arguments };
  if (run.item?.id === args.id) delete args.id;
  const said = run.item
    ? run.item.label || run.item.pathBelowPage
    : Object.keys(args).length > 0
      ? JSON.stringify(args)
      : "";
  const kept = steps.filter((step) => !step.discarded).length;
  return (
    <li
      aria-label={run.toolName}
      {...(foldId === undefined
        ? { "data-run-id": run.id }
        : { "data-fold-id": foldId })}
      className="list-none"
    >
      <button
        type="button"
        aria-expanded={false}
        data-control="card"
        data-failed={failed || undefined}
        className={cn(
          "flex min-h-7 w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-0.5 text-left text-xs hover:bg-muted/60 data-failed:bg-destructive/8 data-failed:hover:bg-destructive/12",
          flashing && "ring-2 ring-ring",
          rowFocusRing,
          rowPress
        )}
        onClick={onOpen}
      >
        <span
          role="img"
          aria-label={label}
          className={cn("grid size-4 flex-none place-items-center", className)}
        >
          <Icon className="size-3.5" aria-hidden />
        </span>
        <LineCaller by={run.by} />
        <QualifiedName
          name={run.toolName}
          className={cn(
            "max-w-1/2 flex-none truncate font-mono font-semibold",
            // A read of the page changes nothing: it stands back among
            // the Runs that did.
            run.toolName === pageObjectsToolName &&
              "font-normal text-muted-foreground"
          )}
        />
        {reads !== undefined && (
          <span className="flex-none rounded-md border px-1.5 whitespace-nowrap text-muted-foreground">
            {reads} reads
          </span>
        )}
        {said && !failed && (
          <span
            dir="auto"
            className="min-w-0 flex-1 truncate text-muted-foreground"
          >
            {said}
          </span>
        )}
        {failed ? (
          <span dir="auto" className="min-w-0 flex-1 truncate text-destructive">
            {said ? `${said}: ` : ""}
            {firstLine(run.error) || "Failed"}
          </span>
        ) : (
          !said && <span className="flex-1" />
        )}
        {counts && <ChangeCounts {...counts} />}
        {steps.length > 0 && (
          <span
            className="flex flex-none items-center gap-1 text-muted-foreground"
            title={
              kept === steps.length
                ? "The recording took these steps of the Run"
                : "Some of its steps were left out of the recording"
            }
          >
            <span
              aria-hidden
              className={cn(
                "size-1.5 rounded-full",
                kept > 0 ? "bg-destructive" : "border border-muted-foreground"
              )}
            />
            {plural(kept, "step")}
          </span>
        )}
        <span className="flex-none whitespace-nowrap text-muted-foreground tabular-nums">
          {run.status === "running" ? "Running…" : clockTime(run.startedAt)}
        </span>
      </button>
      {(cause ?? onReveal) && (
        <div className="flex items-start gap-2 pb-1">
          <span className="min-w-0 flex-1">
            {cause && <CauseNote run={run} cause={cause} indented />}
          </span>
          {onReveal && (
            <button
              type="button"
              className={cn(
                "flex-none cursor-pointer rounded px-1 text-xs text-muted-foreground hover:text-foreground",
                focusRing
              )}
              onClick={onReveal}
            >
              Show what happened before
            </button>
          )}
        </div>
      )}
    </li>
  );
}

/** Who started a Run, in a line: an icon alone, since an agent's name on
 * every line of a long list is read once and then only takes room. The
 * Run's card says the name. */
function LineCaller({ by }: { by: Run["by"] }) {
  if (["inspector", "app", "webmcp"].includes(by))
    return <CallerMark by={by} />;
  return (
    <span
      role="img"
      aria-label={`Run by ${by}`}
      title={`Run by ${by}`}
      className="grid size-5 flex-none place-items-center rounded-sm bg-muted text-muted-foreground"
    >
      <BotIcon className="size-3" aria-hidden />
    </span>
  );
}

/** How many Page Objects came, went and changed with a Run. */
function ChangeCounts({
  added,
  removed,
  changed,
}: {
  added: number;
  removed: number;
  changed: number;
}) {
  if (added + removed + changed === 0) return null;
  const said = [
    added > 0 ? `${added} added` : "",
    removed > 0 ? `${removed} removed` : "",
    changed > 0 ? `${changed} changed` : "",
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <span
      role="img"
      aria-label={`Page Objects: ${said}`}
      title={`Page Objects: ${said}`}
      className="flex flex-none items-center gap-1.5 font-mono tabular-nums"
    >
      {added > 0 && <span className="text-success">+{added}</span>}
      {removed > 0 && <span className="text-destructive">−{removed}</span>}
      {changed > 0 && <span className="text-warning">~{changed}</span>}
    </span>
  );
}

/** Under a failed Run: what took away the Page Object it asked for. */
function CauseNote({
  run,
  cause,
  indented = false,
}: {
  run: Run;
  cause: Cause;
  indented?: boolean;
}) {
  return (
    <p
      role="note"
      className={cn(
        "m-0 text-xs text-muted-foreground",
        indented ? "pl-8" : "-mt-1 pl-0.5"
      )}
    >
      <code className="font-mono">{cause.id}</code> was gone:{" "}
      <code className="font-mono">{cause.by}</code> removed it{" "}
      {run.startedAt - cause.at < 1000
        ? "just before"
        : `${howLong(run.startedAt - cause.at)} earlier`}
      .
    </p>
  );
}

/** In a Run's open card: how the Page Objects changed with it, which its
 * Result holds as text. */
function RunChanges({
  changes,
  onPickClass,
}: {
  changes: string | undefined;
  onPickClass?: ((className: string) => void) | undefined;
}) {
  if (changes === undefined) return null;
  return (
    <div className="mx-2.5 mb-2">
      <PageObjectChanges changes={changes} onPickClass={onPickClass} plain />
    </div>
  );
}

/** How the project's Page Objects changed with a step or a Run, in the
 * notation of a Page Object Tool's `changes`: what came is green, what went
 * is struck through. A Page Object's class selects its objects in the tree
 * above. */
function PageObjectChanges({
  changes,
  onPickClass,
  plain = false,
}: {
  changes: string | null | undefined;
  onPickClass?: ((className: string) => void) | undefined;
  /** Without the rule above it, where it does not follow other rows. */
  plain?: boolean;
}) {
  const heading = useId();
  if (changes === undefined || changes === "") return null;
  return (
    <section
      aria-labelledby={heading}
      className={cn(!plain && "mt-2 border-t pt-2")}
    >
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
        <div className="mt-1.5 max-h-55 overflow-auto rounded-md font-mono text-xs leading-relaxed">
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
                {" ".repeat(Math.min(line.indent, 12))}
              </span>
              <span
                dir="auto"
                className={cn(
                  "min-w-0",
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
 * Interactions, counted with one Discard for them all, or each on its line
 * with its own. */
function RecordedSteps({
  steps,
  listed,
  commands,
  onReviewRun,
  onAsk,
}: {
  steps: readonly RecordedStep[];
  listed: boolean;
  commands: readonly RecorderCommandType[];
  onReviewRun: (steps: readonly RecordedStep[], discard: boolean) => void;
  onAsk: Ask;
}) {
  if (steps.length === 0) return null;
  const left = steps.every((step) => step.discarded);
  const count = plural(steps.length, "step");
  const can = commands.includes(left ? "restore" : "discard");
  const quiet = cn(
    "ml-auto flex-none cursor-pointer rounded px-1 hover:text-foreground",
    focusRing
  );
  return (
    <div className="-mt-1 flex flex-col gap-0.5 pl-0.5 text-xs text-muted-foreground">
      <p className="m-0 flex flex-wrap items-center gap-2">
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
            className={quiet}
            onClick={() => onReviewRun(steps, !left)}
          >
            {left
              ? "Put back"
              : steps.length === 1
                ? "Leave out"
                : "Leave all out"}
          </button>
        )}
      </p>
      {listed && steps.length > 1 && (
        <ol aria-label="Recorded steps" className="m-0 flex flex-col p-0 pl-4">
          {steps.map((step) => {
            const card = entryCardOf(step, commands);
            const review = card.discard ?? card.restore;
            return (
              <li
                key={step.id}
                className="flex min-h-5.5 list-none items-center gap-2"
              >
                <span
                  className={cn(
                    "min-w-0 truncate",
                    card.discarded && "line-through"
                  )}
                >
                  {card.title}
                  {card.target ? ` ${card.target.text}` : ""}
                </span>
                {review && (
                  <button
                    type="button"
                    className={quiet}
                    onClick={() => void onAsk(review)}
                  >
                    {card.discarded ? "Put back" : "Leave out"}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** Where a recording ends: what it saved and where, or why it saved
 * nothing. */
function Ended({
  outcome,
  copied,
  onCopy,
}: {
  outcome: RecordingOutcome;
  copied: boolean;
  onCopy: (text: string) => void;
}): ReactNode {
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
          variant="quiet"
          size="xs"
          className="ml-auto"
          onClick={() => onCopy(file)}
        >
          <CopyIcon />
          {copied ? "Copied" : "Copy path"}
        </Button>
        <span className="basis-full text-muted-foreground">
          {plural(outcome.steps, "step")}
          {less.length > 0 ? `: ${less.join(", ")}` : ""}. Your agent can read
          this file now.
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
        "rounded-lg border px-3 py-2 text-xs wrap-anywhere",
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
