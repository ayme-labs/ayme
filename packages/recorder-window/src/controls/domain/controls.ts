import type {
  RecorderCommand,
  RecorderCommandType,
  RecorderState,
  RecordingOutcome,
} from "@ayme-dev/recorder/contract";

import { statusText } from "./status";

/** One control: what pressing it asks, what it is called, and whether it
 * can be pressed now. Which can comes from the engine (`commands`): the
 * window repeats none of its rules. */
export type Control<Type extends RecorderCommandType = RecorderCommandType> = {
  readonly command: { readonly type: Type } & RecorderCommand;
  readonly label: string;
  readonly enabled: boolean;
};

/** The controls of the window and of the toolbar, read from the state. */
export type Controls = {
  /** What the recorder is doing, in words, when the controls do not show it
   * already (`statusText`). */
  readonly status: string | null;
  /** How the recorder ended; null until it has. */
  readonly ended: RecordingOutcome["kind"] | null;
  /** The recorder wraps up or saves: nothing can be pressed meanwhile. */
  readonly busy: boolean;
  /** The one control that records, stops or continues, by the phase; none
   * once the recorder has ended, or before its state is known. */
  readonly primary: Control<"record" | "stop" | "continue"> | null;
  /** Assert visibility: pressed while Playwright picks, when it leaves
   * picking. The rest are none before the state is known. */
  readonly assert:
    | (Control<"assertVisibility" | "leaveAssertVisibility"> & {
        readonly pressed: boolean;
      })
    | null;
  readonly clear: Control<"clear"> | null;
  readonly finish: Control<"finish"> | null;
};

/** Reads the controls from the recorder's state, or from none yet. */
export function controlsOf(state: RecorderState | null): Controls {
  if (!state)
    return {
      status: statusText(null),
      ended: null,
      busy: false,
      primary: null,
      assert: null,
      clear: null,
      finish: null,
    };
  const applies = (type: RecorderCommandType) => state.commands.includes(type);
  const control = <Type extends RecorderCommandType>(
    type: Type,
    label: string
  ): Control<Type> => ({
    command: { type } as Control<Type>["command"],
    label,
    enabled: applies(type),
  });
  // Leaving applies while Playwright picks, entering while it does not.
  const leave = applies("leaveAssertVisibility");
  return {
    status: statusText(state),
    ended: state.phase === "ended" ? state.outcome.kind : null,
    busy: state.phase === "wrappingUp" || state.phase === "saving",
    primary:
      state.phase === "notRecording"
        ? control("record", "Record")
        : state.phase === "paused"
          ? control("continue", "Continue recording")
          : state.phase === "ended"
            ? null
            : control("stop", "Stop"),
    assert: {
      ...control(
        leave ? "leaveAssertVisibility" : "assertVisibility",
        "Assert visibility"
      ),
      enabled: leave || applies("assertVisibility"),
      // The contract sets picking only while recording: it is read from
      // whatever state comes, with no second guard of the phase.
      pressed: (state as { readonly picking?: true }).picking === true,
    },
    clear: control("clear", "Clear"),
    finish: control("finish", "Finish"),
  };
}
