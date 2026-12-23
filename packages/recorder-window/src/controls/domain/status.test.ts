import type {
  RecorderState,
  RecordingOutcome,
} from "@ayme-dev/recorder/contract";
import { describe, expect, it } from "vitest";

import { endingOf, statusText } from "./status";

describe("what the window says the recorder is doing", () => {
  it.each<[RecorderState["phase"]]>([
    ["notRecording"],
    ["recording"],
    ["paused"],
    ["ended"],
  ])("says nothing while %s: the window shows it elsewhere", (phase) => {
    expect(
      statusText({
        phase,
        visits: [],
        commands: [],
        url: null,
      } as unknown as RecorderState)
    ).toBeNull();
  });

  it.each<[RecorderState["phase"], Record<string, unknown>, string]>([
    ["wrappingUp", { then: "pause" }, "Wrapping up, then pausing"],
    ["wrappingUp", { then: "clear" }, "Wrapping up, then clearing"],
    ["wrappingUp", { then: "save" }, "Wrapping up, then saving"],
    ["saving", {}, "Saving the recording"],
  ])("says %s %o as %s", (phase, more, text) => {
    expect(
      statusText({
        phase,
        ...more,
        visits: [],
        commands: [],
        url: null,
      } as unknown as RecorderState)
    ).toBe(text);
  });

  it("says it connects until it has heard the recorder", () => {
    expect(statusText(null)).toBe("Connecting…");
  });
});

describe("how the window says the recorder ended", () => {
  const ended = (outcome: RecordingOutcome) =>
    endingOf({ phase: "ended", outcome, visits: [], commands: [], url: null });

  it("says nothing before it has", () => {
    expect(endingOf(null)).toBeNull();
    expect(
      endingOf({ phase: "saving", visits: [], commands: [], url: null })
    ).toBeNull();
  });

  it("names where the package was saved", () => {
    expect(
      ended({
        kind: "saved",
        folder: "/project/ayme/recordings/rec_1",
        steps: 1,
        recordedWithLess: 0,
        gaps: 0,
      })
    ).toEqual({
      kind: "saved",
      title: "Recording saved",
      detail: "/project/ayme/recordings/rec_1/package.yaml",
    });
  });

  it("says that nothing was saved, and why", () => {
    expect(ended({ kind: "empty" })).toEqual({
      kind: "empty",
      title: "Recording ended",
      note: "Nothing was recorded, so nothing was saved.",
    });
    expect(ended({ kind: "failed", reason: "ENOSPC" })).toEqual({
      kind: "failed",
      title: "Recording failed",
      note: "The recording was not saved.",
      detail: "ENOSPC",
    });
  });
});
