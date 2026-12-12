import { execFileSync, spawn } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { runAyme, type AymeRun } from "@ayme-dev/cli/testing";

// A Session of the built `ayme` command in a project of this fixture, for
// the Playwright suite and the e2e suite alike: both run in Node and reach
// the Session through its commands.

/** The fixture's project: its `ayme/` folder holds the fixture app's Page
 * Objects, which the tests' Session runs. */
export const APP_PROJECT = fileURLToPath(new URL("..", import.meta.url));

/** The dogfood project: its `ayme/` folder holds the Inspector's own Page
 * Object, which a Session runs on another Session's Inspector window. */
export const DOGFOOD_PROJECT = fileURLToPath(
  new URL("../dogfood", import.meta.url)
);

/** How long a test waits for a Run to end: each action of a fixture Page
 * Object Tool may wait the Session's action timeout, 5 s, and a loaded
 * machine stretches a Run that takes under a second to several. */
export const RUN_LIMIT = 15_000;

/** A Page Object Tool as `ayme tools --json` lists it. */
export type LiveTool = {
  name: string;
  /** The text an agent reads, if the tool says anything beyond its name. */
  description?: string;
  parameters: unknown;
  /** Whether a call can run it now; when not, `reason` says why. */
  available: boolean;
  reason?: string;
  destructive?: true;
};

/** What `ayme call --json` answers for a Run that ended: whether the page
 * settled, and what the action returned. */
export type CallAnswer = { settled: boolean; result?: unknown };

/** The processes whose command line names `text`. On Linux they are read
 * from /proc, which also leaves out a zombie: CI's container has no init
 * process to reap an orphan, such as a Session's process. */
function processesNaming(text: string): number[] {
  if (process.platform === "linux")
    return readdirSync("/proc").flatMap((name) => {
      try {
        return /^\d+$/.test(name) &&
          readFileSync(`/proc/${name}/cmdline`, "utf8").includes(text)
          ? [Number(name)]
          : [];
      } catch {
        return [];
      }
    });
  return execFileSync("ps", ["-ax", "-o", "pid=,command="], {
    encoding: "utf8",
  })
    .split("\n")
    .filter((line) => line.includes(text))
    .map((line) => Number.parseInt(line, 10));
}

const signal = (pids: number[], name: NodeJS.Signals) => {
  for (const pid of pids)
    try {
      process.kill(pid, name);
    } catch {
      // Already gone.
    }
};

/**
 * What `endWhenGone` runs, as plain JavaScript: the tests' TypeScript is
 * compiled, which renames what it imports, so this cannot be a function's
 * source. It finds processes as `processesNaming` does.
 */
const WATCH = `
  const { execFileSync } = require("node:child_process");
  const { readdirSync, readFileSync, rmSync } = require("node:fs");
  const [parent, folder] = process.argv.slice(1);
  const naming = () =>
    process.platform === "linux"
      ? readdirSync("/proc").filter((name) => {
          try {
            return /^\\d+$/.test(name) &&
              readFileSync("/proc/" + name + "/cmdline", "utf8").includes(folder);
          } catch {
            return false;
          }
        }).map(Number)
      : execFileSync("ps", ["-ax", "-o", "pid=,command="], { encoding: "utf8" })
          .split("\\n")
          .filter((line) => line.includes(folder))
          .map((line) => Number.parseInt(line, 10));
  setInterval(() => {
    try {
      process.kill(Number(parent), 0);
      return;
    } catch {}
    for (const pid of naming())
      if (pid !== process.pid)
        try {
          process.kill(pid, "SIGKILL");
        } catch {}
    rmSync(folder, { recursive: true, force: true });
    process.exit(0);
  }, 500);
`;

/**
 * Starts a process that ends everything naming `folder`, and removes the
 * folder, once the process `parent` is gone: a runner that is interrupted or
 * killed never reaches its own cleanup, and the Session's process and its
 * Chromium would outlive it. Its own command line names the folder, so the
 * Session's normal end, which ends every process naming it, ends it too.
 */
function endWhenGone(parent: number, folder: string) {
  spawn(process.execPath, ["-e", WATCH, String(parent), folder], {
    detached: true,
    stdio: "ignore",
  }).unref();
}

/** The address `text` names after "at", such as a Session's browser. */
const addressIn = (text: string, path = "") =>
  new RegExp(`at (http:\\/\\/127\\.0\\.0\\.1:\\d+${path})\\.`).exec(text)?.[1];

/**
 * A Session of the `ayme` command in `project`, with a temporary folder and
 * a cache folder of its own, so it never meets another run's Session. The
 * temporary folder is short, since the Session's socket lives in it, and
 * every process the Session starts names it: its own in the socket's path
 * and Chromium in its profile's.
 */
