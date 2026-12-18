import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, realpathSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  positionsOfSnapshots,
  runTraceTool,
  snapshotPositions,
} from "./traceTool";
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

  it("ends a trace tool's run that is still going once its signal is aborted, with the exit code 1", async () => {
    const cli = await cliThat(`setTimeout(() => {}, 60_000);`);
    const stop = new AbortController();

    const running = runTraceTool(cli, ["actions"], folder, stop.signal);
    // Aborted once the tool runs, as a recorder that ends lets go of it.
    await expect.poll(() => existsSync(join(folder, "ran.json"))).toBe(true);
    stop.abort();

    expect((await running).code).toBe(1);
  });

  it("ends the tool's whole process group once its signal is aborted: a process the tool started with its output ends too, so the run finishes", async () => {
    // The tool starts a process that holds its output open for a minute.
    const child = join(folder, "child.js");
    await writeFile(
      child,
      `require("node:fs").writeFileSync(${JSON.stringify(join(folder, "child"))}, "");
setTimeout(() => {}, 60_000);`
    );
    const cli = await cliThat(
      `require("node:child_process").spawn(process.execPath, [${JSON.stringify(child)}], { stdio: "inherit" });
setTimeout(() => {}, 60_000);`
    );
    const stop = new AbortController();

    const running = runTraceTool(cli, ["actions"], folder, stop.signal);
    await expect.poll(() => existsSync(join(folder, "child"))).toBe(true);
    stop.abort();

    const late = new Promise((resolve) => setTimeout(resolve, 3_000, "late"));
    expect(await Promise.race([running.then(({ code }) => code), late])).toBe(
      1
    );
  });

  it("ends the tool at once for a signal aborted before the run, and gives the exit code 1", async () => {
    const cli = await cliThat(`setTimeout(() => {}, 60_000);`);

    const late = new Promise((resolve) => setTimeout(resolve, 3_000, "late"));
    const running = runTraceTool(cli, ["actions"], folder, AbortSignal.abort());

    expect(await Promise.race([running.then(({ code }) => code), late])).toBe(
      1
    );
  });

  it("lets a tool that hangs go after two minutes, with the exit code 1", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const cli = await cliThat(`setTimeout(() => {}, 60_000);`);

      const running = runTraceTool(cli, ["actions"], folder);
      vi.advanceTimersByTime(120_000);

      expect((await running).code).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives a tool that cannot be started the exit code 1", async () => {
    const cli = await cliThat("");

    expect(
      (await runTraceTool(cli, ["actions"], join(folder, "missing"))).code
    ).toBe(1);
  });

  it("runs the tool where a Ctrl+C to the process that started it does not reach it, so the tool finishes (#1756)", async () => {
    const cli = await cliThat(
      `setTimeout(() => process.stdout.write("listed"), 1_000);`
    );
    // A stand-in for `ayme capture`, which catches Ctrl+C and saves on.
    const capture = join(folder, "capture.mjs");
    await writeFile(
      capture,
      `import { runTraceTool } from ${JSON.stringify(new URL("./traceTool.ts", import.meta.url).href)};
process.on("SIGINT", () => {});
const run = await runTraceTool(${JSON.stringify(cli)}, ["actions"], ${JSON.stringify(folder)});
process.stdout.write(JSON.stringify(run));
`
    );
    // In a process group of its own, as a terminal's foreground job is.
    const running = spawn(process.execPath, [capture], { detached: true });
    let printed = "";
    running.stdout.setEncoding("utf8").on("data", (part) => (printed += part));
    const closed = once(running, "close");
    await expect.poll(() => existsSync(join(folder, "ran.json"))).toBe(true);

    // The terminal sends Ctrl+C to its whole foreground group.
    process.kill(-running.pid!, "SIGINT");
    // It exits once the run is over: a timer the run left would hold it open.
    await closed;

    expect(JSON.parse(printed)).toEqual({
      code: 0,
      stdout: "listed",
      stderr: "",
    });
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

  /** A stand-in trace tool that lists `actions` when asked to, fails at
   * the commands in `failing`, after what it printed, and runs on at those
   * in `hanging`. */
  async function tool(
    failing: readonly string[] = [],
    hanging: readonly string[] = []
  ) {
    const cli = join(folder, "cli.js");
    await writeFile(
      cli,
      `const fs = require("node:fs");
const [, command] = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(join(folder, "runs.jsonl"))}, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }) + "\\n");
if (command === "actions") process.stdout.write(${JSON.stringify(actions)});
if (${JSON.stringify(failing)}.includes(command)) process.exit(1);
if (${JSON.stringify(hanging)}.includes(command)) setTimeout(() => {}, 60_000);
`
    );
    return cli;
  }
  const runs = async () =>
    (await readFile(join(folder, "runs.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { args: string[]; cwd: string });

  it("opens the trace and lists its actions, in one folder of its own that is gone after", async () => {
    const cli = await tool();

    expect(await snapshotPositions(cli, "/traces/trace.zip", ids)).toEqual({
      snapshot_1: "4",
      snapshot_2: "7",
    });
    const all = await runs();
    expect(all.map(({ args }) => args)).toEqual([
      ["trace", "open", "/traces/trace.zip"],
      ["trace", "actions"],
    ]);
    // The tool keeps what it opened per folder: one for both runs.
    expect(new Set(all.map(({ cwd }) => cwd)).size).toBe(1);
    expect(all[0]!.cwd).not.toContain(folder.split("/").pop()!);
    // Inside the system's temporary folder, as the tool sees it.
    expect(dirname(all[0]!.cwd)).toBe(realpathSync(tmpdir()));
    expect(existsSync(all[0]!.cwd)).toBe(false);
  });

  it("gives none, and still removes the tool's folder, when the tool cannot open the trace", async () => {
    const cli = await tool(["open"]);

    expect(await snapshotPositions(cli, "/traces/trace.zip", ids)).toEqual({});
    const all = await runs();
    expect(all.map(({ args }) => args[1])).toEqual(["open"]);
    expect(existsSync(all[0]!.cwd)).toBe(false);
  });

  it("gives none, and still removes the tool's folder, when the tool fails to list the actions, whatever it printed", async () => {
    const cli = await tool(["actions"]);

    expect(await snapshotPositions(cli, "/traces/trace.zip", ids)).toEqual({});
    const all = await runs();
    expect(all.map(({ args }) => args[1])).toEqual(["open", "actions"]);
    expect(existsSync(all[0]!.cwd)).toBe(false);
  });

  it("gives none, and removes the tool's folder, once its signal is aborted while the tool runs", async () => {
    const cli = await tool([], ["open"]);
    const stop = new AbortController();

    const numbering = snapshotPositions(
      cli,
      "/traces/trace.zip",
      ids,
      stop.signal
    );
    await expect.poll(() => existsSync(join(folder, "runs.jsonl"))).toBe(true);
    stop.abort();

    expect(await numbering).toEqual({});
    const all = await runs();
    expect(all.map(({ args }) => args[1])).toEqual(["open"]);
    expect(existsSync(all[0]!.cwd)).toBe(false);
  });
});
