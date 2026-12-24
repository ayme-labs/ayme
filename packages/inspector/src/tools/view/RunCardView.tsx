import {
  useId,
  useRef,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  BanIcon,
  CheckIcon,
  ChevronRightIcon,
  LoaderCircleIcon,
  PlayIcon,
  XIcon,
} from "lucide-react";

import type { SchemaViolation } from "@ayme-dev/ayme/inspector";
import { Button } from "@ayme-dev/design-system/components/button";
import { SegmentedControl } from "@ayme-dev/design-system/components/segmented-control";
import { cn } from "@ayme-dev/design-system/lib/utils";

import type { OnHover } from "../../navigation/domain";
import {
  DestructiveMark,
  focusRing,
  pressable,
  QualifiedName,
  rowFocusRing,
  rowPress,
  RunNote,
} from "../../shared/view";
import {
  formatDuration,
  type ChildRun,
  type CollectionItem,
  type Run,
} from "../../runs/domain";
import type { Field, FieldGroup } from "../domain/fields";
import {
  PROGRESS_TEXT,
  type Progress,
  type RunCardLook,
} from "../domain/press";
import type { RunnableTool } from "../domain/runnableTools";

/**
 * The run card: runs one tool, the same way wherever something can be run.
 * Run is always there; its form is the `form` it's given.
 */