export class AymeSession {
  private constructor(
    readonly project: string,
    readonly temporary: string,
    /** The address of the Session's browser, which a test's own Playwright
     * connects to as the developer's browser automation does. */
    readonly browserAddress: string,
    /** The address of the Session's Inspector window. */
    readonly inspectorAddress: string
  ) {}

  /** Starts a Session with `ayme open` on `url`, or a blank page. It ends
   * with this process at the latest. */
  static async open(project: string, url?: string): Promise<AymeSession> {
    const temporary = realpathSync(mkdtempSync(join(tmpdir(), "ayme-ifx-")));
    endWhenGone(process.pid, temporary);
    const opened = await run(project, temporary, [
      "open",
      ...(url === undefined ? [] : [url]),
    ]);
    const browserAddress = addressIn(opened.stdout);
    if (opened.code !== 0 || browserAddress === undefined) {
      await end(project, temporary);
      throw new Error(
        `ayme open failed (${opened.code}): ${opened.stdout}${opened.stderr}`
      );
    }
    try {
      return await AymeSession.join(project, temporary, browserAddress);
    } catch (error) {
      await end(project, temporary);
      throw error;
    }
  }

  /** The Session another process started in `temporary`, such as the e2e
   * runner's for its workers. */
  static async join(
    project: string,
    temporary: string,
    browserAddress: string
  ): Promise<AymeSession> {
    const inspected = await run(project, temporary, ["inspect"]);
    const inspectorAddress = addressIn(inspected.stdout, "\\/inspector");
    if (inspectorAddress === undefined)
      throw new Error(`ayme inspect printed no address: ${inspected.stdout}`);
    return new AymeSession(
      project,
      temporary,
      browserAddress,
      inspectorAddress
    );
  }

  /** Runs an `ayme` command on this Session. */
  ayme(...args: string[]): Promise<AymeRun> {
    return run(this.project, this.temporary, args);
  }

  /** The Page Object Tools of the Session's Tab, as `ayme tools --json`
   * lists them. */
  async tools(): Promise<LiveTool[]> {
    const listed = await this.ayme("tools", "--json");
    if (listed.code !== 0)
      throw new Error(`ayme tools failed: ${listed.stdout}${listed.stderr}`);
    return (JSON.parse(listed.stdout) as { data: { tools: LiveTool[] } }).data
      .tools;
  }

  /** Runs a tool with `ayme call`, as the `ayme-command` Caller, and
   * resolves to its answer. */
  async call(tool: string, params: object = {}): Promise<CallAnswer> {
    const called = await this.ayme(
      "call",
      tool,
      "--params",
      JSON.stringify(params),
      "--json"
    );
    if (called.code !== 0)
      throw new Error(`${tool} failed: ${called.stdout}${called.stderr}`);
    return (JSON.parse(called.stdout) as { data: CallAnswer }).data;
  }

  /** The error `ayme call` prints for a call of a tool that fails or that
   * the Session refuses, with the error's name. */
  async failure(tool: string, params: object = {}): Promise<string> {
    const called = await this.ayme(
      "call",
      tool,
      "--params",
      JSON.stringify(params)
    );
    if (called.code === 0)
      throw new Error(`${tool} ran; it was expected to fail.`);
    return called.stderr.trimEnd();
  }

  /** The Page Object Id `ayme page-objects` gives the first Page Object of
   * this class, such as `Navigator`. */
  async id(className: string): Promise<string> {
    const { stdout } = await this.ayme("page-objects");
    // The class name is text, not a pattern: it may hold "$".
    const literal = className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const id = stdout.match(new RegExp(`(?:^|\\s)${literal} (po\\d+)`))?.[1];
    if (!id) throw new Error(`No ${className} in:\n${stdout}`);
    return id;
  }

  /** Ends the Session as `ayme close` does, then whatever it left. */
  close(): Promise<void> {
    return end(this.project, this.temporary);
  }
}

function run(project: string, temporary: string, args: string[]) {
  return runAyme(args, {
    cwd: project,
    env: {
      ...process.env,
      AYME_CACHE_DIR: join(temporary, "cache"),
      TMPDIR: temporary,
    },
  });
}

/** Ends the Session in `temporary` with `ayme close`, ends what is left of
 * its processes, its watcher among them, and removes the folder. */
async function end(project: string, temporary: string) {
  await run(project, temporary, ["close"]);
  signal(processesNaming(temporary), "SIGTERM");
  for (let waited = 0; waited < 5_000; waited += 100) {
    if (processesNaming(temporary).length === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  signal(processesNaming(temporary), "SIGKILL");
  rmSync(temporary, { recursive: true, force: true });
}
