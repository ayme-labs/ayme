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
import { Check, Eye, ListX, Minus, X } from "lucide-react";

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
  const { ending, ...controls } = controlsOf(state);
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
      {/* Nothing can be pressed again once the recorder has ended. */}
      {!ending && (
        <AssertButton control={controls.assert} onCommand={onCommand} />
      )}
      <Status text={controls.status} ending={ending} />
      <span className="ml-auto flex items-center gap-1.5">
        {!ending && (
          <ClearButton control={controls.clear} onCommand={onCommand} />
        )}
        <ThemeSwitch theme={theme.preference} onChange={theme.onChange} />
        {!ending && (
          <FinishButton control={controls.finish} onCommand={onCommand} />
        )}
      </span>
    </header>
  );
}

/**
 * What the controls do not show already. A wrap-up or a save lasts a moment,
 * so it stays on the controls' line, or below it over the recording where
 * the window is narrow: neither moves the recording. How the recorder ended
 * stays, so it takes a strip of its own under the controls, and scrolls past
 * a few lines so that the recording keeps its room. Both are one element, as
 * a screen reader announces only what changes in one it knows already.
 */
function Status({
  text,
  ending,
}: {
  text: Controls["status"];
  ending: Controls["ending"];
}) {
  return (
    <div
      role="status"
      className={cn(
        "text-xs",
        ending
          ? [
              "order-last mt-2 -mr-2 -mb-2 -ml-3.5 flex max-h-36 grow basis-full items-start gap-2 overflow-y-auto border-t px-3.5 py-2.5",
              ENDINGS[ending.kind].strip,
            ]
          : "min-w-0 flex-1 truncate text-muted-foreground",
        text &&
          "max-sm:absolute max-sm:inset-x-0 max-sm:top-full max-sm:border-b max-sm:bg-background max-sm:px-3.5 max-sm:py-1.5"
      )}
    >
      {ending ? <EndingText ending={ending} /> : text}
    </div>
  );
}

/** Tinted and marked as the Inspector's last result of a tool is. */
const ENDINGS = {
  saved: { Icon: Check, icon: "text-success", strip: "bg-success/10" },
  empty: { Icon: Minus, icon: "text-muted-foreground", strip: "" },
  failed: { Icon: X, icon: "text-destructive", strip: "bg-destructive/10" },
} as const;

function EndingText({ ending }: { ending: NonNullable<Controls["ending"]> }) {
  const { Icon, icon } = ENDINGS[ending.kind];
  return (
    <>
      <Icon aria-hidden className={cn("mt-px size-3.5 shrink-0", icon)} />
      <div className="min-w-0 flex-1 wrap-anywhere">
        <p className="font-medium">{ending.title}</p>
        {ending.note && <p>{ending.note}</p>}
        {ending.detail && (
          <p className="mt-1 font-mono text-2xs text-muted-foreground">
            {ending.detail}
          </p>
        )}
      </div>
    </>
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
