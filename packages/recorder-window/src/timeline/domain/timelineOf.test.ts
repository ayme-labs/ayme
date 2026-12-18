import type { RecorderState } from "@ayme-dev/recorder/contract";
import { describe, expect, it } from "vitest";

import { timelineOf } from "./timelineOf";

describe("what the timeline shows of the state", () => {
  it("is nothing before the state is known", () => {
    expect(timelineOf(null)).toEqual({
      visits: [],
      commands: [],
      warnings: [],
    });
  });

  it("is the state's Visits, the commands that apply and the warnings", () => {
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
        warnings: [{ kind: "notRecorded", message: "Lost." }],
        url: null,
      } as unknown as RecorderState)
    ).toEqual({
      visits,
      commands: ["stop"],
      warnings: [{ kind: "notRecorded", message: "Lost." }],
    });
  });
});
