import type {
  RecorderState,
  RecordingOutcome,
} from "@ayme-dev/recorder/contract";

const THEN = { pause: "pausing", clear: "clearing", save: "saving" } as const;

/** What the recorder is doing, in words, when the controls do not show it
 * already: "Connecting…" before the window has heard its state, the wrap-up
 * and the save. None while it records, is paused or has not started: the main
 * control says that. None once it has ended: `endingOf` says how. */
export function statusText(state: RecorderState | null): string | null {
  if (!state) return "Connecting…";
  switch (state.phase) {
    case "notRecording":
    case "recording":
    case "paused":
    case "ended":
      return null;
    case "wrappingUp":
      return `Wrapping up, then ${THEN[state.then]}`;
    case "saving":
      return "Saving the recording";
  }
}

/** How the recorder ended, in words. */
export type Ending = {
  readonly kind: RecordingOutcome["kind"];
  readonly title: string;
  /** What that means for the recording, when the title leaves it open. */
  readonly note?: string;
  /** A path or a system's own message, to copy or look up. */
  readonly detail?: string;
};

/** Says how the recorder ended; null until it has. */
export function endingOf(state: RecorderState | null): Ending | null {
  if (state?.phase !== "ended") return null;
  const { outcome } = state;
  switch (outcome.kind) {
    case "saved":
      return {
        kind: "saved",
        title: "Recording saved",
        detail: `${outcome.folder}/package.yaml`,
      };
    case "empty":
      return {
        kind: "empty",
        title: "Recording ended",
        note: "Nothing was recorded, so nothing was saved.",
      };
    case "failed":
      return {
        kind: "failed",
        title: "Recording failed",
        note: "The recording was not saved.",
        detail: outcome.reason,
      };
  }
}
