// SPIKE (one window), do not merge.
import type { RecorderChannel } from "@ayme-dev/recorder-window/parts";

/** The Recorder of the window's Session, as the window holds it. */
export type RecorderLink = {
  /** The channel of the Recorder that runs; null while none does, or none
   * is known yet. */
  readonly channel: RecorderChannel | null;
  /** A Recorder is being started. */
  readonly starting: boolean;
  /** Why the last start failed, for a person. */
  readonly error: string | null;
  /** Starts a Recorder, or takes the one that runs, and gives its channel. */
  readonly start: () => Promise<RecorderChannel | null>;
  /** Lets the Recorder go once it ended: the next start is a new one. */
  readonly release: () => void;
};
