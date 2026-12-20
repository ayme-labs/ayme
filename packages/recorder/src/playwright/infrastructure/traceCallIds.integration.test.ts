import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { snapshotCallIds } from "./traceCallIds";
import { snapshotId } from "../../../testing/ids";

const path = (name: string) =>
  fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));

const ids = new Set([snapshotId("snapshot_1"), snapshotId("snapshot_2")]);
/** The mark's call in the fixtures, as Playwright wrote it. */
const mark = "() => 0";

describe("the call id of each snapshot's marker, from a trace file", () => {
  it("is read from the events inside the trace's zip", async () => {
    expect(await snapshotCallIds(path("markers-1.66.zip"), ids, mark)).toEqual({
      snapshot_1: "jkpa@11",
      snapshot_2: "jkpa@21",
    });
  });

  it("gives none for a zip whose list of entries is broken, as one cut short while it was written", async () => {
    const folder = mkdtempSync(join(tmpdir(), "ayme-trace-fixture-"));
    try {
      const zip = readFileSync(path("markers-1.66.zip"));
      // The signature that starts the zip's first entry in its list.
      zip.writeUInt32LE(0, zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])));
      const broken = join(folder, "broken.zip");
      writeFileSync(broken, zip);

      expect(await snapshotCallIds(broken, ids, mark)).toEqual({});
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("gives none for a file that is no trace, or is not there", async () => {
    expect(
      await snapshotCallIds(path("markers-1.66.trace"), ids, mark)
    ).toEqual({});
    expect(await snapshotCallIds(path("missing.zip"), ids, mark)).toEqual({});
  });
});
