import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { processesNaming, runAyme, type AymeRun } from "@ayme-dev/cli/testing";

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

const signal = (pids: number[], name: NodeJS.Signals) => {
  for (const pid of pids)
    try {
      process.kill(pid, name);
    } catch {
      // Already gone.
    }
};

/** Each Session's watcher, by its temporary folder, in the process that
 * started the Session. */
const watchers = new Map<string, ChildProcess>();

/**
 * Starts the watcher of the Session in `folder`, [sessionWatch.ts](sessionWatch.ts),
 * which ends what is left of the Session and removes the folder once this
 * process lets go of the IPC channel between them: by `end`, or by dying,
 * since a runner that is interrupted or killed never reaches its own
 * cleanup. The channel is unref'd, so it never holds this process open.
 */
function watch(folder: string) {
  const watcher = spawn(
    process.execPath,
    [fileURLToPath(new URL("sessionWatch.ts", import.meta.url)), folder],
    { detached: true, stdio: ["ignore", "ignore", "ignore", "ipc"] }
  );
  watcher.unref();
  watcher.channel?.unref();
  watchers.set(folder, watcher);
}

/** The address `text` names after "at", such as a Session's browser. */
const addressIn = (text: string, path = "") =>
  new RegExp(`at (http:\\/\\/127\\.0\\.0\\.1:\\d+${path})\\.`).exec(text)?.[1];

/**
 * A Session of the `ayme` command in `project`, with a temporary folder and
 * a cache folder of its own, so it never meets another run's Session. The
 * temporary folder is short, since the Session's socket lives in it, and
 * every process the Session starts names it: its own in the socket's path
 * and Chromium in its profile's. Ending every process that names it is safe
 * because nothing else does: the folder is a fresh `mkdtemp` of this run,
 * which the end removes anyway, so a process that reads a file in it, such
 * as a developer's `tail`, loses that file either way.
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
   * with this process at the latest, and at once when `cancel` aborts while
   * it starts. */
  static async open(
    project: string,
    url?: string,
    cancel?: AbortSignal
  ): Promise<AymeSession> {
    const temporary = realpathSync(mkdtempSync(join(tmpdir(), "ayme-ifx-")));
    watch(temporary);
    const opened = await run(
      project,
      temporary,
      ["open", ...(url === undefined ? [] : [url])],
      cancel
    );
    const browserAddress = addressIn(opened.stdout);
    if (cancel?.aborted) {
      await endSession(project, temporary);
      throw cancel.reason;
    }
    if (opened.code !== 0 || browserAddress === undefined) {
      await endSession(project, temporary);
      throw new Error(
        `ayme open failed (${opened.code}): ${opened.stdout}${opened.stderr}`
      );
    }
    try {
      return await AymeSession.join(project, temporary, browserAddress);
    } catch (error) {
      await endSession(project, temporary);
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
    return endSession(this.project, this.temporary);
  }
}

function run(
  project: string,
  temporary: string,
  args: string[],
  signal?: AbortSignal
) {
  return runAyme(args, {
    cwd: project,
    signal,
    env: {
      ...process.env,
      AYME_CACHE_DIR: join(temporary, "cache"),
      TMPDIR: temporary,
    },
  });
}

/** Ends the Session in `temporary` with `ayme close`, ends what is left of
 * its processes, removes the folder, and only then lets its watcher go, so
 * a runner killed on the way still leaves the watcher to finish. */
export async function endSession(project: string, temporary: string) {
  const watcher = watchers.get(temporary);
  const left = () =>
    processesNaming(temporary).filter((pid) => pid !== watcher?.pid);
  // A Session that never answers `close` is ended below all the same.
  await run(project, temporary, ["close"], AbortSignal.timeout(10_000));
  signal(left(), "SIGTERM");
  for (let waited = 0; waited < 5_000; waited += 100) {
    if (left().length === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  signal(left(), "SIGKILL");
  rmSync(temporary, { recursive: true, force: true });
  watchers.delete(temporary);
  if (watcher?.connected) watcher.disconnect();
}
