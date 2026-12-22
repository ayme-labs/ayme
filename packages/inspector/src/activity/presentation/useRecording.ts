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

import {
  recordProblem,
  type Recorded,
  type RecorderLink,
  type RecordingSpan,
} from "../domain";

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
  /** Why Record did nothing, in whole sentences; null when it worked. */
  readonly problem: string | null;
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

/** Where the recordings that ended are kept for a reload of the window:
 * their Recorders are gone, so nothing else can tell them again. */
const PAST_KEY = "ayme-inspector:spike-recordings";

function storedPast(): readonly Recorded[] {
  try {
    return JSON.parse(sessionStorage.getItem(PAST_KEY) ?? "[]") as Recorded[];
  } catch {
    // Storage can be blocked or full: the list starts without them.
    return [];
  }
}

function storePast(past: readonly Recorded[]) {
  try {
    sessionStorage.setItem(PAST_KEY, JSON.stringify(past));
  } catch {
    // Not kept for a reload.
  }
}

const isLive = (state: RecorderState | null) =>
  state !== null && state.phase !== "ended";

/**
 * The Recorder of the Session that serves this window, held for as long as
 * the window is. Record starts one when none runs; one that ended keeps its
 * last state on screen until the next starts.
 */
export function useRecording(link: RecorderLink): Recording {
  const { channel } = link;
  // What the newest Recorder last told, with the channel it came over: a
  // state is only ever read against the Recorder that told it.
  const [heard, setHeard] = useState<{
    update: RecorderUpdate;
    from: RecorderChannel;
  } | null>(null);
  const [span, setSpan] = useState<RecordingSpan>({});
  const [past, setPast] = useState<readonly Recorded[]>(storedPast);
  // What the Recorder before this one last told, for `past` to keep.
  const last = useRef<{ state: RecorderState; span: RecordingSpan } | null>(
    null
  );

  useEffect(() => {
    if (!channel) return;
    return channel.subscribe((update) =>
      setHeard((shown) => {
        // A new Recorder counts its revisions from the start again.
        const fresh = shown?.from !== channel;
        return fresh || update.revision > shown.update.revision
          ? { update, from: channel }
          : shown;
      })
    );
  }, [channel]);

  const state = heard?.update.state ?? null;
  const from = heard?.from ?? null;
  // A new Recorder told its first state: the one before it is gone, and
  // what it recorded stays in the list.
  const told = useRef<RecorderChannel | null>(null);
  useEffect(() => {
    if (!from || told.current === from) return;
    const before = last.current;
    told.current = from;
    last.current = null;
    setSpan({});
    if (before && before.state.visits.length > 0)
      setPast((known) => [...known, { number: known.length + 1, ...before }]);
  }, [from]);
  useEffect(() => {
    if (state) last.current = { state, span };
  }, [state, span]);
  useEffect(() => storePast(past), [past]);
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
    // Only the channel that told the end: the next Recorder's channel is
    // here before its first state is.
    if (phase === "ended" && state && from && from === channel) {
      // It joins the recordings that ended, where a reload finds it too.
      const ended = { state, span: { ...span, until: Date.now() } };
      last.current = null;
      if (state.outcome.kind !== "empty")
        setPast((known) => [...known, { number: known.length + 1, ...ended }]);
      setHeard(null);
      setSpan({});
      // Its process is gone: the channel would only try its address again.
      from.close?.();
      link.release();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the link's functions are stable; the phase and who told it decide
  }, [phase, from]);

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
    status: starting ? "Starting the Recorder…" : live ? controls.status : null,
    problem: starting || error === null ? null : recordProblem(error),
    span,
    recordings,
    primary,
    send,
    ask,
  };
}
