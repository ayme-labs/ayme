import { Layer, ManagedRuntime, type Effect } from "effect";

import type {
  CommandResult,
  RecorderCommand,
  RecorderUpdate,
  RecordingOutcome,
  UnverifiedPlaywright,
} from "../contract";
import type { ToolbarBridge, WindowServer } from "../server/infrastructure";
import { RecorderSession, type RecordedBrowser } from "../session/application";
import type { RecorderStartError } from "../session/domain";
import { saveRecording } from "../timeline/infrastructure";

/** One started recorder. Promises, callbacks and plain data only. */
export interface Recorder {
  /** The local address of the recorder window; null while none is served. */
  readonly windowUrl: string | null;
  /** The project's Playwright, when it is newer than the versions the
   * recorder is verified on, as the state says it. Absent when it is
   * within them. */
  readonly playwright?: UnverifiedPlaywright;
  /** Asks something of the recorder. One that does not apply now is answered
   * "ignored" and changes nothing. */
  send(command: RecorderCommand): Promise<CommandResult>;
  /** Calls the listener at once with the full state, then with every change.
   * Returns "unsubscribe". */
  subscribe(listener: (update: RecorderUpdate) => void): () => void;
  /** Ends the recorder from outside, as the terminal's stop does. Calling it
   * again, at any time, is harmless. */
  end(): void;
  /** Resolves when the recorder has ended, whoever ended it, and its browser
   * is let go. It never rejects: a recorder that broke down after it had
   * started ends with the outcome "failed". */
  readonly done: Promise<RecordingOutcome>;
  /** Resolves as soon as it is known how the recorder ended, before `done`:
   * with the outcome when it failed and its window stays open to say so,
   * and else with null. The browser is then asked to close the recorded
   * pages, and `done` waits until the person closes the window, or `end` is
   * called. */
  readonly windowStays: Promise<RecordingOutcome | null>;
}

/**
 * Starts a recorder on a recorded browser and turns it into the handle a
 * caller gets: the one place Effect becomes promises.
 */
export async function startRecorderOn(
  browser: Layer.Layer<RecordedBrowser, RecorderStartError>,
  options: {
    /** The project's folder: a recording is saved in it. */
    readonly projectDir: string;
    /** The window's server, started: it serves this recorder from now on,
     * and is closed when the recorder has ended. */
    readonly window?: WindowServer;
    /** The in-page toolbar's way to the recorder: it reaches the recorder
     * from now on, and is closed when the recorder has ended. */
    readonly toolbar?: ToolbarBridge;
    /** Somebody sees the window the browser opens: after a failure it stays
     * open until they close it, and the recorded pages are closed. Off unless
     * set. */
    readonly windowSeen?: boolean;
  }
): Promise<Recorder> {
  const runtime = ManagedRuntime.make(
    RecorderSession.layer({
      // The composition root says where a package is kept: on the disk, in
      // the project.
      save: (timeline, createdAt, trace, playwright) =>
        saveRecording(timeline, {
          projectDir: options.projectDir,
          createdAt,
          trace,
          playwright,
        }),
    }).pipe(Layer.provide(browser))
  );
  // A failed start rejects with what failed: the start error itself.
  const session = await runtime
    .runPromise(RecorderSession)
    .catch(async (error: unknown) => {
      await runtime.dispose();
      await options.window?.close();
      options.toolbar?.close();
      throw error;
    });
  let windowOpen =
    options.windowSeen === true && session.windowClosed !== undefined;
  const windowClosed = session.windowClosed?.then(() => {
    windowOpen = false;
  });
  let stopped = false;
  let stop!: () => void;
  const stoppedFromOutside = new Promise<void>((resolve) => {
    stop = () => {
      stopped = true;
      resolve();
    };
  });
  const outcome = runtime.runPromise(session.done);
  // Whoever ended it from outside is told there, and waits for its end: a
  // window that stayed open would keep a killed process alive.
  const windowStays = outcome.then((ended) => {
    if (ended.kind !== "failed" || !windowOpen || stopped) return null;
    // Only the window is left on screen: a page of a recorder that broke down
    // would hold back every click and key for good. Nothing waits for it, so
    // one that does not close keeps nobody.
    void runtime.runPromise(session.closePages).catch(() => {});
    return ended;
  });
  // The runtime is closed once the recorder has ended: that lets the browser
  // go, and the window with it. Nothing runs on it after, so what is asked
  // then is answered here.
  let ended = false;
  const done = outcome.then(async (outcome) => {
    if (await windowStays)
      await Promise.race([windowClosed, stoppedFromOutside]);
    ended = true;
    await runtime.dispose();
    options.toolbar?.close();
    await options.window?.close();
    return outcome;
  });
  const run = <A>(effect: Effect.Effect<A>, afterTheEnd: A): Promise<A> =>
    ended ? Promise.resolve(afterTheEnd) : runtime.runPromise(effect);
  const send = (command: RecorderCommand) =>
    run(session.send(command), "ignored" as CommandResult);
  // The one place the window's and the toolbar's commands and subscriptions cross into the
  // engine: through the same handle every caller gets.
  options.window?.attach({
    send,
    subscribe: session.subscribe,
    // Past the engine: how the window looks is no part of a recording.
    showTheme: (theme) => options.toolbar?.showTheme(theme),
  });
  options.toolbar?.attach({ send, subscribe: session.subscribe });
  return {
    windowUrl: options.window?.url ?? null,
    ...(session.playwright ? { playwright: session.playwright } : {}),
    send,
    subscribe: session.subscribe,
    end: () => {
      stop();
      void run(session.end, undefined);
    },
    done,
    windowStays,
  };
}
