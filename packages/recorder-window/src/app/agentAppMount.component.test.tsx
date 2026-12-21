import type {
  RecorderState,
  RecorderUpdate,
  RecordingOutcome,
} from "@ayme-dev/recorder/contract";
import { afterEach, expect, it } from "vitest";

import type { RecorderChannel } from "../channel";
import { endMessage, mountAgentAppWindow } from "./agentAppMount";

// The window as an Agent App shows it in its chat: what it tells the agent
// when the recording ends, on a channel the test plays.

const unmounts: (() => void)[] = [];
afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
});

/** A channel the test plays: it tells states, and counts its closes. Once
 * closed it hands on nothing more, as a socket that closed. */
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
    tell(state: Partial<RecorderState>) {
      latest = {
        revision: ++revision,
        state: { visits: [], commands: [], url: null, ...state },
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

it("says why the recorder failed", () => {
  expect(endMessage({ kind: "failed", reason: "The disk is full." })).toBe(
    "The recorder failed: The disk is full."
  );
});
