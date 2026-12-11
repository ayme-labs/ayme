import { existsSync, realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runTraceTool, snapshotPositions } from "./traceTool";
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

// The tool is run through Playwright's own command line: here, a stand-in
// `cli.js` that does what a test gives it and writes down how it was run.
describe("running Playwright's command line", () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "ayme-recorder-cli-"));
  });
  afterEach(() => rm(folder, { recursive: true }));

  /** A stand-in `cli.js` that writes its arguments and its folder to
   * `ran.json`, then runs `then`. */
  async function cliThat(then: string) {
    const cli = join(folder, "cli.js");
    await writeFile(
      cli,
      `const fs = require("node:fs");
fs.writeFileSync(${JSON.stringify(join(folder, "ran.json"))}, JSON.stringify({
  args: process.argv.slice(2),
  cwd: process.cwd(),
}));
${then}\n`
    );
    return cli;
  }
  const ran = async () =>
    JSON.parse(await readFile(join(folder, "ran.json"), "utf8")) as {
      args: string[];
      cwd: string;
    };

  it("gives a trace tool's run its exit code and what it printed", async () => {
    const cli = await cliThat(
      `process.stdout.write("listed"); process.stderr.write("warned"); process.exit(3);`
    );

    expect(await runTraceTool(cli, ["actions"], folder)).toEqual({
      code: 3,
      stdout: "listed",
      stderr: "warned",
    });
    expect((await ran()).args).toEqual(["trace", "actions"]);
  });

  it("gives a trace tool's run that ends well the code 0 and what it printed, run in the folder it is given", async () => {
    const cli = await cliThat(`process.stdout.write("listed");`);

    expect(await runTraceTool(cli, ["actions"], folder)).toEqual({
      code: 0,
      stdout: "listed",
      stderr: "",
    });
    // The folder as the stand-in sees it, which may be a symlinked one.
    expect((await ran()).cwd).toContain(folder.split("/").pop()!);
  });

  it("gives a trace tool's run that a signal ended the exit code 1", async () => {
    const cli = await cliThat(`process.kill(process.pid, "SIGTERM");`);

    expect((await runTraceTool(cli, ["actions"], folder)).code).toBe(1);
  });
});

// The positions as the engine asks for them: the tool opens the trace, lists
// its actions and closes it, as a stand-in `cli.js` plays it here, writing
// down each run.
describe("the positions of a trace's snapshots, from the trace tool", () => {
  let folder: string;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "ayme-recorder-tool-"));
  });
  afterEach(() => rm(folder, { recursive: true }));

  /** A stand-in trace tool that lists `actions` when asked to, and fails at
   * the commands in `failing`, after what it printed. */
  async function tool(failing: readonly string[] = []) {
    const cli = join(folder, "cli.js");
    await writeFile(
      cli,
      `const fs = require("node:fs");
const [, command] = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(join(folder, "runs.jsonl"))}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }) + "\\n");
if (command === "actions") process.stdout.write(${JSON.stringify(actions)});
if (${JSON.stringify(failing)}.includes(command)) process.exit(1);
`
    );
    return cli;
  }
  const runs = async () =>
    (await readFile(join(folder, "runs.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { args: string[]; cwd: string });

  it("opens the trace, lists its actions and closes it, in one folder of its own that is gone after", async () => {
    const cli = await tool();

    expect(await snapshotPositions(cli, "/traces/trace.zip", ids)).toEqual({
      snapshot_1: "4",
      snapshot_2: "7",
    });
    const all = await runs();
    expect(all.map(({ args }) => args)).toEqual([
      ["trace", "open", "/traces/trace.zip"],
      ["trace", "actions"],
      ["trace", "close"],
    ]);
    // The tool keeps what it opened per folder: one for these three runs.
    expect(new Set(all.map(({ cwd }) => cwd)).size).toBe(1);
    expect(all[0]!.cwd).not.toContain(folder.split("/").pop()!);
    // Inside the system's temporary folder, as the tool sees it.
    expect(dirname(all[0]!.cwd)).toBe(realpathSync(tmpdir()));
    expect(existsSync(all[0]!.cwd)).toBe(false);
  });

  it("gives none, and still closes the tool's folder, when the tool cannot open the trace", async () => {
    const cli = await tool(["open"]);

    expect(await snapshotPositions(cli, "/traces/trace.zip", ids)).toEqual({});
    const all = await runs();
    expect(all.map(({ args }) => args[1])).toEqual(["open", "close"]);
    expect(existsSync(all[0]!.cwd)).toBe(false);
  });

  it("gives none, and still closes the tool's folder, when the tool fails to list the actions, whatever it printed", async () => {
    const cli = await tool(["actions"]);

    expect(await snapshotPositions(cli, "/traces/trace.zip", ids)).toEqual({});
    expect((await runs()).map(({ args }) => args[1])).toEqual([
      "open",
      "actions",
      "close",
    ]);
  });
});
