import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { callIdsOfSnapshots, snapshotCallIds } from "./traceCallIds";
import { snapshotId } from "../../../testing/ids";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const path = (name: string) =>
  fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const lines = (name: string) => fixture(name).split("\n");

const ids = new Set([snapshotId("snapshot_1"), snapshotId("snapshot_2")]);

describe("the call id of each snapshot's marker, from a trace's events", () => {
  it("is the id of the one call inside the group named for the snapshot, in a trace of Playwright 1.62", async () => {
    expect(await callIdsOfSnapshots(lines("markers-1.62.trace"), ids)).toEqual({
      snapshot_1: "call@11",
      snapshot_2: "call@19",
    });
  });

  it("is that call's id in a trace of Playwright 1.66 too, where an id starts with letters of the trace's own", async () => {
    expect(await callIdsOfSnapshots(lines("markers-1.66.trace"), ids)).toEqual({
      snapshot_1: "knzk@11",
      snapshot_2: "knzk@19",
    });
  });

  it("lists only the snapshots asked for: another group is no marker", async () => {
    expect(
      await callIdsOfSnapshots(
        lines("markers-1.66.trace"),
        new Set([snapshotId("snapshot_2")])
      )
    ).toEqual({ snapshot_2: "knzk@19" });
  });

  it("lists no snapshot whose marker has no call inside", async () => {
    const withoutTheCall = lines("markers-1.66.trace").filter(
      (line) => !line.includes('"callId":"knzk@11"')
    );

    expect(await callIdsOfSnapshots(withoutTheCall, ids)).toEqual({
      snapshot_2: "knzk@19",
    });
  });

  it("takes the first call inside a marker, whatever else landed in the group after it", async () => {
    const [group, call] = lines("markers-1.66.trace").filter(
      (line) =>
        line.includes('"callId":"knzk@9"') ||
        line.includes('"callId":"knzk@11"')
    );
    const later = call!.replace('"callId":"knzk@11"', '"callId":"knzk@12"');

    expect(await callIdsOfSnapshots([group!, call!, later], ids)).toEqual({
      snapshot_1: "knzk@11",
    });
  });
});

describe("the call id of each snapshot's marker, from a trace file", () => {
  it("is read from the events inside the trace's zip", async () => {
    expect(await snapshotCallIds(path("markers-1.66.zip"), ids)).toEqual({
      snapshot_1: "knzk@11",
      snapshot_2: "knzk@19",
    });
  });

  it("gives none for a file that is no trace, or is not there", async () => {
    expect(await snapshotCallIds(path("markers-1.66.trace"), ids)).toEqual({});
    expect(await snapshotCallIds(path("missing.zip"), ids)).toEqual({});
  });
});
