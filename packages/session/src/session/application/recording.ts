import { randomBytes } from "node:crypto";

import {
  failed,
  recordingEnded,
  recordingLost,
  recordingRuns,
  recordingStarted,
  recordingStatus,
  type RecordingOutcome,
  type RunningRecording,
  type SessionAnswer,
} from "../domain";

/** A Recorder that runs on the Session's browser. */
export interface SessionRecorder {
  readonly windowUrl: string;
  readonly socket: string;
  /** Ends it with a save. Calling it again is harmless. */
  readonly end: () => void;
  /** Resolves once it saved and let go of the browser; never rejects. */
  readonly done: Promise<RecordingOutcome>;
}

/** What a Session records with: the Recorder is a guest in its process,
 * which the command hands in, so that this package needs none of it and a
 * Session that records nothing loads none of it. */
export interface Recording {
  /** Loads the Recorder and starts it on the browser at `address`. */
  readonly start: (address: string) => Promise<SessionRecorder>;
  /** Keeps what to say of the recording `id` for after the Session, in
   * place of what it kept of it before. */
  readonly keep: (id: string, how: string) => void;
}

/** The one recording at a time of a Session. */
export function sessionRecording({ start, keep }: Recording) {
  let running:
    | (RunningRecording & {
        readonly recorder: SessionRecorder;
        readonly ended: Promise<string>;
      })
    | undefined;
  let starting: Promise<SessionAnswer> | undefined;
  let ending = false;

  async function begin(address: string): Promise<SessionAnswer> {
    let recorder: SessionRecorder;
    try {
      recorder = await start(address);
    } catch (error) {
      return failed(error instanceof Error ? error.message : String(error));
    }
    const { windowUrl, socket } = recorder;
    const id = randomBytes(4).toString("hex");
    // What is left to say if the process is killed before the end.
    keep(id, recordingLost(id));
    running = {
      id,
      windowUrl,
      socket,
      recorder,
      ended: recorder.done.then((outcome) => {
        const how = recordingEnded(id, outcome);
        keep(id, how);
        running = undefined;
        return how;
      }),
    };
    return recordingStarted(running);
  }

  return {
    async start(address: string): Promise<SessionAnswer> {
      // Again after each wait: another start that waited may have gone first.
      while (starting) await starting;
      if (running) return recordingRuns(running);
      if (ending) return failed("The Session is ending.");
      starting = begin(address).finally(() => (starting = undefined));
      return starting;
    },
    status: (): SessionAnswer =>
      recordingStatus(
        running && {
          id: running.id,
          windowUrl: running.windowUrl,
          socket: running.socket,
        }
      ),
    /** Ends the recording that runs, or that starts, and resolves with how
     * it ended once it is saved: the Session lets go of its browser only
     * then. */
    async end(): Promise<string | undefined> {
      ending = true;
      await starting;
      running?.recorder.end();
      return running?.ended;
    },
  };
}
