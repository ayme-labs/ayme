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
 * `ayme mcp` that ran it. */
export const RECORDER_LOST =
  "The Recorder is gone: the recording ended, or the ayme mcp that ran it stopped. Ask your agent to start a recording again.";

/**
 * Mounts the window into `root`, as tall as it asks the Agent App to be,
 * showing what `channel` tells, and calls `tell` once with
 * {@link endMessage} when the recording ends. The channel is closed then:
 * nothing more comes, and its server is gone. Returns what takes the window
 * out again.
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
  let told = false;
  // A channel may tell the full state before it hands out "unsubscribe".
  let stop = () => {};
  stop = channel.subscribe((update) => {
    if (told) return;
    latest = update;
    for (const listener of [...listeners]) listener(update);
    if (update.state.phase !== "ended") return;
    told = true;
    stop();
    channel.close();
    tell(endMessage(update.state.outcome));
  });
  if (told) stop();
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

/** Says {@link RECORDER_LOST} in place of the window. In the system's
 * colours: the Agent App's frame may be light or dark. */
export function showRecorderLost(root: HTMLElement) {
  const notice = document.createElement("p");
  notice.setAttribute("role", "status");
  notice.textContent = RECORDER_LOST;
  notice.style.cssText =
    "margin:0;padding:16px;font:14px system-ui,sans-serif;color-scheme:light dark;background:Canvas;color:CanvasText";
  root.replaceChildren(notice);
}
