import type {
  RecorderCommand,
  RecorderState,
} from "@ayme-dev/recorder/contract";
import { AymeMark } from "@ayme-dev/design-system/components/ayme-mark";
import { Button } from "@ayme-dev/design-system/components/button";
import { Separator } from "@ayme-dev/design-system/components/separator";
import { ThemeSwitch } from "@ayme-dev/design-system/components/theme-switch";
import { Tip } from "@ayme-dev/design-system/components/tip";
import { cn } from "@ayme-dev/design-system/lib/utils";
import { CircleCheck, CircleX, Eye, ListX } from "lucide-react";

import { controlsOf, type Controls } from "../domain/controls";
import type { ThemePreference } from "../domain/theme";
import { PRIMARY_ICONS } from "./primaryIcon";

type OnCommand = (command: RecorderCommand) => void;

/**
 * The window's controls, in a bar as high as the Inspector's header. Which
 * are shown and which can be pressed now is read from the state
 * (`controlsOf`): the view only lays them out.
 */
export function ControlsView({
  state,
  onCommand,
  theme,
}: {
  state: RecorderState | null;
  onCommand: OnCommand;
  theme: {
    preference: ThemePreference;
    onChange: (preference: ThemePreference) => void;
  };
}) {
  const controls = controlsOf(state);
  return (
    <header
      role="toolbar"
      aria-label="Recorder controls"
      className="sticky top-0 z-10 flex min-h-12.5 flex-wrap items-center gap-x-1.5 border-b bg-background py-2 pr-2 pl-3.5"
    >
      <AymeMark className="mr-1 h-4.5 w-5.5 flex-none" />
      <PrimaryButton control={controls.primary} onCommand={onCommand} />
      {controls.primary && (
        <Separator
          orientation="vertical"
          className="mx-0.5 data-[orientation=vertical]:h-5"
        />
      )}
      <AssertButton control={controls.assert} onCommand={onCommand} />
      <Status text={controls.status} ended={controls.ended} />
      <span className="ml-auto flex items-center gap-1.5">
        <ClearButton control={controls.clear} onCommand={onCommand} />
        <ThemeSwitch theme={theme.preference} onChange={theme.onChange} />
        <FinishButton control={controls.finish} onCommand={onCommand} />
      </span>
    </header>
  );
}

/**
 * What the controls do not show already. A wrap-up or a save lasts a moment,
 * so it stays on the controls' line, or below it over the recording where
 * the window is narrow: neither moves the recording. How the recorder ended
 * stays, with a path or a reason to read in full, so it takes its own lines,
 * and scrolls past a few so that the recording keeps its room.
 */
function Status({
  text,
  ended,
}: {
  text: Controls["status"];
  ended: Controls["ended"];
}) {
  return (
    <p
      role="status"
      className={cn(
        "text-xs text-muted-foreground",
        ended
          ? "order-last mt-1 mb-0.5 flex max-h-32 basis-full items-start gap-1.5 overflow-y-auto wrap-anywhere"
          : "min-w-0 flex-1 truncate",
        text &&
          !ended &&
          "max-sm:absolute max-sm:inset-x-0 max-sm:top-full max-sm:border-b max-sm:bg-background max-sm:px-3.5 max-sm:py-1.5",
        ended === "failed" && "text-foreground"
      )}
    >
      {ended === "saved" && (
        <CircleCheck
          aria-hidden
          className="mt-px size-3.5 shrink-0 text-success"
        />
      )}
      {ended === "failed" && (
        <CircleX
          aria-hidden
          className="mt-px size-3.5 shrink-0 text-destructive"
        />
      )}
      {text}
    </p>
  );
}

function PrimaryButton({
  control,
  onCommand,
}: {
  control: Controls["primary"];
  onCommand: OnCommand;
}) {
  if (!control) return null;
  const Icon = PRIMARY_ICONS[control.command.type];
  return (
    <Button
      variant="secondary"
      size="sm"
      aria-label={control.label}
      disabled={!control.enabled}
      onClick={() => onCommand(control.command)}
    >
      <Icon className="fill-current" />
      {control.command.type === "continue" ? (
        // The whole label leaves a narrow window no room for the rest.
        <span>
          Continue<span className="max-sm:hidden"> recording</span>
        </span>
      ) : (
        control.label
      )}
    </Button>
  );
}

function AssertButton({
  control,
  onCommand,
}: {
  control: Controls["assert"];
  onCommand: OnCommand;
}) {
  if (!control) return null;
  return (
    <Tip label={control.label}>
      <Button
        variant="quiet"
        size="icon-sm"
        aria-label={control.label}
        aria-pressed={control.pressed}
        disabled={!control.enabled}
        onClick={() => onCommand(control.command)}
      >
        <Eye />
      </Button>
    </Tip>
  );
}

function ClearButton({
  control,
  onCommand,
}: {
  control: Controls["clear"];
  onCommand: OnCommand;
}) {
  if (!control) return null;
  return (
    <Tip label={control.label}>
      <Button
        variant="quiet"
        size="icon-sm"
        aria-label={control.label}
        disabled={!control.enabled}
        onClick={() => onCommand(control.command)}
      >
        <ListX />
      </Button>
    </Tip>
  );
}

function FinishButton({
  control,
  onCommand,
}: {
  control: Controls["finish"];
  onCommand: OnCommand;
}) {
  if (!control) return null;
  return (
    <Button
      size="sm"
      disabled={!control.enabled}
      onClick={() => onCommand(control.command)}
    >
      {control.label}
    </Button>
  );
}
