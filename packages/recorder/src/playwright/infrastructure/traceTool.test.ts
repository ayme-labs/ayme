import { describe, expect, it } from "vitest";

import { positionsOfSnapshots } from "./traceTool";
import { snapshotId } from "../../../testing/ids";

// What the stock `playwright trace actions` prints, as run on Playwright 1.62
// and 1.64 for a trace of one page with two snapshot markers: the markers
// are groups that hold one call, which is what a snapshot is opened by.
const actions = [
  `     # Time       Action                                                  Duration`,
  `  ──── ─────────  ─────────────────────────────────────────────────────── ────────`,
  `    1. 0:00.001  Create page                                                207ms`,
  `    2. 0:00.211  Set content                                                 31ms`,
  `    3. 0:00.252  snapshot_1                                                   5ms`,
  `    4. 0:00.252    Evaluate                                                   3ms`,
  `    5. 0:00.257  Evaluate                                                     1ms`,
  `    6. 0:00.259  snapshot_2                                                   2ms`,
  `    7. 0:00.259    Evaluate                                                   1ms`,
  `    8. 0:00.261  Evaluate                                                     1ms`,
].join("\n");

const ids = new Set([snapshotId("snapshot_1"), snapshotId("snapshot_2")]);

describe("the positions of a trace's snapshots", () => {
  it("are the numbers of the calls inside the markers, as the stock trace tool lists them", () => {
    expect(positionsOfSnapshots(actions, ids)).toEqual({
      snapshot_1: "4",
      snapshot_2: "7",
    });
  });

  it("are none in a trace without markers", () => {
    expect(
      positionsOfSnapshots(actions.split("\n").slice(0, 4).join("\n"), ids)
    ).toEqual({});
  });

  it("leave out a marker that has no call inside it", () => {
    expect(
      positionsOfSnapshots(
        [
          `    3. 0:00.252  snapshot_1                                                   5ms`,
          `    4. 0:00.257  Evaluate                                                     1ms`,
        ].join("\n"),
        ids
      )
    ).toEqual({});
  });

  it("look only for the markers of the snapshots it is given", () => {
    expect(
      positionsOfSnapshots(
        actions,
        new Set([snapshotId("snapshot_2"), snapshotId("snapshot_9")])
      )
    ).toEqual({ snapshot_2: "7" });
  });

  it("are read past the ninth action", () => {
    const long = [
      ...Array.from(
        { length: 10 },
        (_, i) =>
          `   ${String(i + 1).padStart(2)}. 0:00.0${i}0  Evaluate                                                     1ms`
      ),
      `   11. 0:00.300  snapshot_1                                                   2ms`,
      `   12. 0:00.300    Evaluate                                                   1ms`,
    ].join("\n");
    expect(positionsOfSnapshots(long, ids)).toEqual({ snapshot_1: "12" });
  });

  it("are read from the tool's output with Windows line endings", () => {
    expect(positionsOfSnapshots(actions.replaceAll("\n", "\r\n"), ids)).toEqual(
      { snapshot_1: "4", snapshot_2: "7" }
    );
  });

  it("are read from rows with more space after their number than the tool prints today", () => {
    expect(
      positionsOfSnapshots(actions.replaceAll(". 0:", ".  0:"), ids)
    ).toEqual({ snapshot_1: "4", snapshot_2: "7" });
  });

  it("leave out a group whose name only begins with a snapshot's id", () => {
    expect(
      positionsOfSnapshots(
        [
          `    3. 0:00.252  snapshot_1  retried                                          5ms`,
          `    4. 0:00.252    Evaluate                                                   3ms`,
        ].join("\n"),
        ids
      )
    ).toEqual({});
  });

  it("count only the tool's own numbered rows as calls, not a line that merely holds one", () => {
    expect(
      positionsOfSnapshots(
        [
          `    3. 0:00.252  snapshot_1                                                   5ms`,
          `warning:    4. 0:00.252    Evaluate                                           3ms`,
        ].join("\n"),
        ids
      )
    ).toEqual({});
  });
});
