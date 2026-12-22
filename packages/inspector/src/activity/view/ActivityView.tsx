// SPIKE (one window), do not merge: "One timeline", second concept. The
// region below the page lists what happened to it: a line per Run of every
// Caller, and each recording as a chapter that holds its steps.
import { type ReactNode, type RefObject } from "react";
import { DropdownMenu } from "radix-ui";
import { PRIMARY_ICONS } from "@ayme-dev/recorder-window/parts";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronRightIcon,
  CircleIcon,
  EyeIcon,
  HistoryIcon,
  Maximize2Icon,
  Minimize2Icon,
  SlidersHorizontalIcon,
} from "lucide-react";

import {
  Button,
  buttonVariants,
} from "@ayme-dev/design-system/components/button";
import { Tip } from "@ayme-dev/design-system/components/tip";
import { usePortalContainer } from "@ayme-dev/design-system/lib/portal-container";
import { cn } from "@ayme-dev/design-system/lib/utils";

import { focusRing } from "../../shared/view";
import { RUNS_KEPT, type ActivitySettings, type ActivityShow } from "../domain";
import { ActivityList, type ActivityListProps } from "./ActivityList";

export type ActivityViewProps = ActivityListProps & {
  /** What happened at all, whatever the filters show. */
  total: { runs: number; failed: number; steps: number; recordings: number };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Whether Activity fills the window, with the page's lenses put away. */
  maximized: boolean;
  onMaximizedChange: (maximized: boolean) => void;
  show: ActivityShow;
  onShowChange: (show: ActivityShow) => void;
  onFailedOnlyChange: (failedOnly: boolean) => void;
  scopeLabel: string;
  allRuns: boolean;
  onAllRunsChange: (all: boolean) => void;
  /** Empties the list of Runs: the recordings' steps stay. */
  onClearRuns: () => void;
  onSettingsChange: (settings: ActivitySettings) => void;
  primary: {
    label: string;
    type: "record" | "stop" | "continue";
    enabled: boolean;
    press: () => void;
  };
  /** A Recorder runs: its controls show. */
  live: boolean;
  status: string | null;
  /** Why the Recorder could not do what was asked, in whole sentences. */
  problem: string | null;
  /** The project has Page Objects: the page's lenses have something to
   * show beside Activity. */
  hasPageObjects: boolean;
  /** The scroller, which follows the newest row. */
  scroller: RefObject<HTMLDivElement | null>;
  /** How many rows came while the person read further back. */
  fresh: number;
  onShowNewest: () => void;
  /** When something last happened, as the list's last line. */
  pulse: ReactNode;
  /** The run log is full: Runs older than the list's oldest are gone. */
  runsDropped: boolean;
};

