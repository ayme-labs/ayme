import type {
  RecorderState,
  RecorderUpdate,
  RecordingOutcome,
} from "@ayme-dev/recorder/contract";
import { afterEach, expect, it } from "vitest";

import type { RecorderChannel } from "../channel";
import {
  type AgentAppPage,
  endMessage,
  mountAgentAppWindow,
  RECORDER_LOST,
  windowFor,
} from "./agentAppMount";

// The window as an Agent App shows it in its chat: what it tells the agent
// when the recording ends, on a channel the test plays.

const unmounts: (() => void)[] = [];
afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
});

/** A channel the test plays: it tells states, and counts its closes. Once
 * closed it hands on nothing more, as a socket that closed. It tells the
 * end as to the window that reports it, unless `tell` is told otherwise. */
function scriptedChannel() {
  const listeners = new Set<(update: RecorderUpdate) => void>();
  let revision = 0;
  let latest: RecorderUpdate | undefined;
  const seen = { closes: 0 };
  const channel: RecorderChannel & { close: () => void } = {
    send: async () => "applied",
    subscribe(listener) {
      listeners.add(listener);
      if (latest && seen.closes === 0) listener(latest);
      return () => listeners.delete(listener);
    },
    close: () => void seen.closes++,
  };
  return {
    channel,
    seen,
    listeners,
    tell(state: Partial<RecorderState>, reportsEnd = state.phase === "ended") {
      latest = {
        revision: ++revision,
        state: { visits: [], commands: [], url: null, ...state },
        ...(reportsEnd ? { reportsEnd } : {}),
      } as unknown as RecorderUpdate;
      for (const listener of [...listeners]) {
        if (seen.closes > 0) return;
        listener(latest);
      }
    },
  };
}

function mount(channel: RecorderChannel & { close: () => void }) {
  const root = document.createElement("div");
  document.body.append(root);
  const told: string[] = [];
  const unmount = mountAgentAppWindow(root, channel, (text) => told.push(text));
  unmounts.push(() => {
    unmount();
    root.remove();
  });
  return { root, told };
}

const saved: RecordingOutcome = {
  kind: "saved",
  folder: "/project/ayme/recordings/rec_1",
  steps: 2,
  recordedWithLess: 0,
  gaps: 0,
};

it("tells the agent once where the Recording Package is when the recording ends, and closes the channel", async () => {
  const { channel, seen, tell } = scriptedChannel();
  const { root, told } = mount(channel);
  tell({ phase: "recording" } as Partial<RecorderState>);

  tell({ phase: "ended", outcome: saved } as Partial<RecorderState>);
  tell({ phase: "ended", outcome: saved } as Partial<RecorderState>);

  expect(told).toEqual([
    "The recording ended. Recording package: /project/ayme/recordings/rec_1/package.yaml",
  ]);
  expect(seen.closes).toBe(1);
  expect(root.style.height).toBe("600px");
  // The window shows the end too, though the channel closed on it.
  await expect
    .poll(() => root.textContent)
    .toContain("Saved /project/ayme/recordings/rec_1/package.yaml");
});

it("tells the agent once also when the channel tells the end before it hands out unsubscribe", async () => {
  const { channel, seen, tell } = scriptedChannel();
  tell({
    phase: "ended",
    outcome: { kind: "empty" },
  } as Partial<RecorderState>);

  const { root, told } = mount(channel);

  expect(told).toEqual([
    "The recording ended empty; no recording package was created.",
  ]);
  expect(seen.closes).toBe(1);
  await expect
    .poll(() => root.textContent)
    .toContain("Ended: nothing was recorded");
});

it("tells the agent nothing when another window reports the end, and shows the end all the same", async () => {
  const { channel, seen, tell } = scriptedChannel();
  const { root, told } = mount(channel);
  tell({ phase: "recording" } as Partial<RecorderState>);

  tell({ phase: "ended", outcome: saved } as Partial<RecorderState>, false);

  expect(told).toEqual([]);
  expect(seen.closes).toBe(1);
  await expect
    .poll(() => root.textContent)
    .toContain("Saved /project/ayme/recordings/rec_1/package.yaml");
});

it("says why the recorder failed", () => {
  expect(endMessage({ kind: "failed", reason: "The disk is full." })).toBe(
    "The recorder failed: The disk is full."
  );
});

/** The result of an `ayme_capture` call that says `text`. */
const resultOf = (text: string) => ({ content: [{ type: "text", text }] });

it.each<{
  name: string;
  page: AgentAppPage;
  result: Parameters<typeof windowFor>[1];
  shows: ReturnType<typeof windowFor>;
}>([
  {
    name: "the Recorder of the recording its own call started, while that one runs",
    page: {
      recording: { id: "a1", socket: "ws://127.0.0.1:1/channel" },
      ended: {},
    },
    result: resultOf("Recording a1 started. Its Recorder shows in this chat."),
    shows: { socket: "ws://127.0.0.1:1/channel" },
  },
  {
    name: "how its own recording ended, though another runs now",
    page: {
      recording: { id: "b2", socket: "ws://127.0.0.1:2/channel" },
      ended: {
        a1: "Recording a1 ended empty; no recording package was created.",
      },
    },
    result: resultOf("Recording a1 started. Its Recorder shows in this chat."),
    shows: {
      notice: "Recording a1 ended empty; no recording package was created.",
    },
  },
  {
    name: "that the Recorder is gone, for a recording that neither runs nor is kept",
    page: {
      recording: { id: "b2", socket: "ws://127.0.0.1:2/channel" },
      ended: {},
    },
    result: resultOf("Recording a1 started. Its Recorder shows in this chat."),
    shows: { notice: RECORDER_LOST },
  },
  {
    name: "what its call said, when the call started no recording",
    page: {
      recording: { id: "a1", socket: "ws://127.0.0.1:1/channel" },
      ended: {},
    },
    result: resultOf(
      "Recording a1 already runs, and ayme mcp records one at a time."
    ),
    shows: {
      notice: "Recording a1 already runs, and ayme mcp records one at a time.",
    },
  },
  {
    name: "that the Recorder is gone, when its call's result says nothing",
    page: {
      recording: { id: "a1", socket: "ws://127.0.0.1:1/channel" },
      ended: {},
    },
    result: {},
    shows: { notice: RECORDER_LOST },
  },
])("a window in the chat shows $name", ({ page, result, shows }) => {
  expect(windowFor(page, result)).toEqual(shows);
});
