import type {
  RecordedVisit,
  RecorderWarning,
} from "@ayme-dev/recorder/contract";
import { describe, expect, it } from "vitest";

import { entryId } from "../../../testing/ids";
import { placeWarnings } from "./warnings";

const visit = {
  visitId: "visit_1",
  url: "http://shop.test/",
  cause: "initial",
  entries: [
    {
      kind: "interaction",
      id: entryId("interaction_1"),
      timestamp: 1,
      interaction: { id: entryId("interaction_1"), type: "click" },
      changes: [],
    },
  ],
} as unknown as RecordedVisit;

const warning = (message: string, entry?: string): RecorderWarning => ({
  kind: "pageNotRead",
  message,
  ...(entry ? { entry: entryId(entry) } : {}),
});

describe("where the window shows a warning", () => {
  it("is on the entry it names, in the order told, and the rest in one place", () => {
    const placed = placeWarnings(
      [visit],
      [
        warning("First of interaction_1.", "interaction_1"),
        warning("Of no step."),
        warning("Second of interaction_1.", "interaction_1"),
      ]
    );

    expect(placed.byEntry).toEqual(
      new Map([
        [
          "interaction_1",
          ["First of interaction_1.", "Second of interaction_1."],
        ],
      ])
    );
    expect(placed.others).toEqual(["Of no step."]);
  });

  it("is in the one place for an entry the window does not list", () => {
    const placed = placeWarnings(
      [visit],
      [warning("Of interaction_9.", "interaction_9")]
    );

    expect(placed.byEntry.size).toBe(0);
    expect(placed.others).toEqual(["Of interaction_9."]);
  });
});
