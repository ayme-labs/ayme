import type {
  RecorderUpdate,
  RecordingOutcome,
} from "@ayme-dev/recorder/contract";

import type { RecorderChannel } from "../channel";
import { mountWindow } from "./mountWindow";

// How the window is shown in an Agent App's chat (MCP Apps), and how it
// tells the agent the recording ended; the Agent App's script (agentApp.tsx)
// only calls it.

/** The height the window asks an Agent App for, as the Inspector does. */
export const INLINE_HEIGHT = 600;

/** What the agent is told when the recording ends, in the words `ayme
 * capture` prints. `ayme_capture` returned long before, and an Agent App
 * may show the window only once it did, so a message to the chat is how
 * the agent hears it (ADR-0081). */
export function endMessage(outcome: RecordingOutcome): string {
  switch (outcome.kind) {
    case "saved":
      return `The recording ended. Recording package: ${outcome.folder}/package.yaml`;
    case "empty":
      return "The recording ended empty; no recording package was created.";
    case "failed":
      return `The recorder failed: ${outcome.reason}`;
  }
}

/** What the window says once it lost its recorder, which ended with the
 * Session that ran it. */
export const RECORDER_LOST =
  "The Recorder is gone: the recording ended, or its Session did. Ask your agent to start a recording again.";

/** What the window says until the Agent App hands it its tool call's
 * result. */
export const STARTING = "Starting the Recorder…";

/** What `ayme mcp` puts in the page of the recordings it ran (`PageConfig`
 * in the CLI's recorderApp.ts). */
export type AgentAppPage = {
  /** The recording that runs, and its window's channel. */
  readonly recording?: { readonly id: string; readonly socket: string };
  /** What to say of each recording that ended, by its id. */
  readonly ended: Readonly<Record<string, string>>;
};

/** The result of the tool call a window belongs to, as the Agent App hands
 * it on. */
type ToolResult = {
  readonly content?: readonly { readonly type: string; text?: string }[];
};

/**
 * What a window in the chat shows: the Recorder of the recording its own
 * tool call started, at `socket`, while that recording runs, and otherwise a
 * `notice`. An Agent App reads the page again whenever it draws a call's
 * window, also long after, when another recording may run: that one is not
 * this window's. A call's result names the recording it started, in the
 * words of `recordingStarted` in the session package's domain/recording.ts:
 * change both together.
 * One that started none says why.
 */
export function windowFor(
  page: AgentAppPage,
  result: ToolResult
): { readonly socket: string } | { readonly notice: string } {
  const text = result.content?.find(({ type }) => type === "text")?.text ?? "";
  const id = /\bRecording (\S+) started\./.exec(text)?.[1];
  if (id === undefined) return { notice: text || RECORDER_LOST };
  if (page.recording?.id === id) return { socket: page.recording.socket };
  return { notice: page.ended[id] ?? RECORDER_LOST };
}

/**
 * Mounts the window into `root`, as tall as it asks the Agent App to be,
 * showing what `channel` tells. When the recording ends it calls `tell`
 * once with {@link endMessage}, if the recorder has this window report the
 * end: an Agent App may show one recording's window more than once, as two
 * of its own windows on one chat do, and the agent is told once. The
 * channel is closed then: nothing more comes, and its server is gone.
 * Returns what takes the window out again.
 */
export function mountAgentAppWindow(
  root: HTMLElement,
  channel: RecorderChannel & { readonly close: () => void },
  tell: (text: string) => void
): () => void {
  // An Agent App may size the frame by the document's height, as Cursor
  // does, and the window fills its root.
  document.body.style.minHeight = `${INLINE_HEIGHT}px`;
  root.style.height = `${INLINE_HEIGHT}px`;
  // One subscription feeds the window and the end both: the channel is
  // closed at the end, and a socket that closed drops what it had not
  // handed on yet, so a second subscription would miss the end.
  const listeners = new Set<(update: RecorderUpdate) => void>();
  let latest: RecorderUpdate | undefined;
  let ended = false;
  // A channel may tell the full state before it hands out "unsubscribe".
  let stop = () => {};
  stop = channel.subscribe((update) => {
    if (ended) return;
    latest = update;
    for (const listener of [...listeners]) listener(update);
    if (update.state.phase !== "ended") return;
    ended = true;
    stop();
    channel.close();
    if (update.reportsEnd) tell(endMessage(update.state.outcome));
  });
  if (ended) stop();
  const unmount = mountWindow(root, {
    send: (command) => channel.send(command),
    subscribe(listener) {
      listeners.add(listener);
      if (latest) listener(latest);
      return () => listeners.delete(listener);
    },
  });
  return () => {
    stop();
    unmount();
  };
}

/** Says `text` in place of the window. In the system's colours: the Agent
 * App's frame may be light or dark. */
export function showNotice(root: HTMLElement, text: string) {
  const notice = document.createElement("p");
  notice.setAttribute("role", "status");
  notice.textContent = text;
  notice.style.cssText =
    "margin:0;padding:16px;font:14px system-ui,sans-serif;color-scheme:light dark;background:Canvas;color:CanvasText";
  root.replaceChildren(notice);
}
