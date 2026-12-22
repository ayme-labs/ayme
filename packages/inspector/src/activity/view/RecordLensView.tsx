// SPIKE (one window), do not merge: concept A, "Record lens". The Recorder
// moves into the Inspector's window as it is: its controls and its own
// timeline fill the detail pane of a fourth lens, whose tree is an outline
// of the steps. Runs stay below, as today.
import type {
  CommandResult,
  RecorderCommand,
  RecorderState,
} from "@ayme-dev/recorder/contract";
import {
  PRIMARY_ICONS,
  timelineOf,
  TimelineView,
  type Controls,
} from "@ayme-dev/recorder-window/parts";
import { EyeIcon, ListXIcon, TriangleAlertIcon } from "lucide-react";

import { Button } from "@ayme-dev/design-system/components/button";
import { cn } from "@ayme-dev/design-system/lib/utils";

import { savedFile } from "../domain";
import {
  focusRing,
  pressable,
  pressableIcon,
  rowFocusRing,
  rowPress,
} from "../../shared/view";

type Primary = {
  label: string;
  type: "record" | "stop" | "continue";
  enabled: boolean;
  press: () => void;
};

const iconButton = cn(
  "grid size-7 flex-none cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-primary/10 aria-pressed:text-primary",
  focusRing,
  pressableIcon
);

/** The Record lens's pane: the Recorder's controls, then its timeline. */
export function RecordPaneView({
  state,
  controls,
  primary,
  status,
  failed,
  onCommand,
  onAsk,
}: {
  state: RecorderState | null;
  controls: Controls;
  primary: Primary;
  status: string | null;
  failed: boolean;
  onCommand: (command: RecorderCommand) => void;
  onAsk: (command: RecorderCommand) => Promise<CommandResult | null>;
}) {
  const PrimaryIcon = PRIMARY_ICONS[primary.type];
  const { visits, commands, setup } = timelineOf(state);
  const ended = state?.phase === "ended" ? state.outcome : undefined;
  const said =
    status ??
    (ended?.kind === "saved"
      ? `Saved ${savedFile(ended.folder).short}`
      : ended?.kind === "failed"
        ? `Failed: ${ended.reason}`
        : ended?.kind === "empty"
          ? "Ended: nothing was recorded"
          : null);
  return (
    // The pane's own padding is the detail pane's: the bar reaches its edges.
    <div className="-mx-4 -mt-3.5 -mb-4 flex min-h-full flex-col">
      <div
        role="toolbar"
        aria-label="Recorder controls"
        className="sticky -top-3.5 z-10 flex min-h-10 flex-wrap items-center gap-1 border-b bg-background px-2 py-1"
      >
        <Button
          variant="secondary"
          size="sm"
          disabled={!primary.enabled}
          onClick={primary.press}
        >
          <PrimaryIcon className="fill-current" />
          {primary.label}
        </Button>
        {controls.assert && (
          <button
            type="button"
            className={iconButton}
            aria-label={controls.assert.label}
            title={controls.assert.label}
            aria-pressed={controls.assert.pressed}
            disabled={!controls.assert.enabled}
            onClick={() => onCommand(controls.assert!.command)}
          >
            <EyeIcon className="size-4" aria-hidden />
          </button>
        )}
        <p
          role="status"
          title={
            ended?.kind === "saved"
              ? savedFile(ended.folder).file
              : (said ?? undefined)
          }
          className={cn(
            "m-0 min-w-0 flex-1 truncate px-2 text-xs text-muted-foreground",
            (failed || ended?.kind === "failed") && "text-destructive"
          )}
        >
          {said}
        </p>
        {controls.clear && (
          <button
            type="button"
            className={iconButton}
            aria-label={controls.clear.label}
            title={controls.clear.label}
            disabled={!controls.clear.enabled}
            onClick={() => onCommand(controls.clear!.command)}
          >
            <ListXIcon className="size-4" aria-hidden />
          </button>
        )}
        {controls.finish && (
          <Button
            size="sm"
            disabled={!controls.finish.enabled}
            onClick={() => onCommand(controls.finish!.command)}
          >
            {controls.finish.label}
          </Button>
        )}
      </div>
      <TimelineView
        visits={visits}
        commands={commands}
        setup={setup}
        onCommand={onAsk}
      />
    </div>
  );
}

/** The Record lens's tree: the recording's steps by page, each a way to its
 * card in the pane. */
export function StepOutline({ state }: { state: RecorderState | null }) {
  const visits = state?.visits ?? [];
  const steps = visits.flatMap((visit) => visit.entries);
  if (steps.length === 0)
    return (
      <p className="m-0 p-3.5 text-center text-xs text-muted-foreground">
        <b className="mb-1 block text-sm text-foreground">No steps yet</b>
        Each step you record is listed here.
      </p>
    );
  return (
    <div className="flex flex-col">
      {visits.map((visit, index) => (
        <section key={visit.visitId} aria-label={`Page ${index + 1}`}>
          <h3 className="m-0 px-2 pt-2 pb-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Page {index + 1}
          </h3>
          {visit.entries.map((entry) => {
            const label =
              entry.kind === "interaction"
                ? `${entry.interaction.type} ${entry.targetElement ?? ""}`
                : entry.kind === "gap"
                  ? "May be missing"
                  : "Page changed";
            return (
              <button
                key={entry.id}
                type="button"
                className={cn(
                  "flex h-7.5 w-full cursor-pointer items-center gap-1.5 rounded-md px-2 text-left text-xs hover:bg-muted",
                  rowFocusRing,
                  rowPress,
                  entry.discarded && "text-muted-foreground line-through"
                )}
                onClick={(event) => {
                  const root = event.currentTarget.getRootNode() as ParentNode;
                  root
                    .querySelector(`[data-entry="${CSS.escape(entry.id)}"]`)
                    ?.scrollIntoView({ block: "center" });
                }}
              >
                {entry.kind === "gap" && (
                  <TriangleAlertIcon
                    className="size-3.5 flex-none text-warning"
                    aria-hidden
                  />
                )}
                <span className="min-w-0 flex-1 truncate first-letter:uppercase">
                  {label}
                </span>
                {entry.pageObjectChanges && (
                  <span
                    title="Changed Page Objects"
                    role="img"
                    aria-label="Changed Page Objects"
                    className="size-1.5 flex-none rounded-full bg-primary"
                  />
                )}
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );
}

/** In the header while a recording runs: that it does, and a way to it. */
export function RecordingPill({
  paused,
  steps,
  onClick,
}: {
  paused: boolean;
  steps: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title="Show the recording"
      className={cn(
        "inline-flex h-6.5 flex-none cursor-pointer items-center gap-1.5 rounded-full border bg-card px-2.5 text-xs font-medium whitespace-nowrap hover:border-ring",
        focusRing,
        pressable
      )}
      onClick={onClick}
    >
      <span
        aria-hidden
        className={cn(
          "size-2 rounded-full bg-destructive",
          !paused && "motion-safe:animate-pulse"
        )}
      />
      {paused ? "Paused" : "Recording"} · {steps}{" "}
      {steps === 1 ? "step" : "steps"}
    </button>
  );
}
