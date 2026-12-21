import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { callIdsOfSnapshots } from "./traceCallIds";
import { snapshotId } from "../../../testing/ids";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const lines = (name: string) => fixture(name).split("\n");

const ids = new Set([snapshotId("snapshot_1"), snapshotId("snapshot_2")]);
/** The mark's call in the fixtures, as Playwright wrote it. */
const mark = "() => 0";

describe("the call id of each snapshot's marker, from a trace's events", () => {
  it("is the id of the mark's call inside the group named for the snapshot, in a trace of Playwright 1.62", async () => {
    expect(
      await callIdsOfSnapshots(lines("markers-1.62.trace"), ids, mark)
    ).toEqual({ snapshot_1: "call@11", snapshot_2: "call@21" });
  });

  it("is that call's id in a trace of Playwright 1.66 too, where an id starts with letters of the trace's own", async () => {
    expect(
      await callIdsOfSnapshots(lines("markers-1.66.trace"), ids, mark)
    ).toEqual({ snapshot_1: "jkpa@11", snapshot_2: "jkpa@21" });
  });

  it("lists only the snapshots asked for: another group is no marker", async () => {
    expect(
      await callIdsOfSnapshots(
        lines("markers-1.66.trace"),
        new Set([snapshotId("snapshot_2")]),
        mark
      )
    ).toEqual({ snapshot_2: "jkpa@21" });
  });

  it("lists no snapshot whose marker holds only another call than the mark's", async () => {
    // The fixture's second marker holds a call that landed before the mark's.
    const withoutTheMark = lines("markers-1.66.trace").filter(
      (line) => !line.includes('"callId":"jkpa@21"')
    );

    expect(await callIdsOfSnapshots(withoutTheMark, ids, mark)).toEqual({
      snapshot_1: "jkpa@11",
    });
  });

  it("passes over what is in a marker and is no start of a call with an expression", async () => {
    const all = lines("markers-1.66.trace");
    const group = all.findIndex((line) => line.includes('"callId":"jkpa@9"'));
    const inMarker = (event: object) =>
      JSON.stringify({ callId: "jkpa@10", parentId: "jkpa@9", ...event });
    const strays = [
      inMarker({ type: "after", params: { expression: mark } }),
      inMarker({ type: "before" }),
    ];

    expect(
      await callIdsOfSnapshots(
        all.toSpliced(group + 1, 0, ...strays),
        ids,
        mark
      )
    ).toEqual({ snapshot_1: "jkpa@11", snapshot_2: "jkpa@21" });
  });

  it("passes over a line that is no event, as one cut short", async () => {
    const cutShort = '{"type":"before","callId":"jkpa@99","parentId":';

    expect(
      await callIdsOfSnapshots(
        [cutShort, ...lines("markers-1.66.trace")],
        ids,
        mark
      )
    ).toEqual({ snapshot_1: "jkpa@11", snapshot_2: "jkpa@21" });
  });
});
