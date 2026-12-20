import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { toolbarFor, type RecorderOptions } from "./startRecorder";

// The in-page toolbar `startRecorder` gives the recorder, from the caller's
// options: its script read from disk, apart from launching anything.

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "ayme-recorder-options-"));
});
afterEach(() => rm(folder, { recursive: true }));

describe("the in-page toolbar a caller asks for", () => {
  it("is nothing when none is asked for", async () => {
    expect(await toolbarFor({ projectDir: "/p", browser: attach })).toBe(
      undefined
    );
  });

  it("is the script's text and a bridge to the recorder", async () => {
    const script = join(folder, "toolbar.js");
    await writeFile(script, "console.log('toolbar');\n");

    const kit = await toolbarFor({
      projectDir: "/p",
      browser: attach,
      toolbar: { script },
    });

    expect(kit?.script).toBe("console.log('toolbar');\n");
    expect(kit?.bridge.answer).toBeTypeOf("function");
  });

  it("fails at once when its script is not there, before anything opens", async () => {
    await expect(
      toolbarFor({
        projectDir: "/p",
        browser: attach,
        toolbar: { script: join(folder, "missing.js") },
      })
    ).rejects.toThrow(/ENOENT/);
  });
});

const attach: RecorderOptions["browser"] = {
  attach: { cdpEndpoint: "http://127.0.0.1:9222" },
};
