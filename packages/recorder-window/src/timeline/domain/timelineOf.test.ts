import type { RecorderState } from "@ayme-dev/recorder/contract";
import { describe, expect, it } from "vitest";

import { timelineOf } from "./timelineOf";

describe("what the timeline shows of the state", () => {
  it("is nothing before the state is known", () => {
    expect(timelineOf(null)).toEqual({ visits: [], commands: [], setup: [] });
  });

  it("is the state's Visits and the commands that apply", () => {
    const visits = [
      {
        visitId: "visit_1",
        url: "http://shop.test/",
        cause: "initial",
        entries: [],
      },
    ];
    expect(
      timelineOf({
        phase: "recording",
        visits,
        commands: ["stop"],
        warnings: [],
        url: null,
      } as unknown as RecorderState)
    ).toEqual({ visits, commands: ["stop"], setup: [] });
  });

  it("says above the first page that the project's Playwright is newer than supported, when the state says it is", () => {
    expect(
      timelineOf({
        phase: "notRecording",
        visits: [],
        commands: ["record"],
        warnings: [],
        url: null,
        playwright: { version: "2.0.0", supportedUpTo: "1.66" },
      }).setup
    ).toEqual([
      "Playwright 2.0.0 is newer than ayme supports (up to 1.66). Recording works, but a step may be missed or misread.",
    ]);
  });
});