export function ActivityView({
  total,
  open,
  onOpenChange,
  maximized,
  onMaximizedChange,
  show,
  onShowChange,
  onFailedOnlyChange,
  scopeLabel,
  allRuns,
  onAllRunsChange,
  onClearRuns,
  onSettingsChange,
  primary,
  live,
  status,
  problem,
  hasPageObjects,
  scroller,
  fresh,
  onShowNewest,
  pulse,
  runsDropped,
  ...list
}: ActivityViewProps) {
  const { controls, settings, failedOnly, blocks } = list;
  const PrimaryIcon = PRIMARY_ICONS[primary.type];
  const expand = maximized ? "Show the page" : "Give Activity the whole window";
  const happened = total.runs + total.steps + total.recordings > 0;
  const newestFirst = settings.order === "newest";
  const record = primary.type === "record";
  return (
    <>
      <div
        role="toolbar"
        aria-label="Activity"
        className={cn(
          "flex min-h-region-header flex-none flex-wrap items-center gap-x-1.5 gap-y-1 py-1 pr-2.5 pl-3.5 text-xs text-muted-foreground",
          open && "border-b"
        )}
      >
        <button
          type="button"
          aria-expanded={open}
          className={cn(
            "inline-flex cursor-pointer items-center gap-1.5 rounded-sm font-semibold tracking-wider uppercase",
            focusRing
          )}
          onClick={() => onOpenChange(!open)}
        >
          <ChevronRightIcon
            className={cn("size-3", open && "rotate-90")}
            aria-hidden
          />
          <HistoryIcon className="size-3.5" aria-hidden />
          Activity
        </button>
        {total.failed > 0 && (
          <Tip
            label={
              failedOnly ? "Show everything again" : "Show only what failed"
            }
          >
            <button
              type="button"
              aria-pressed={failedOnly}
              className={cn(
                "inline-flex h-5.5 flex-none cursor-pointer items-center rounded-full border border-destructive/40 px-2 font-semibold text-destructive hover:bg-destructive/10 aria-pressed:bg-destructive aria-pressed:text-white",
                focusRing
              )}
              onClick={() => {
                if (!open) onOpenChange(true);
                onFailedOnlyChange(!failedOnly);
              }}
            >
              {total.failed} failed
            </button>
          </Tip>
        )}
        {(happened || live) && (
          <Tip
            label={
              record
                ? "Record what you do in the app, for your agent to read · R"
                : primary.type === "stop"
                  ? "Pause: what you do in the app is not recorded until you continue · R"
                  : "Go on recording · R"
            }
          >
            <Button
              variant="outline"
              size="xs"
              aria-keyshortcuts="R"
              disabled={!primary.enabled}
              onClick={primary.press}
            >
              {record ? (
                <CircleIcon className="size-2.5 fill-destructive text-destructive" />
              ) : (
                <PrimaryIcon className="fill-current" />
              )}
              {primary.label === "Continue recording"
                ? "Continue"
                : primary.label}
            </Button>
          </Tip>
        )}
        {controls.assert && (
          <Tip label="Check that something is visible: turn this on, then click it in the app · A">
            <Button
              variant="quiet"
              size="icon-xs"
              aria-label={controls.assert.label}
              aria-keyshortcuts="A"
              aria-pressed={controls.assert.pressed}
              disabled={!controls.assert.enabled}
              onClick={() => list.onCommand(controls.assert!.command)}
            >
              <EyeIcon />
            </Button>
          </Tip>
        )}
        {status && (
          <p role="status" className="m-0 min-w-0 flex-1 truncate">
            {status}
          </p>
        )}
        <span className="flex-1" />
        {open && (
          <OptionsMenu
            show={show}
            onShowChange={onShowChange}
            scopeLabel={scopeLabel}
            allRuns={allRuns}
            onAllRunsChange={onAllRunsChange}
            canClear={total.runs > 0}
            onClearRuns={onClearRuns}
            settings={settings}
            onSettingsChange={onSettingsChange}
            filtered={
              show !== "all" || (!allRuns && scopeLabel !== "This page")
            }
          />
        )}
        <Tip label={`${expand} · E`}>
          <Button
            variant="quiet"
            size="icon-xs"
            aria-label={expand}
            aria-keyshortcuts="E"
            aria-pressed={maximized}
            onClick={() => onMaximizedChange(!maximized)}
          >
            {maximized ? <Minimize2Icon /> : <Maximize2Icon />}
          </Button>
        </Tip>
        {live && controls.finish && (
          <Tip label="End the recording and save it for your agent · Ctrl or ⌘ with Enter">
            <Button
              size="xs"
              disabled={!controls.finish.enabled}
              onClick={() => list.onCommand(controls.finish!.command)}
            >
              {controls.finish.label}
            </Button>
          </Tip>
        )}
      </div>
      {open && problem && (
        <p
          role="alert"
          className="m-0 flex-none border-b border-destructive/40 bg-destructive/10 px-3.5 py-2 text-xs wrap-anywhere text-destructive"
        >
          {problem}
        </p>
      )}
      {open && (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={scroller}
            className="min-h-0 flex-1 overflow-auto px-3.5 pt-2 pb-3"
          >
            <div
              className={cn(
                "flex flex-col gap-2",
                // Lines the width of a wide window are too long to read.
                maximized && "mx-auto max-w-4xl"
              )}
            >
              {blocks.length === 0 ? (
                <Empty
                  happened={happened}
                  filtered={failedOnly || show !== "all" || !allRuns}
                  hasPageObjects={hasPageObjects}
                  primary={primary}
                />
              ) : (
                <>
                  {newestFirst ? pulse : runsDropped && <Dropped />}
                  <ActivityList {...list} />
                  {newestFirst ? runsDropped && <Dropped /> : pulse}
                </>
              )}
            </div>
          </div>
          {fresh > 0 && (
            <div
              className={cn(
                "absolute left-1/2 -translate-x-1/2 rounded-md shadow-md transition-[opacity,translate] duration-(--duration-normal) ease-(--ease-out) starting:opacity-0",
                newestFirst
                  ? "top-2 motion-safe:starting:-translate-y-1"
                  : "bottom-2 motion-safe:starting:translate-y-1"
              )}
            >
              <Button size="xs" onClick={onShowNewest}>
                {newestFirst ? <ArrowUpIcon /> : <ArrowDownIcon />}
                {fresh} new
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

/** At the list's oldest end, once the run log is full: a count that stays
 * the same while Runs arrive reads as a list that lost nothing. */
function Dropped() {
  return (
    <p className="m-0 px-1.5 text-xs text-muted-foreground">
      Older Runs are no longer listed: ayme keeps the newest {RUNS_KEPT}. Every
      recording stays.
    </p>
  );
}

/** What the list says while it has no rows: why, and what to do next. */
function Empty({
  happened,
  filtered,
  hasPageObjects,
  primary,
}: {
  happened: boolean;
  filtered: boolean;
  hasPageObjects: boolean;
  primary: ActivityViewProps["primary"];
}) {
  if (happened && filtered)
    return (
      <p className="m-0 py-7 text-center text-xs text-muted-foreground">
        Nothing to show with these filters. The menu on the right changes them.
      </p>
    );
  return (
    <div className="flex flex-col items-center gap-3 px-3 py-7 text-center text-xs text-muted-foreground">
      <p className="m-0 max-w-sm">
        <b className="mb-1 block text-sm text-foreground">
          Nothing has happened yet.
        </b>
        {hasPageObjects
          ? "What your agent and this window run in the app shows here, one line each. So does what you record."
          : "No Page Objects describe this page yet. Record what you do in the app, and your agent can read it to write them."}
      </p>
      {primary.type === "record" && (
        <Button
          size="sm"
          aria-keyshortcuts="R"
          disabled={!primary.enabled}
          onClick={primary.press}
        >
          <CircleIcon className="size-2.5 fill-current" />
          Record
        </Button>
      )}
    </div>
  );
}

const menuItem =
  "flex min-h-7 cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-xs focus-visible:outline-hidden data-disabled:cursor-default data-disabled:opacity-50 data-highlighted:bg-muted";
const menuLabel =
  "px-2 pt-2 pb-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase";

/** One choice of the menu, with the names of its options. */
function Choice<Value extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: Value;
  onChange: (value: Value) => void;
  options: readonly (readonly [Value, string])[];
}) {
  return (
    <>
      <DropdownMenu.Label className={menuLabel}>{label}</DropdownMenu.Label>
      <DropdownMenu.RadioGroup
        value={value}
        onValueChange={(next) => onChange(next as Value)}
      >
        {options.map(([option, name]) => (
          <DropdownMenu.RadioItem
            key={option}
            value={option}
            className={menuItem}
            // The menu stays open, so the list behind it shows the change.
            onSelect={(event) => event.preventDefault()}
          >
            <span className="flex-1">{name}</span>
            <DropdownMenu.ItemIndicator>
              <CheckIcon className="size-3.5" />
            </DropdownMenu.ItemIndicator>
          </DropdownMenu.RadioItem>
        ))}
      </DropdownMenu.RadioGroup>
    </>
  );
}

/** What the list shows and how, in one menu: the header keeps its room for
 * the controls a person presses while they work. */
function OptionsMenu({
  show,
  onShowChange,
  scopeLabel,
  allRuns,
  onAllRunsChange,
  canClear,
  onClearRuns,
  settings,
  onSettingsChange,
  filtered,
}: Pick<
  ActivityViewProps,
  | "show"
  | "onShowChange"
  | "scopeLabel"
  | "allRuns"
  | "onAllRunsChange"
  | "onClearRuns"
  | "settings"
  | "onSettingsChange"
> & { canClear: boolean; filtered: boolean }) {
  const container = usePortalContainer();
  const set = <Key extends keyof ActivitySettings>(
    key: Key,
    value: ActivitySettings[Key]
  ) => onSettingsChange({ ...settings, [key]: value });
  return (
    <DropdownMenu.Root modal={false}>
      <Tip label="What Activity shows">
        <DropdownMenu.Trigger
          aria-label="What Activity shows"
          className={cn(
            buttonVariants({ variant: "quiet", size: "icon-xs" }),
            "relative aria-expanded:bg-muted aria-expanded:text-foreground"
          )}
        >
          <SlidersHorizontalIcon />
          {filtered && (
            <span
              role="img"
              aria-label="Filtered"
              className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-primary"
            />
          )}
        </DropdownMenu.Trigger>
      </Tip>
      <DropdownMenu.Portal container={container}>
        <DropdownMenu.Content
          aria-label="What Activity shows"
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className="z-50 flex max-h-(--radix-dropdown-menu-content-available-height) min-w-56 origin-(--radix-dropdown-menu-content-transform-origin) flex-col overflow-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-lg transition-[opacity,scale] duration-(--duration-fast) ease-(--ease-out) starting:opacity-0 motion-safe:starting:scale-[0.97]"
        >
          <Choice
            label="Show"
            value={show}
            onChange={onShowChange}
            options={[
              ["all", "Everything"],
              ["steps", "Recorded steps only"],
              ["runs", "Runs only"],
            ]}
          />
          <DropdownMenu.CheckboxItem
            className={menuItem}
            checked={!allRuns}
            onCheckedChange={(only) => onAllRunsChange(!only)}
            onSelect={(event) => event.preventDefault()}
          >
            <span className="flex-1">
              Only what touched {scopeLabel.toLowerCase()}
            </span>
            <DropdownMenu.ItemIndicator>
              <CheckIcon className="size-3.5" />
            </DropdownMenu.ItemIndicator>
          </DropdownMenu.CheckboxItem>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item
            className={menuItem}
            disabled={!canClear}
            onSelect={onClearRuns}
          >
            Clear the Runs
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Label className="px-2 pt-1 text-xs text-muted-foreground">
            Spike: variations to try
          </DropdownMenu.Label>
          <Choice
            label="Order"
            value={settings.order}
            onChange={(value) => set("order", value)}
            options={[
              ["oldest", "Newest at the bottom"],
              ["newest", "Newest at the top"],
            ]}
          />
          <Choice
            label="A recording is"
            value={settings.shape}
            onChange={(value) => set("shape", value)}
            options={[
              ["chapter", "A chapter that folds"],
              ["stretch", "A stretch of the list"],
            ]}
          />
          <Choice
            label="Room"
            value={settings.room}
            onChange={(value) => set("room", value)}
            options={[
              ["auto", "Takes the window while recording"],
              ["manual", "Only when I ask"],
            ]}
          />
          <Choice
            label="A Run reads as"
            value={settings.density}
            onChange={(value) => set("density", value)}
            options={[
              ["auto", "A line, a card while recording"],
              ["lines", "Always a line"],
              ["cards", "Always a card"],
            ]}
          />
          <Choice
            label="Steps a Run made"
            value={settings.runSteps}
            onChange={(value) => set("runSteps", value)}
            options={[
              ["listed", "Listed under the Run"],
              ["count", "Counted under the Run"],
              ["apart", "Cards of their own"],
            ]}
          />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** When something last happened: the list's last line, which tells a
 * person who watches an agent a quiet one from a stuck one. */
export function PulseView({ text, busy }: { text: string; busy: boolean }) {
  return (
    <p
      className={cn(
        "m-0 flex items-center gap-2 px-1.5 text-xs text-muted-foreground tabular-nums",
        busy && "text-primary"
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 flex-none rounded-full bg-border",
          busy && "bg-primary motion-safe:animate-pulse"
        )}
      />
      {text}
    </p>
  );
}