export function RunCardView({
  tool,
  head,
  items,
  onHover,
  onShowRun,
  signature,
  fields,
  json,
  open,
  picking,
  target,
  goneItem,
  look,
  lastEnded,
  lastSuccess,
  progress,
  submit,
  toggleOpen,
  pickItem,
  showJson,
  form,
}: {
  /**
   * The tool. One that is not present shows dimmed, without Run or a form;
   * one that is unavailable shows dimmed too, with its `reason` under the
   * name, and keeps Run.
   */
  tool: RunnableTool;
  /** Whether it shows its head: the action's name, signature, description and Run. */
  head: boolean;
  /** For a rooted action without an item: the items to pick from. */
  items: readonly CollectionItem[];
  /** Highlights an item on the page while it's hovered. */
  onHover?: OnHover;
  /** Shows a run in Runs. */
  onShowRun: (runId: string) => void;
  /** Its arguments, e.g. "(text: string)"; none when it takes no arguments. */
  signature?: string;
  fields: readonly (Field | FieldGroup)[];
  /** The JSON editor's state, while it edits the arguments. */
  json: { text?: string; error?: string } | undefined;
  /** Whether the form is open under the head. */
  open: boolean;
  /** Whether the person picks the item it runs on. */
  picking: boolean;
  /** The item it runs on. */
  target: CollectionItem | undefined;
  /** The item it ran on, once that one left the page while others are there. */
  goneItem: CollectionItem | undefined;
  /** What pressing Run does, whether Run is off, and whether the form shows. */
  look: RunCardLook;
  /** Its last run that ended, and its last successful one. */
  lastEnded: Run | undefined;
  lastSuccess: Run | undefined;
  /** How far its last run is, until it ends. */
  progress: Progress | undefined;
  submit: (event: FormEvent) => void;
  toggleOpen: () => void;
  pickItem: (item: CollectionItem) => void;
  showJson: (shown: boolean) => void;
  /** The form: the typed form or the JSON editor. */
  form: ReactNode;
}) {
  const { present, available, reason } = tool;
  const { press, showBody } = look;
  const runButton = press.kind !== "absent" && (
    <Button
      type="submit"
      size="xs"
      disabled={look.runDisabled}
      loading={progress !== undefined}
      title={look.runTitle}
      // It keeps the focus, so a held Enter would press it again after each run.
      onKeyDown={(event) => {
        if (event.repeat && event.key === "Enter") event.preventDefault();
      }}
    >
      {progress ? (
        <LoaderCircleIcon
          data-spinner
          className="size-3.5 animate-spin"
          aria-hidden
        />
      ) : (
        <PlayIcon className="size-3.5" aria-hidden />
      )}
      Run
    </Button>
  );
  const name = (
    <QualifiedName
      name={tool.action}
      className="font-mono text-xs font-semibold"
    />
  );
  const reasonLine = <ReasonLine reason={reason} />;

  return (
    <form
      aria-label={tool.action}
      data-present={present}
      data-available={available}
      className="relative mb-2 flex flex-col gap-2.25 rounded-lg border bg-card px-3 py-2.5 data-[available=false]:opacity-60"
      onSubmit={submit}
    >
      {head && (
        <>
          <div className="flex items-center gap-1.5">
            {look.canToggle ? (
              <button
                type="button"
                aria-expanded={open}
                aria-label={`${open ? "Hide" : "Show"} the arguments for ${tool.action}`}
                className={cn(
                  // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
                  "-mx-1.5 -my-0.75 flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-0.75 text-left hover:bg-muted",
                  rowFocusRing,
                  rowPress
                )}
                onClick={toggleOpen}
              >
                <ChevronRightIcon
                  className={cn(
                    // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
                    "size-3 flex-none text-muted-foreground",
                    open && "rotate-90"
                  )}
                  aria-hidden
                />
                {name}
              </button>
            ) : (
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                {name}
              </span>
            )}
            {tool.destructive && <DestructiveMark />}
            {runButton}
          </div>
          {/* Its own line: types make a signature too long to share one. */}
          {signature && (
            <code className="-mt-1 font-mono text-xs wrap-anywhere text-muted-foreground">
              {signature}
            </code>
          )}
          {reasonLine}
          {tool.description && (
            <p className="m-0 text-xs leading-normal text-muted-foreground wrap-anywhere">
              {tool.description}
            </p>
          )}
        </>
      )}

      {!head && reasonLine}

      {showBody && (
        <>
          {fields.length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold">Arguments</span>
              <span className="flex-1" />
              <ArgumentsEditorSwitch
                json={json !== undefined}
                showJson={showJson}
              />
            </div>
          )}

          {picking && (
            <div className="flex flex-col gap-1">
              <span className="text-xs font-semibold">Instance</span>
              {items.length ? (
                <div
                  role="radiogroup"
                  aria-label="Instance"
                  className="flex flex-wrap gap-1.5"
                >
                  {items.map((candidate) => {
                    const on = candidate.path === target?.path;
                    return (
                      <button
                        key={candidate.path}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        className={cn(
                          // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
                          "inline-flex h-6.5 max-w-full items-center gap-1.25 rounded-full border border-input bg-background px-2.25 text-xs hover:border-ring",
                          focusRing,
                          pressable,
                          on &&
                            "border-primary bg-primary/10 font-semibold text-primary"
                        )}
                        onClick={() => pickItem(candidate)}
                        onMouseEnter={() => onHover?.({ path: candidate.path })}
                        onMouseLeave={() => onHover?.(undefined)}
                      >
                        <span className="flex-none font-mono">
                          {candidate.name}
                        </span>
                        <span
                          className="min-w-0 truncate"
                          title={candidate.label}
                        >
                          {candidate.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="m-0 text-xs text-muted-foreground">
                  No items are on the page.
                </p>
              )}
              <GoneItem item={goneItem} items={items} />
            </div>
          )}

          {form}

          {!head && (
            <div className="flex items-center justify-end">{runButton}</div>
          )}
        </>
      )}

      <Outcome
        run={lastEnded}
        progress={progress}
        lastSuccess={lastSuccess}
        onShowRun={onShowRun}
      />
    </form>
  );
}

/**
 * The arguments as JSON, with line numbers. It marks the line of a syntax
 * error, lists how valid JSON breaks the tool's schema by path, and formats
 * the text on demand.
 */
export function JsonEditor({
  text,
  error,
  errorLine,
  violations,
  onChange,
  onFormat,
}: {
  text: string;
  error: string | undefined;
  /** The line of the syntax error, 1-based. */
  errorLine: number | undefined;
  violations: readonly SchemaViolation[];
  onChange: (text: string) => void;
  onFormat: () => void;
}) {
  const id = useId();
  const gutter = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const lineCount = text.split("\n").length;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline gap-1.5">
        <label
          htmlFor={id}
          className="flex items-baseline gap-1.5 text-xs font-semibold"
        >
          Arguments{" "}
          <span className="font-mono text-xs font-medium text-muted-foreground">
            JSON
          </span>
        </label>
        <span className="flex-1" />
        <button
          type="button"
          disabled={error !== undefined}
          title={error ? "Fix the JSON to format it" : "Pretty-print the JSON"}
          className={cn(
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "cursor-pointer rounded-sm text-xs font-semibold text-muted-foreground hover:text-foreground disabled:cursor-default disabled:opacity-50 disabled:hover:text-muted-foreground",
            focusRing,
            pressable
          )}
          onClick={() => {
            onFormat();
            // Formatted lines start at the left edge; show them from there.
            if (textarea.current) textarea.current.scrollLeft = 0;
          }}
        >
          Format
        </button>
      </div>
      <div className="flex rounded-md border border-input bg-muted focus-within:border-transparent focus-within:outline-2 focus-within:outline-ring">
        <div
          ref={gutter}
          aria-hidden
          className="flex-none overflow-hidden border-r border-input py-2 pr-1.5 pl-2 text-right font-mono text-xs leading-normal text-muted-foreground select-none"
        >
          {Array.from({ length: lineCount }, (_, index) => (
            <div
              key={index}
              data-error={index + 1 === errorLine || undefined}
              className="data-error:font-semibold data-error:text-destructive"
            >
              {index + 1}
            </div>
          ))}
        </div>
        <textarea
          ref={textarea}
          id={id}
          aria-invalid={error !== undefined || violations.length > 0}
          aria-describedby={`${id}-errors`}
          spellCheck={false}
          wrap="off"
          className="min-h-30 w-0 min-w-0 flex-1 resize-y bg-transparent px-2.25 py-2 font-mono text-xs leading-normal outline-none"
          value={text}
          onChange={(event) => onChange(event.target.value)}
          onScroll={(event) => {
            if (gutter.current)
              gutter.current.scrollTop = event.currentTarget.scrollTop;
          }}
        />
      </div>
      <div id={`${id}-errors`}>
        {error && (
          <span role="alert" className="text-xs text-destructive">
            {error}
          </span>
        )}
        {violations.length > 0 && (
          <ul
            role="alert"
            aria-label="Schema errors"
            className="m-0 flex list-none flex-col gap-0.5 p-0 text-xs text-destructive"
          >
            {violations.map(({ path, message }) => (
              <li key={`${path} ${message}`}>
                <span className="font-mono font-semibold">
                  {path === undefined ? "arguments" : path || '""'}
                </span>
                : {message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** The Interactions a run and the runs nested under it performed. */
function interactionCount(run: ChildRun): number {
  return run.children.reduce(
    (count, child) => count + interactionCount(child),
    run.interactions.length
  );
}

/**
 * That the item the card ran on left the page, under those still there. A page
 * load gives every item a new id, so one that reads the same may be listed:
 * the card can't tell whether it is the same item, and must not call it gone.
 */
function GoneItem({
  item,
  items,
}: {
  item: CollectionItem | undefined;
  items: readonly CollectionItem[];
}) {
  return (
    // Always there, since a screen reader can miss what a live region says as
    // it appears. Empty, it takes no gap in the picker.
    <div
      role="status"
      aria-label="Picked instance"
      className={cn(!item && "sr-only")}
    >
      {item && (
        <p className="m-0 text-xs wrap-anywhere text-muted-foreground">
          {goneText(item, items)}
        </p>
      )}
    </div>
  );
}

function goneText(item: CollectionItem, items: readonly CollectionItem[]) {
  const name = item.label || item.name;
  const lookalike = items.some((listed) =>
    item.label ? listed.label === item.label : listed.name === item.name
  );
  return lookalike
    ? `The page changed, and the ${name} listed now may be another one. Pick an instance again.`
    : `${name} is no longer on the page. Pick another instance.`;
}

/**
 * How the runs went: the last ended one's result, set back while the next one
 * waits or runs, which Run shows and only a screen reader hears here. One live
 * region holds both and is always there, since a screen reader can miss what
 * a region says as it appears.
 */
function Outcome({
  run,
  progress,
  ...rest
}: Omit<ComponentProps<typeof RunResult>, "run" | "setBack"> & {
  run: Run | undefined;
  progress: Progress | undefined;
}) {
  return (
    <div
      role="status"
      aria-label="Last result"
      // Empty, it takes no room or gap in the card.
      className={cn(!run && "sr-only")}
    >
      {progress && (
        <span data-progress={progress} className="sr-only">
          {PROGRESS_TEXT[progress]}
        </span>
      )}
      {run && (
        // A new run's result is a new element, so one that reads the same as
        // the last is announced too.
        <RunResult
          key={run.id}
          run={run}
          setBack={progress !== undefined}
          {...rest}
        />
      )}
    </div>
  );
}

/**
 * An ended run's status, its duration, how many Interactions it and the
 * runs nested under it performed, and its error.
 * Its result shows in Runs, which the link opens.
 */
function RunResult({
  run,
  setBack,
  lastSuccess,
  onShowRun,
}: {
  run: Run;
  /** Whether it is the result before the run under way. */
  setBack: boolean;
  lastSuccess: Run | undefined;
  onShowRun: (runId: string) => void;
}) {
  const count = interactionCount(run);
  const interactions = `${count} ${count === 1 ? "interaction" : "interactions"}`;
  // A run interrupted by a reload has no known duration.
  const duration =
    run.durationMs === undefined ? "" : ` · ${formatDuration(run.durationMs)}`;
  const failed = run.status === "failed";
  const Icon = failed ? XIcon : CheckIcon;
  return (
    <div
      data-status={run.status}
      inert={setBack}
      className={cn(
        // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
        "flex flex-col gap-1 rounded-md px-2 py-1.5 text-xs inert:opacity-50",
        failed
          ? // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "bg-destructive/10 text-destructive"
          : // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "bg-success/10 text-success"
      )}
    >
      <div className="flex items-center gap-1.5">
        <Icon className="size-3.5" aria-hidden />
        <span className="tabular-nums">
          {failed
            ? `Failed${duration}`
            : `Succeeded${duration} · ${interactions}`}
        </span>
        <span className="flex-1" />
        {lastSuccess && (
          <button
            type="button"
            className={cn(
              // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
              "cursor-pointer rounded-sm text-xs font-semibold whitespace-nowrap underline underline-offset-2",
              focusRing,
              pressable
            )}
            onClick={() => onShowRun(lastSuccess.id)}
          >
            {lastSuccess === run ? "Show in runs" : "Last success ›"}
          </button>
        )}
      </div>
      {failed && (
        <p className="m-0 font-mono text-xs whitespace-pre-wrap wrap-anywhere">
          {run.error}
        </p>
      )}
      <RunNote note={run.note} className="m-0" />
    </div>
  );
}

/** Why the session would refuse a call, under the name; nothing while the tool has no reason. */
function ReasonLine({ reason }: { reason: string | undefined }) {
  if (!reason) return null;
  return (
    <p
      role="note"
      aria-label="Why it is unavailable"
      className="m-0 flex items-start gap-1.5 text-xs text-muted-foreground"
    >
      <BanIcon className="mt-0.5 size-3.5 flex-none" aria-hidden />
      <span>{reason}</span>
    </p>
  );
}

/** Switches the arguments between the form's fields and their JSON text. */
function ArgumentsEditorSwitch({
  json,
  showJson,
}: {
  json: boolean;
  showJson: (shown: boolean) => void;
}) {
  return (
    <SegmentedControl
      aria-label="Arguments editor"
      value={json ? "JSON" : "Form"}
      onValueChange={(mode) => showJson(mode === "JSON")}
      options={[
        { value: "Form", label: "Form" },
        { value: "JSON", label: "JSON" },
      ]}
    />
  );
}
