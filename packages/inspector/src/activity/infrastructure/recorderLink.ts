// SPIKE (one window), do not merge: how the Inspector's window reaches the
// Recorder of its Session. The Session's process, which serves this window,
// says which Recorder runs and starts one; the window then opens that
// Recorder's channel itself.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  openRecorderChannel,
  type RecorderChannel,
} from "@ayme-dev/recorder-window/parts";

import type { RecorderLink } from "../domain";

/** Where the Session's process answers for its Recorder, beside the
 * window's own page. */
const RECORDER_PATH = "/inspector/recorder";

type Answer = { channel?: string | null; error?: string };

async function ask(method: "GET" | "POST"): Promise<Answer> {
  const response = await fetch(RECORDER_PATH, { method });
  const answer = (await response.json().catch(() => ({}))) as Answer;
  if (!response.ok && answer.error === undefined)
    return { error: `The Session answered ${response.status}.` };
  return answer;
}

/**
 * The Recorder of the Session that serves this window. One that runs
 * already, as after a reload of the window, is taken up as the window
 * mounts.
 */
export function useRecorderLink(): RecorderLink {
  const [channel, setChannel] = useState<RecorderChannel | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const address = useRef<string | null>(null);

  const take = useCallback((url: string | null | undefined) => {
    if (!url) return null;
    if (url === address.current) return null;
    address.current = url;
    const opened = openRecorderChannel(url);
    setChannel(opened);
    return opened;
  }, []);

  useEffect(() => {
    let gone = false;
    void ask("GET").then(
      (answer) => void (gone || take(answer.channel)),
      // A Session without a Recorder to offer answers nothing: no recording.
      () => {}
    );
    return () => {
      gone = true;
    };
  }, [take]);

  const start = useCallback(async () => {
    setStarting(true);
    setError(null);
    try {
      const answer = await ask("POST");
      if (answer.error !== undefined) {
        setError(answer.error);
        return null;
      }
      return take(answer.channel);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      return null;
    } finally {
      setStarting(false);
    }
  }, [take]);

  const release = useCallback(() => {
    address.current = null;
  }, []);

  return { channel, starting, error, start, release };
}
