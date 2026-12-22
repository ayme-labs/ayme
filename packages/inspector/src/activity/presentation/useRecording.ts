// SPIKE (one window), do not merge.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CommandResult,
  RecorderCommand,
  RecorderState,
  RecorderUpdate,
} from "@ayme-dev/recorder/contract";
import {
  controlsOf,
  type Controls,
  type RecorderChannel,
} from "@ayme-dev/recorder-window/parts";

import type { Recorded, RecorderLink, RecordingSpan } from "../domain";

/** The recording of the window's Session, as every part of the window that
 * shows it reads it. */
export type Recording = {
  /** The newest state of the Recorder that runs, or of the one that ran
   * last; null before any ran. */
  readonly state: RecorderState | null;
  /** A Recorder runs, whose state this is: it has not ended. */
  readonly live: boolean;
  /** The Recorder's own controls, as it offers them now. Its `primary` is
   * none before a Recorder runs and after one ended: `record` starts one. */
  readonly controls: Controls;
  /** What to say beside the controls; null when they say it already. */
  readonly status: string | null;
  /** Whether what `status` says went wrong. */
  readonly failed: boolean;
  readonly span: RecordingSpan;
  /** Every recording the window saw, oldest first: the ones that ended,
   * then the one `state` is of. Kept while the window is open. */
  readonly recordings: readonly Recorded[];
  /** Records, stops or goes on: starts a Recorder first when none runs. */
  readonly primary: {
    readonly label: string;
    readonly type: "record" | "stop" | "continue";
    readonly enabled: boolean;
    readonly press: () => void;
  };
  readonly send: (command: RecorderCommand) => void;
  readonly ask: (command: RecorderCommand) => Promise<CommandResult | null>;
};

const isLive = (state: RecorderState | null) =>
  state !== null && state.phase !== "ended";

/**
 * The Recorder of the Session that serves this window, held for as long as
 * the window is. Record starts one when none runs; one that ended keeps its
 * last state on screen until the next starts.
 */
export function useRecording(link: RecorderLink): Recording {
  const { channel } = link;
  const [update, setUpdate] = useState<RecorderUpdate | null>(null);
  const [span, setSpan] = useState<RecordingSpan>({});
  const [past, setPast] = useState<readonly Recorded[]>([]);
  const heardFrom = useRef<RecorderChannel | null>(null);
  // What the Recorder before this one last told, for `past` to keep.
  const last = useRef<{ state: RecorderState; span: RecordingSpan } | null>(
    null
  );

  useEffect(() => {
    if (!channel) return;
    return channel.subscribe((heard) => {
      // A new Recorder counts its revisions from the start again, and the
      // one before it is gone: what it recorded stays in the list.
      const fresh = heardFrom.current !== channel;
      heardFrom.current = channel;
      const before = last.current;
      if (fresh && before && before.state.visits.length > 0) {
        last.current = null;
        setPast((known) => [...known, { number: known.length + 1, ...before }]);
        setSpan({});
      }
      setUpdate((shown) =>
        fresh || !shown || heard.revision > shown.revision ? heard : shown
      );
    });
  }, [channel]);

  const state = update?.state ?? null;
  useEffect(() => {
    if (state) last.current = { state, span };
  }, [state, span]);
  const recordings = useMemo(
    () => (state ? [...past, { number: past.length + 1, state, span }] : past),
    [past, state, span]
  );
  const phase = state?.phase;
  // The Recorder stamps its entries alone: when the recording started and
  // ended is when this window saw it.
  useEffect(() => {
    if (phase === "recording")
      setSpan((known) =>
        known.since === undefined || known.until !== undefined
          ? { since: Date.now() }
          : known
      );
    if (phase === "notRecording") setSpan({});
    if (phase === "ended") {
      setSpan((known) =>
        known.until === undefined ? { ...known, until: Date.now() } : known
      );
      // Its process is gone: the channel would only try its address again.
      channel?.close?.();
      link.release();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the link's functions are stable; the phase alone decides
  }, [phase, channel]);

  const send = useCallback(
    (command: RecorderCommand) => void channel?.send(command).catch(() => {}),
    [channel]
  );
  const ask = useCallback(
    (command: RecorderCommand) =>
      channel ? channel.send(command).catch(() => null) : Promise.resolve(null),
    [channel]
  );

  const live = isLive(state);
  const controls = useMemo(
    () => controlsOf(live ? state : null),
    [live, state]
  );
  const { start, starting, error } = link;
  const record = useCallback(() => {
    void start().then((opened) => opened?.send({ type: "record" }));
  }, [start]);

  const own = controls.primary;
  const primary: Recording["primary"] =
    live && own
      ? {
          label: own.label,
          type: own.command.type,
          enabled: own.enabled,
          press: () => send(own.command),
        }
      : {
          label: "Record",
          type: "record",
          enabled: !starting && !(live && controls.busy),
          press: record,
        };

  return {
    state,
    live,
    controls,
    status: starting
      ? "Starting the Recorder…"
      : (error ?? (live ? controls.status : null)),
    failed: !starting && error !== null,
    span,
    recordings,
    primary,
    send,
    ask,
  };
}
