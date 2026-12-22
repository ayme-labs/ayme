import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { EventEmitter, once } from "node:events";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  writeFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { Effect, Exit, Scope } from "effect";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { WebSocket } from "ws";

// ps, which a test can make fail, as it does on a system that will not say
// whether a process runs; and the processes the test spawned, which it ends.
const ps = vi.hoisted(() => ({
  failure: undefined as Error | undefined,
  spawned: [] as import("node:child_process").ChildProcess[],
}));
vi.mock("node:child_process", async (actual) => {
  const real = await actual<typeof import("node:child_process")>();
  return {
    ...real,
    execFileSync: ((...args: Parameters<typeof real.execFileSync>) => {
      if (ps.failure && basename(args[0]) === "ps") throw ps.failure;
      return real.execFileSync(...args);
    }) as typeof real.execFileSync,
    spawn: ((...args: Parameters<typeof real.spawn>) => {
      const child = real.spawn(...args);
      ps.spawned.push(child);
      return child;
    }) as typeof real.spawn,
  };
});

// A hook a test runs once a start's claim is written, before the claim is
// sent to the process: to choose what the process does in between.
const afterClaim = vi.hoisted(() => ({
  run: undefined as ((pid: number) => void) | undefined,
}));
vi.mock("./record", async (actual) => {
  const real = await actual<typeof import("./record")>();
  return {
    ...real,
    claimRecord: ((...args: Parameters<typeof real.claimRecord>) => {
      const claim = real.claimRecord(...args);
      afterClaim.run?.(args[1].pid);
      return claim;
    }) as typeof real.claimRecord,
  };
});

import { scriptedBrowser } from "../../../testing";
import type { SessionBrowserRequest } from "../../session/application";
import { serveProcess, serveSession, type Opener } from "./background";
import {
  askCall,
  askSession,
  listSessions,
  openSession,
  PARAMS_FILE_LIMIT_BYTES,
} from "./commands";
import {
  claimAfter,
  claimRecord,
  liveRecord,
  markStarted,
  privateFolder,
  processStart,
  readClaim,
  releaseRecord,
  thisProcess,
  type SessionPlace,
  type SessionRecord,
} from "./record";
import type { SessionAnswer } from "../../session/domain";
import { send } from "./wire";

/** A folder of the test's own, removed when it ends. */
function folder(name: string): string {
  const made = realpathSync(mkdtempSync(join(tmpdir(), `ayme-${name}-`)));
  onTestFinished(() => rmSync(made, { recursive: true, force: true }));
  return made;
}

let cacheDir: string;
let projectDir: string;
/** The folder's Session of the default name. */
let place: SessionPlace;
// However the test went: a process it never ended would outlive it.
afterEach(() => {
  for (const child of ps.spawned.splice(0))
    if (child.exitCode === null && child.signalCode === null) child.kill();
});
beforeEach(() => {
  cacheDir = folder("cache");
  vi.stubEnv("AYME_CACHE_DIR", cacheDir);
  projectDir = folder("project");
  place = { projectDir };
});

/** A Session's own folder, as the starting command makes it, removed when
 * the test ends. */
function sessionFolder() {
  const made = privateFolder();
  onTestFinished(() => rmSync(made.folder, { recursive: true, force: true }));
  return made;
}

/** Serves a Session on a scripted browser in this process, as the
 * background process does, on a socket the folder's claim names, until the
 * test ends. */
async function serve({ socket = sessionFolder().socket } = {}) {
  const { layer, browser } = scriptedBrowser();
  const scope = Effect.runSync(Scope.make());
  onTestFinished(() => Effect.runPromise(Scope.close(scope, Exit.void)));
  const served = await Effect.runPromise(
    serveSession({
      socket,
      request: { open: { headed: false } },
      name: "default",
    }).pipe(Effect.provide(layer), Scope.provide(scope), Effect.result)
  );
  return {
    served,
    browser,
    close: () => Effect.runPromise(Scope.close(scope, Exit.void)),
  };
}

/** Claims the folder for this process and serves its Session there; the
 * claim's Session ends with the scope. */
async function claimAndServe(claimed: SessionPlace = place) {
  const { socket } = sessionFolder();
  const claim = claimRecord(claimed, { ...thisProcess(), socket });
  if (!("generation" in claim)) throw new Error("the folder has a Session");
  const serving = await serve({ socket });
  return {
    ...serving,
    close: async () => {
      await serving.close();
      releaseRecord(claimed, claim.generation);
    },
  };
}

/** Another process, as the owner of a claim: it runs until it is ended or
 * the test ends. */
async function otherProcess(): Promise<
  Omit<SessionRecord, "socket" | "name"> & { end(): Promise<void> }
> {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1e9)"], {
    stdio: "ignore",
  });
  await once(child, "spawn");
  onTestFinished(() => void child.kill());
  const pid = child.pid!;
  return {
    pid,
    since: processStart(pid)!,
    end: async () => {
      child.kill();
      await once(child, "exit");
    },
  };
}

/** A claim of the folder whose process is gone. */
async function goneSession() {
  const gone = await otherProcess();
  claimRecord(place, { ...gone, socket: "gone.sock" });
  await gone.end();
}

/** Makes ps fail with `failure` until the test ends, on macOS, where a
 * process's start is read from ps. */
function psFails(failure: Error) {
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
  ps.failure = failure;
  onTestFinished(() => {
    Object.defineProperty(process, "platform", platform);
    ps.failure = undefined;
  });
}

/** Script of a Session's process that waits for its claim, longer than a
 * test runs. */
const WAITS = "setTimeout(() => {}, 10_000);";

/** The Session's processes that the test's starts spawned. */
const sessionProcesses = () =>
  ps.spawned.filter(({ spawnargs }) =>
    spawnargs.includes("--enable-source-maps")
  );

/** The signal that ended `child`, once it ended. */
async function endOf(child: ChildProcess): Promise<NodeJS.Signals | null> {
  if (child.exitCode === null && child.signalCode === null)
    await once(child, "exit");
  return child.signalCode;
}

/** Whether `promise` is still pending after `ms`. */
async function pendingAfter(
  promise: Promise<unknown>,
  ms: number
): Promise<boolean> {
  let settled = false;
  void promise.then(() => (settled = true));
  await new Promise((resolve) => setTimeout(resolve, ms));
  return !settled;
}

it("a command in a folder with no Session says so", async () => {
  expect(await askSession(place, { stop: {} })).toEqual({
    ok: false,
    text: `No Session is open in ${projectDir}. Start one with ayme -s=default open.`,
  });
});

it("a command whose name no open Session has says so, and names the Sessions that are open", async () => {
  const holder = await otherProcess();
  claimRecord({ projectDir, name: "two" }, { ...holder, socket: "2.sock" });
  claimRecord({ projectDir, name: "one" }, { ...holder, socket: "1.sock" });

  expect(await askSession(place, { stop: {} })).toEqual({
    ok: false,
    text: `No Session named default is open in ${projectDir}. The Sessions open there are named: one, two. Start one with ayme -s=default open.`,
  });
  expect(
    await askSession({ projectDir, name: "three" }, { stop: {} })
  ).toMatchObject({
    text: expect.stringMatching(
      /^No Session named three is open in .*\. The Sessions open there are named: one, two\. Start one with ayme -s=three open\.$/
    ),
  });
});

it("a command reaches the Session of its folder, and once the Session ends its folder has none", async () => {
  const { served, close } = await claimAndServe();
  if (served._tag !== "Success") throw served.failure;

  expect(await askSession(place, { stop: {} })).toEqual({
    ok: true,
    text: "The Session ended and its browser was closed.",
  });
  await Effect.runPromise(served.success.ended);
  await close();

  expect(await askSession(place, { stop: {} })).toMatchObject({
    ok: false,
    text: expect.stringContaining("No Session is open"),
  });
});

/** A Session whose Runs wait until the test ends them, and the Runs that
 * started. */
async function servingHeldRuns() {
  const { socket } = sessionFolder();
  const { served, browser } = await serve({ socket });
  if (served._tag !== "Success") throw served.failure;
  await Effect.runPromise(served.success.started);
  let endRuns = () => {};
  const ended = new Promise<void>((resolve) => (endRuns = resolve));
  browser.answerRuns(() => ended.then(() => ({ settled: true })));
  return {
    call: (tool: string) => send(socket, { call: { tool, input: {} } }),
    /** The command `ayme call` of `tool`, whose process can be killed. */
    killableCall: async (tool: string) => {
      const connection = createConnection(socket);
      await once(connection, "connect");
      connection.write(`${JSON.stringify({ call: { tool, input: {} } })}\n`);
      return {
        kill: async () => {
          // Its request, then its connection's end, reach the Session before
          // the answer to a command sent later does.
          await send(socket, { inspector: { window: {} } });
          connection.destroy();
          await send(socket, { inspector: { window: {} } });
        },
      };
    },
    /** Ends the Run under way, and each later one as it starts. */
    endRuns: () => endRuns(),
    started: () => browser.runs.map(({ tool }) => tool),
  };
}

it("a command killed while it waits behind another Run never starts its action", async () => {
  const { call, killableCall, endRuns, started } = await servingHeldRuns();
  const busy = call("Shop.slow");
  await vi.waitFor(() => expect(started()).toEqual(["Shop.slow"]));
  const waiting = await killableCall("Shop.order");

  await waiting.kill();
  endRuns();
  expect(await busy).toMatchObject({ ok: true });
  expect(await call("Shop.readHeading")).toMatchObject({ ok: true });

  expect(started()).toEqual(["Shop.slow", "Shop.readHeading"]);
});

it("a command killed once its action started leaves the action to end, and the next Run waits for it", async () => {
  const { call, killableCall, endRuns, started } = await servingHeldRuns();
  const ordering = await killableCall("Shop.order");
  await vi.waitFor(() => expect(started()).toEqual(["Shop.order"]));

  await ordering.kill();
  const next = call("Shop.readHeading");
  expect(await pendingAfter(next, 50)).toBe(true);
  expect(started()).toEqual(["Shop.order"]);
  endRuns();

  expect(await next).toMatchObject({ ok: true });
  expect(started()).toEqual(["Shop.order", "Shop.readHeading"]);
});

it("a start in a folder whose Session runs is refused, also when another process holds it", async () => {
  const holder = await otherProcess();
  claimRecord(place, { ...holder, socket: "held.sock" });

  expect(claimRecord(place, { ...thisProcess(), socket: "mine.sock" })).toEqual(
    {
      holder: {
        name: "default",
        pid: holder.pid,
        since: holder.since,
        socket: "held.sock",
        format: 1,
      },
    }
  );
});

it("opening a Session in a folder that has one is refused before any process starts", async () => {
  const { served } = await claimAndServe();
  if (served._tag !== "Success") throw served.failure;

  const answer = await openSession({
    projectDir,
    request: { open: { headed: false } },
    // A process that would fail otherwise.
    processCommand: ["-e", "console.log('started'); process.exit(9)"],
  });

  expect(answer).toEqual({
    ok: false,
    text: `A Session is already open in ${projectDir}, in process ${process.pid}. End it with ayme -s=default close first.`,
  });
});

it("two starts that read a folder whose Session is gone at the same moment do not both claim it", async () => {
  await goneSession();
  const [first, second] = [await otherProcess(), await otherProcess()];

  const seenByFirst = readClaim(place);
  const seenBySecond = readClaim(place);
  expect(seenBySecond.live).toBe(false);

  expect(
    claimAfter(place, seenByFirst, { ...first, socket: "first.sock" })
  ).toBeDefined();
  expect(
    claimAfter(place, seenBySecond, { ...second, socket: "second.sock" })
  ).toBeUndefined();
  expect(liveRecord(place)).toMatchObject({ pid: first.pid });
});

it("a start that read the folder before later Sessions started and ended takes it from none of them", async () => {
  await goneSession();
  const [late, first, next] = [
    await otherProcess(),
    await otherProcess(),
    await otherProcess(),
  ];
  const seenLate = readClaim(place);

  const claimed = claimRecord(place, { ...first, socket: "first.sock" });
  if (!("generation" in claimed)) throw new Error("not claimed");
  releaseRecord(place, claimed.generation);
  claimRecord(place, { ...next, socket: "next.sock" });

  expect(
    claimAfter(place, seenLate, { ...late, socket: "late.sock" })
  ).toBeUndefined();
  expect(liveRecord(place)).toMatchObject({ pid: next.pid });
});

it("a record whose process id now belongs to another process is no Session", async () => {
  claimRecord(place, {
    pid: process.pid,
    since: "Sat Jan  1 00:00:00 2000",
    socket: "reused.sock",
  });

  expect(liveRecord(place)).toBeUndefined();
  expect(await askSession(place, { stop: {} })).toMatchObject({
    ok: false,
    text: expect.stringContaining("No Session is open"),
  });
});

it("when ps cannot run, a command cannot tell whether the Session's process runs: it says so, and a start starts nothing", async () => {
  const holder = await otherProcess();
  claimRecord(place, { ...holder, socket: "held.sock" });
  psFails(
    Object.assign(new Error("spawnSync /bin/ps ENOENT"), {
      code: "ENOENT",
      status: null,
    })
  );
  const why = `ayme cannot tell whether a Session is open in ${projectDir}: /bin/ps failed: spawnSync /bin/ps ENOENT`;

  expect(
    await openSession({
      projectDir,
      request: { open: { headed: false } },
      processCommand: ["-e", "process.exit(9)"],
    })
  ).toEqual({ ok: false, text: why });
  expect(await askSession(place, { stop: {} })).toEqual({
    ok: false,
    text: why,
  });
  expect(listSessions(projectDir)).toEqual({ ok: false, text: why });
  expect(sessionProcesses()).toEqual([]);
});

it("a start whose process ps finds already gone claims nothing, and is answered by the process's exit", async () => {
  psFails(
    Object.assign(new Error("Command failed: /bin/ps"), {
      status: 1,
      stdout: "",
      stderr: "",
    })
  );

  const answer = await openSession({
    projectDir,
    request: { open: { headed: false } },
    processCommand: [
      "-e",
      "console.log('gone'); setTimeout(() => process.exit(1), 300)",
    ],
  });

  expect(answer).toEqual({ ok: false, text: "gone" });
  expect(readClaim(place)).toMatchObject({ generation: 0 });
});

it("a start whose process ps says nothing of, as when it fails, ends that process and says why, rather than waiting for it", async () => {
  psFails(
    Object.assign(new Error("Command failed: /bin/ps"), {
      status: 1,
      stdout: "",
      stderr: "ps: sysctl: Operation not permitted\n",
    })
  );

  const answer = await openSession({
    projectDir,
    request: { open: { headed: false } },
    processCommand: ["-e", WAITS],
  });

  expect(answer).toEqual({
    ok: false,
    text: `ayme cannot tell whether a Session is open in ${projectDir}: /bin/ps failed: ps: sysctl: Operation not permitted`,
  });
  expect(readClaim(place)).toMatchObject({ generation: 0 });
  expect(await endOf(sessionProcesses()[0]!)).toBe("SIGTERM");
});

it("a start whose claim cannot be written is answered with why, and ends the process it started", async () => {
  // A cache "folder" that is a file: every write under it fails, as one on
  // a read-only or full disk does.
  const cache = join(folder("unwritable"), "cache");
  writeFileSync(cache, "");
  vi.stubEnv("AYME_CACHE_DIR", cache);
  const uncaught: unknown[] = [];
  const onUncaught = (error: unknown) => uncaught.push(error);
  process.prependListener("uncaughtException", onUncaught);
  onTestFinished(() => void process.off("uncaughtException", onUncaught));

  const answer = await openSession({
    projectDir,
    request: { open: { headed: false } },
    processCommand: [
      "-e",
      `${WAITS} process.once("message", () => process.exit(0));`,
    ],
  });

  expect(uncaught).toEqual([]);
  expect(answer).toEqual({
    ok: false,
    text: expect.stringMatching(
      /^ayme could not write the Session's record in .*\/cache\/sessions, so the Session did not start: ENOTDIR: not a directory/
    ),
  });
  expect(await endOf(sessionProcesses()[0]!)).toBe("SIGTERM");
});

it("a record whose process ended but was never reaped, as in a container without an init process, is no Session", async () => {
  // `sleep 0.3` outlives the shell, which becomes `sleep 60` and never
  // waits for it: once it ends, it stays as a zombie until `sleep 60` ends.
  const parent = spawn("sh", ["-c", "sleep 0.3 & echo $!; exec sleep 60"], {
    stdio: ["ignore", "pipe", "ignore"],
  });
  onTestFinished(() => void parent.kill());
  const [printed] = (await once(parent.stdout!, "data")) as [Buffer];
  const pid = Number(printed.toString());
  claimRecord(place, { pid, since: processStart(pid)!, socket: "z.sock" });

  await vi.waitFor(() => expect(liveRecord(place)).toBeUndefined());
});

it("a command sent while the Session's process starts, before it listens, waits for the start", async () => {
  const { socket } = sessionFolder();
  const claimed = claimRecord(place, { ...thisProcess(), socket });
  if (!("generation" in claimed)) throw new Error("not claimed");

  // Not a stop, which would end this process if the command took the Session
  // for one that cannot be reached.
  const answer = askSession(place, { tools: {} });
  expect(await pendingAfter(answer, 100)).toBe(true);
  await serve({ socket });
  // As the process does once it listens: the command may find the mark
  // before it tries the socket again.
  markStarted(place, claimed.generation);

  expect(await answer).toMatchObject({ ok: true });
});

it("a command waiting for a start stays with the claim it found: when another start of the name replaces it, the command is answered about the first, and the replacement goes on", async () => {
  const first = await otherProcess();
  const claimed = claimRecord(place, {
    ...first,
    socket: sessionFolder().socket,
  });
  if (!("generation" in claimed)) throw new Error("not claimed");
  const answer = askSession(place, { stop: {} });
  expect(await pendingAfter(answer, 100)).toBe(true);

  // The first start ends before it listens, and a second claims the name
  // at once.
  releaseRecord(place, claimed.generation);
  const { socket } = sessionFolder();
  claimRecord(place, { ...thisProcess(), socket });
  await serve({ socket });

  expect(await answer).toEqual({
    ok: false,
    text: `The Session in process ${first.pid} ended before it answered.`,
  });
  expect(await askSession(place, { tools: {} })).toMatchObject({ ok: true });
});

it("the start is answered by its process over the IPC channel, in full, however soon the process ends", async () => {
  const text = `${"Your Page Objects did not build. ".repeat(3000)}End.`;

  const answer = await openSession({
    projectDir,
    request: { open: { headed: false } },
    processCommand: [
      "-e",
      `process.once("message", () => process.send(${JSON.stringify({ ok: false, text })}, () => process.exit(1)))`,
    ],
  });

  expect(answer).toEqual({ ok: false, text });
});

it("the process starts with source maps on, so the stacks of the project's built Page Objects name its source", async () => {
  const answer = await openSession({
    projectDir,
    request: { open: { headed: false } },
    processCommand: [
      "-e",
      'process.once("message", () => process.send({ ok: false, text: String(process.sourceMapsEnabled) }, () => process.exit(1)))',
    ],
  });

  expect(answer).toEqual({ ok: false, text: "true" });
});

it("a process that ends before it answers is answered with what it printed", async () => {
  const answer = await openSession({
    projectDir,
    request: { open: { headed: false } },
    processCommand: [
      "-e",
      "console.error('Cannot find module ayme'); process.exit(1)",
    ],
  });

  expect(answer).toEqual({ ok: false, text: "Cannot find module ayme" });
});

/** Holds each start, once its claim is written and before the claim is sent
 * to its process, until its process is gone or `released` says so, as a
 * parent that stalls there does. The hold blocks the thread, so ending with
 * the process keeps a broken one from hanging the test past its timeout. */
function holdOnceClaimed(released: () => boolean = () => false) {
  afterClaim.run = (pid) => {
    while (processStart(pid) !== undefined && !released())
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
  };
  onTestFinished(() => void (afterClaim.run = undefined));
}

it("a process that ends after its claim is written, before it is sent the claim, is answered by its end", async () => {
  holdOnceClaimed();
  // Waits so that the process still runs when its start is read.
  const ends = "setTimeout(() => process.exit(1), 300)";

  const answers = [
    await openSession({
      projectDir,
      request: { open: { headed: false } },
      processCommand: ["-e", ends],
    }),
    await openSession({
      projectDir,
      request: { open: { headed: false } },
      processCommand: [
        "-e",
        `console.error('Cannot find module ayme'); ${ends}`,
      ],
    }),
  ];

  expect(answers).toEqual([
    {
      ok: false,
      text: "The Session's process ended before the Session started.",
    },
    { ok: false, text: "Cannot find module ayme" },
  ]);
});

it("a process that closes its IPC channel after its claim is written, and goes on, is ended and answered so", async () => {
  const closed = join(folder("closed"), "closed");
  holdOnceClaimed(() => existsSync(closed));

  const answer = await openSession({
    projectDir,
    request: { open: { headed: false } },
    processCommand: [
      "-e",
      // Written on the event, which Node emits once the channel is closed:
      // disconnect() returns before that, while the claim can still be sent.
      `process.once("disconnect", () => require("node:fs").writeFileSync(${JSON.stringify(closed)}, "")); process.disconnect(); ${WAITS}`,
    ],
  });

  expect(answer).toEqual({
    ok: false,
    text: "The Session's process ended before the Session started.",
  });
  expect(await endOf(sessionProcesses()[0]!)).toBe("SIGTERM");
});

it("a process that cannot spawn is answered with why", async () => {
  const node = process.execPath;
  const missing = join(projectDir, "node");
  process.execPath = missing;
  onTestFinished(() => void (process.execPath = node));

  const answer = await openSession({
    projectDir,
    request: { open: { headed: false } },
    processCommand: ["-e", WAITS],
  });

  expect(answer).toEqual({
    ok: false,
    text: `The Session's process could not start: spawn ${missing} ENOENT`,
  });
});

it("a socket path of the most bytes a local socket's path has is listened on", async () => {
  const { served: refused } = await serve({
    socket: join(folder("socket"), `${"long".repeat(30)}.sock`),
  });
  if (refused._tag !== "Failure") throw new Error("listened");
  const most = Number(/at most (\d+) bytes/.exec(refused.failure.message)![1]);
  const parent = folder("socket");
  const socket = join(
    parent,
    // The rest of the path, after the folder and its separator.
    "s".repeat(most - Buffer.byteLength(parent) - 1)
  );
  expect(Buffer.byteLength(socket)).toBe(most);

  const { served } = await serve({ socket });

  expect(served._tag).toBe("Success");
});

it("a Session served without the Inspector's script serves no Inspector window", async () => {
  const { served } = await claimAndServe();
  if (served._tag !== "Success") throw served.failure;

  expect(await askSession(place, { inspector: { window: {} } })).toEqual({
    ok: false,
    text: "This Session serves no Inspector window.",
  });
});

it("a socket path too long for a local socket fails the start with why", async () => {
  const { served } = await serve({
    socket: join(folder("socket"), `${"long".repeat(30)}.sock`),
  });

  expect(served).toMatchObject({
    _tag: "Failure",
    failure: {
      message: expect.stringMatching(
        /^ayme cannot listen at .*: a local socket's path has at most \d+ bytes\. Set TMPDIR to a shorter folder\.$/
      ),
    },
  });
});

it("a socket that cannot be listened on fails the start with why", async () => {
  const { served } = await serve({
    socket: join(folder("socket"), "missing", "s.sock"),
  });

  expect(served).toMatchObject({
    _tag: "Failure",
    failure: {
      message: expect.stringContaining("ayme could not listen at"),
    },
  });
});

it("only the user can reach a Session: its socket's folder, its claim and its record are theirs alone", async () => {
  const { socket, log } = sessionFolder();
  claimRecord(place, { ...thisProcess(), socket });
  const [claims] = readdirSync(join(cacheDir, "sessions"));
  const claimFolder = join(cacheDir, "sessions", claims!);
  const mode = (path: string) => statSync(path).mode & 0o777;

  expect(mode(dirname(socket))).toBe(0o700);
  expect(dirname(log)).toBe(dirname(socket));
  expect(mode(claimFolder)).toBe(0o700);
  expect(mode(join(claimFolder, "1.json"))).toBe(0o600);
});

it("a request the Session does not know is answered so, and the Session goes on", async () => {
  const { served } = await claimAndServe();
  if (served._tag !== "Success") throw served.failure;
  const { socket } = liveRecord(place)!;

  for (const request of [{ nope: {} }, "not a request"])
    expect(await send(socket, request as never)).toEqual({
      ok: false,
      text: "ayme does not know this request. Update ayme, or run ayme --help.",
    });

  expect(await askSession(place, { stop: {} })).toMatchObject({
    ok: true,
  });
});

it("a call reaches the Session with the tool's input as --params gives it: JSON, a file of the folder, or none", async () => {
  const { served, browser } = await claimAndServe();
  if (served._tag !== "Success") throw served.failure;
  writeFileSync(
    join(projectDir, "add.json"),
    '{"id":"po1","args":{"item":"Milk"}}'
  );

  for (const params of ['{"id":"po1"}', "@add.json", undefined])
    expect(await askCall(place, "Basket.add", params)).toMatchObject({
      ok: true,
    });

  expect(browser.runs).toEqual([
    { tool: "Basket.add", input: { id: "po1" } },
    { tool: "Basket.add", input: { id: "po1", args: { item: "Milk" } } },
    { tool: "Basket.add", input: {} },
  ]);
});

it("--params that is not JSON, or names a file that cannot be read, is answered with why and starts no Run", async () => {
  const { served, browser } = await claimAndServe();
  if (served._tag !== "Success") throw served.failure;

  expect(await askCall(place, "Basket.add", "{id: po1}")).toEqual({
    ok: false,
    text: expect.stringMatching(
      /^--params is not JSON: .+\. Give the tool's input as one JSON object, as ayme -s=default tools prints its parameters\.$/
    ),
  });
  expect(await askCall(place, "Basket.add", "@missing.json")).toEqual({
    ok: false,
    text: expect.stringMatching(
      /^--params @missing\.json names a file ayme cannot read: ENOENT.*\.$/
    ),
  });
  expect(browser.runs).toEqual([]);
});

it("--params @<file> reads only a regular file up to its size limit, and refuses a named pipe or a larger file at once with why", async () => {
  const { served, browser } = await claimAndServe();
  if (served._tag !== "Success") throw served.failure;
  // Nothing ever writes to the pipe: reading it would block for ever.
  execFileSync("mkfifo", [join(projectDir, "pipe")]);
  writeFileSync(
    join(projectDir, "large.json"),
    `"${"x".repeat(PARAMS_FILE_LIMIT_BYTES)}"`
  );

  expect(await askCall(place, "Basket.add", "@pipe")).toEqual({
    ok: false,
    text: "--params @pipe names something that is not a regular file. Give a file of JSON.",
  });
  expect(await askCall(place, "Basket.add", "@large.json")).toEqual({
    ok: false,
    text: "--params @large.json names a file larger than 1 MB, the most ayme reads for a tool's input.",
  });
  expect(browser.runs).toEqual([]);
});

it("a command whose answer cannot be turned into text is answered with why, and the Session goes on", async () => {
  const { served, browser } = await claimAndServe();
  if (served._tag !== "Success") throw served.failure;
  // A value a Page Object returned, which throws when it is written out.
  const result = Object.defineProperty({}, "toJSON", {
    value: () => {
      throw new Error("This value cannot be written.");
    },
  });
  browser.answerRuns(async () => ({ settled: true, result }));

  expect(await askCall(place, "Basket.add", undefined)).toEqual({
    ok: false,
    text: "ayme could not write the answer to this command: This value cannot be written.",
  });
  expect(await askSession(place, { stop: {} })).toMatchObject({ ok: true });
});

it("Sessions of different names run side by side in one folder, and a command reaches the one it names", async () => {
  const review = { projectDir, name: "review" };
  const first = await claimAndServe();
  const second = await claimAndServe(review);
  if (first.served._tag !== "Success" || second.served._tag !== "Success")
    throw new Error("not served");

  expect(await askSession(review, { stop: {} })).toMatchObject({ ok: true });
  expect(await Effect.runPromise(second.served.success.ended)).toBe("stopped");
  await second.close();

  expect(await askSession(review, { stop: {} })).toEqual({
    ok: false,
    text: `No Session named review is open in ${projectDir}. The Sessions open there are named: default. Start one with ayme -s=review open.`,
  });
  expect(liveRecord(place)).toMatchObject({ pid: process.pid });
});

it("the default name is the Session's name when none is given", async () => {
  const { served } = await claimAndServe({ projectDir, name: "default" });
  if (served._tag !== "Success") throw served.failure;

  expect(await askSession({ projectDir }, { stop: {} })).toMatchObject({
    ok: true,
  });
});

it("opening a Session of a name in use is refused, naming it", async () => {
  const review = { projectDir, name: "review" };
  const { served } = await claimAndServe(review);
  if (served._tag !== "Success") throw served.failure;

  expect(
    await openSession({
      ...review,
      request: { open: { headed: false } },
      processCommand: ["-e", "process.exit(9)"],
    })
  ).toEqual({
    ok: false,
    text: `A Session named review is already open in ${projectDir}, in process ${process.pid}. End it with ayme -s=review close first.`,
  });
});

/** A Session's process that starts as soon as it is told its claim, and
 * then runs until the test ends. */
const startsAtOnce = [
  "-e",
  'process.once("message", () => process.send({ ok: true, text: "started" }, () => process.disconnect())); setInterval(() => {}, 1e9)',
];

it("two starts of one name at the same moment: one starts and the other is refused", async () => {
  const review = { projectDir, name: "review" };
  const start = () =>
    openSession({
      ...review,
      request: { open: { headed: false } },
      processCommand: startsAtOnce,
    });

  const answers = await Promise.all([start(), start()]);

  expect(answers).toEqual(
    expect.arrayContaining([
      { ok: true, text: "started" },
      {
        ok: false,
        text: expect.stringMatching(
          /^A Session named review is already open in .*, in process \d+\. End it with ayme -s=review close first\.$/
        ),
      },
    ])
  );
});

it("two starts of different names at the same moment both start", async () => {
  const start = (name: string) =>
    openSession({
      projectDir,
      name,
      request: { open: { headed: false } },
      processCommand: startsAtOnce,
    });

  const answers = await Promise.all([start("one"), start("two")]);

  expect(answers).toEqual([
    { ok: true, text: "started" },
    { ok: true, text: "started" },
  ]);
});

/** Claims `of` for `owner`, as a start that succeeded. */
function startedSession(
  of: SessionPlace,
  owner: Omit<SessionRecord, "name">
): void {
  const claim = claimRecord(of, owner);
  if (!("generation" in claim)) throw new Error("the folder has a Session");
  markStarted(of, claim.generation);
}

it("list shows the live Sessions of the folder by name, and none of another folder's or one that ended", async () => {
  const holder = await otherProcess();
  const gone = await otherProcess();
  startedSession(place, { ...holder, socket: "default.sock" });
  startedSession(
    { projectDir, name: "review" },
    { ...holder, socket: "r.sock" }
  );
  claimRecord({ projectDir, name: "old" }, { ...gone, socket: "old.sock" });
  claimRecord(
    { projectDir: folder("other"), name: "elsewhere" },
    { ...holder, socket: "e.sock" }
  );
  await gone.end();

  expect(listSessions(projectDir)).toEqual({
    ok: true,
    text: [
      `Sessions in ${projectDir}:`,
      `default, in process ${holder.pid}`,
      `review, in process ${holder.pid}`,
    ].join("\n"),
    data: {
      sessions: [
        { name: "default", pid: holder.pid, starting: false },
        { name: "review", pid: holder.pid, starting: false },
      ],
    },
  });
});

it("list shows a Session whose start is still under way as starting", async () => {
  const holder = await otherProcess();
  claimRecord(place, { ...holder, socket: "default.sock" });

  expect(listSessions(projectDir)).toEqual({
    ok: true,
    text: [
      `Sessions in ${projectDir}:`,
      `default, in process ${holder.pid}, starting`,
    ].join("\n"),
    data: {
      sessions: [{ name: "default", pid: holder.pid, starting: true }],
    },
  });
});

it("list in a folder with no Session says so, and is no failure", () => {
  expect(listSessions(projectDir)).toEqual({
    ok: true,
    text: `No Session is open in ${projectDir}.`,
    data: { sessions: [] },
  });
});

it("names that differ only in case are two Sessions, also on a file system that ignores case", async () => {
  const [upper, lower] = [await otherProcess(), await otherProcess()];
  claimRecord({ projectDir, name: "Work" }, { ...upper, socket: "W.sock" });

  expect(
    claimRecord({ projectDir, name: "work" }, { ...lower, socket: "w.sock" })
  ).toMatchObject({ generation: 1 });
  expect(liveRecord({ projectDir, name: "Work" })).toMatchObject({
    pid: upper.pid,
  });
  expect(liveRecord({ projectDir, name: "work" })).toMatchObject({
    pid: lower.pid,
  });
});

it("a session name of up to 64 characters is used, and a longer one is refused", async () => {
  const longest = "n".repeat(64);
  const holder = await otherProcess();
  claimRecord({ projectDir, name: longest }, { ...holder, socket: "n.sock" });
  expect(liveRecord({ projectDir, name: longest })).toMatchObject({
    name: longest,
  });

  expect(
    await askSession({ projectDir, name: `${longest}n` }, { stop: {} })
  ).toEqual({
    ok: false,
    text: `"${longest}n" cannot name a Session: a name has at most 64 characters.`,
  });
});

it.each(["", "two words", "../up", "a/b"])(
  "a session name ayme cannot use is refused: %j",
  async (name) => {
    const why = {
      ok: false,
      text: `${JSON.stringify(name)} cannot name a Session: a name has letters, digits, ".", "_" and "-" only.`,
    };
    expect(await askSession({ projectDir, name }, { stop: {} })).toEqual(why);
    expect(
      await openSession({
        projectDir,
        name,
        request: { open: { headed: false } },
        processCommand: ["-e", "process.exit(9)"],
      })
    ).toEqual(why);
  }
);

/** The command that starts a Session's process, as the process sees it
 * over its IPC channel: the test sends the claim, and goes away, by hand.
 * `told` resolves with the answer to the start, and `listedWhenTold` with
 * what ayme list showed at that moment. */
function scriptedOpener() {
  const channel = new EventEmitter();
  let tellStart!: (answer: SessionAnswer) => void;
  const told = new Promise<SessionAnswer>((resolve) => (tellStart = resolve));
  let listed: SessionAnswer | undefined;
  const opener = Object.assign(channel, {
    connected: true,
    send: (answer: SessionAnswer, done: () => void) => {
      listed = listSessions(projectDir);
      tellStart(answer);
      done();
      return true;
    },
    disconnect: () => {
      opener.connected = false;
      channel.emit("disconnect");
    },
  });
  return {
    opener: opener as unknown as Opener,
    told,
    listedWhenTold: () => listed,
    claim: (generation: number) =>
      channel.emit("message", { claimed: generation }),
    goAway: () => opener.disconnect(),
    connected: () => opener.connected,
  };
}

/** Claims the folder for this process, as the opening command does, and
 * runs the Session's process on a scripted browser in this process. */
function runProcess(
  opener: Opener,
  {
    socket = sessionFolder().socket,
    held,
  }: { socket?: string; held?: true } = {}
) {
  const claim = claimRecord(place, { ...thisProcess(), socket });
  if (!("generation" in claim)) throw new Error("the folder has a Session");
  const { layer, browser } = scriptedBrowser(held ? { held } : {});
  const exitCode = serveProcess(
    { projectDir, socket, request: { open: { headed: false } } },
    opener,
    layer
  );
  return { generation: claim.generation, exitCode, browser };
}

it("a start whose opening command goes away right after sending the claim ends, and leaves no browser and no Session", async () => {
  const { opener, claim, goAway, told } = scriptedOpener();
  const { generation, exitCode, browser } = runProcess(opener);

  // Before the process watches for its opener going away.
  claim(generation);
  goAway();

  expect(await exitCode).toBe(1);
  // The start ends before or after it asked for a browser: none is held.
  expect(browser.asked.length === 0 || browser.released).toBe(true);
  expect(browser.hostedWith).toEqual([]);
  expect(liveRecord(place)).toBeUndefined();
  // Nobody is there to tell.
  expect(await pendingAfter(told, 0)).toBe(true);
});

it("a process whose opening command went away before the process looked for its claim ends, and asks for no browser", async () => {
  const { opener, goAway } = scriptedOpener();
  goAway();

  const { exitCode, browser } = runProcess(opener);

  expect(await exitCode).toBe(1);
  expect(browser.asked).toEqual([]);
});

it("a process whose opening command goes away before sending the claim ends, and asks for no browser", async () => {
  const { opener, goAway } = scriptedOpener();
  const { exitCode, browser } = runProcess(opener);

  goAway();

  expect(await exitCode).toBe(1);
  expect(browser.asked).toEqual([]);
});

it("a start whose opening command goes away while the browser opens ends, and leaves no Session", async () => {
  const { opener, claim, told, goAway } = scriptedOpener();
  const { generation, exitCode, browser } = runProcess(opener, {
    held: true,
  });
  claim(generation);
  await browser.until(() => browser.asked.length === 1);

  goAway();

  expect(await exitCode).toBe(1);
  expect(liveRecord(place)).toBeUndefined();
  expect(await pendingAfter(told, 0)).toBe(true);
});

it("a start that fails is told why, and its Session shows as starting until then", async () => {
  const { opener, claim, told, listedWhenTold } = scriptedOpener();
  const { generation, exitCode, browser } = runProcess(opener, {
    held: true,
  });
  claim(generation);
  await browser.until(() => browser.asked.length === 1);

  browser.failOpen("No Chromium here.");

  expect(await told).toMatchObject({
    ok: false,
    text: expect.stringContaining("No Chromium here."),
  });
  expect(listedWhenTold()).toMatchObject({
    data: { sessions: [{ name: "default", starting: true }] },
  });
  expect(await exitCode).toBe(1);
  expect(liveRecord(place)).toBeUndefined();
});

it("a process that cannot serve its Session tells its opening command why", async () => {
  const { opener, claim, told } = scriptedOpener();
  const { generation, exitCode } = runProcess(opener, {
    socket: join(folder("socket"), `${"long".repeat(30)}.sock`),
  });

  claim(generation);

  expect(await told).toEqual({
    ok: false,
    text: expect.stringMatching(/^ayme cannot listen at /),
  });
  expect(await exitCode).toBe(1);
});

it.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)(
  "%s ends a Session's process as a stop does",
  async (signal) => {
    const { opener, claim, told } = scriptedOpener();
    const { generation, exitCode, browser } = runProcess(opener);
    claim(generation);
    expect(await told).toMatchObject({ ok: true });

    // As the system tells it, to the process's own listeners.
    process.emit(signal);

    expect(await exitCode).toBe(0);
    expect(browser.released).toBe(true);
    expect(liveRecord(place)).toBeUndefined();
  }
);

it("a Session's process marks its claim started before it answers the start, lets its opening command go, and serves the Session until it ends", async () => {
  const { opener, claim, told, listedWhenTold, connected } = scriptedOpener();
  const { generation, exitCode } = runProcess(opener);

  claim(generation);

  expect(await told).toMatchObject({ ok: true });
  expect(connected()).toBe(false);
  expect(listedWhenTold()).toMatchObject({
    data: {
      sessions: [{ name: "default", pid: process.pid, starting: false }],
    },
  });
  expect(await askSession(place, { stop: {} })).toMatchObject({ ok: true });
  expect(await exitCode).toBe(0);
  expect(liveRecord(place)).toBeUndefined();
});

/** Runs a started Session's process on a scripted browser, on the browser
 * `request` asks for, with an Inspector window whose client stopped
 * reading, as on a laptop that went to sleep: the end of the process waits
 * up to a second for that window to let go. */
async function slowToEndProcess(request: SessionBrowserRequest) {
  const { opener, claim, told } = scriptedOpener();
  const { socket } = sessionFolder();
  const claimed = claimRecord(place, { ...thisProcess(), socket });
  if (!("generation" in claimed)) throw new Error("the folder has a Session");
  const script = join(folder("script"), "inspector.mjs");
  writeFileSync(script, "/* the Inspector */");
  const exitCode = serveProcess(
    { projectDir, socket, request, inspectorScript: script },
    opener,
    scriptedBrowser().layer
  );
  claim(claimed.generation);
  expect(await told).toMatchObject({ ok: true });
  const app = await askSession(place, { inspector: { agentApp: {} } });
  const window = new WebSocket((app.data as { socket: string }).socket);
  onTestFinished(() => window.terminate());
  await once(window, "open");
  (window as unknown as { _socket: Socket })._socket.pause();
  return { generation: claimed.generation, exitCode, socket };
}

/** The files of the claims of `place`'s Session. */
const claimFiles = () =>
  readdirSync(join(cacheDir, "sessions")).flatMap((name) =>
    readdirSync(join(cacheDir, "sessions", name))
  );

it("ayme open right after ayme close is answered starts, while the closed Session's process still ends, and that end leaves the new claim alone and removes the Session's own folder", async () => {
  const { generation, exitCode, socket } = await slowToEndProcess({
    open: { headed: false },
  });

  expect(await askSession(place, { stop: {} })).toMatchObject({ ok: true });
  expect(listSessions(projectDir)).toMatchObject({ data: { sessions: [] } });
  expect(await pendingAfter(exitCode, 0)).toBe(true);
  expect(
    await openSession({
      projectDir,
      request: { open: { headed: false } },
      processCommand: [
        "-e",
        `process.once("message", () => process.send({ ok: true, text: "started" }, () => process.disconnect()));
        setTimeout(() => {}, 10_000);`,
      ],
    })
  ).toEqual({ ok: true, text: "started" });

  expect(await exitCode).toBe(0);
  const newer = liveRecord(place);
  expect(newer).toMatchObject({ generation: generation + 1 });
  expect(newer!.pid).not.toBe(process.pid);
  expect(claimFiles()).not.toContain(`${generation}.ended`);
  expect(existsSync(dirname(socket))).toBe(false);
});

it("a Session whose name cannot be freed at its end, as when its project folder moved away, still answers the stop and its process ends", async () => {
  const { opener, claim, told } = scriptedOpener();
  const socket = sessionFolder().socket;
  const { generation, exitCode } = runProcess(opener, { socket });
  claim(generation);
  expect(await told).toMatchObject({ ok: true });
  const moved = `${projectDir}-moved`;
  renameSync(projectDir, moved);
  onTestFinished(() => renameSync(moved, projectDir));

  // Over the socket: a command finds no claim without the project folder.
  expect(await send(socket, { stop: {} })).toEqual({
    ok: true,
    text: "The Session ended and its browser was closed.",
  });
  // It fails as before, when the end frees the name a second time.
  await expect(exitCode).rejects.toThrow(/ENOENT/);
});

it("a Session whose own folder the system cleaned ends cleanly at SIGTERM, as ayme close sends it when it cannot reach the Session", async () => {
  const { opener, claim, told } = scriptedOpener();
  const socket = sessionFolder().socket;
  const { generation, exitCode } = runProcess(opener, { socket });
  claim(generation);
  expect(await told).toMatchObject({ ok: true });
  rmSync(dirname(socket), { recursive: true, force: true });

  process.emit("SIGTERM");

  expect(await exitCode).toBe(0);
  expect(liveRecord(place)).toBeUndefined();
});

it("ayme detach frees the Session's name before it is answered, while its process still ends", async () => {
  const { exitCode } = await slowToEndProcess({
    join: { cdp: "http://127.0.0.1:9333" },
  });

  expect(await askSession(place, { detach: {} })).toMatchObject({ ok: true });

  expect(liveRecord(place)).toBeUndefined();
  expect(await pendingAfter(exitCode, 0)).toBe(true);
  expect(await exitCode).toBe(0);
});

it.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)(
  "%s sent again while a Session's process ends, as by a second ayme close, is the same stop, not Node's default, which would cut the end short",
  async (signal) => {
    const handled = process.listenerCount(signal);
    const { exitCode } = await slowToEndProcess({ open: { headed: false } });

    process.emit(signal);

    expect(process.listenerCount(signal)).toBe(handled + 1);
    process.emit(signal);
    expect(await exitCode).toBe(0);
    expect(process.listenerCount(signal)).toBe(handled);
  }
);

it("--tab names the Tab a call runs on; without it a call runs on the most recently active Tab", async () => {
  const { served, browser } = await claimAndServe();
  if (served._tag !== "Success") throw served.failure;
  const other = browser.openTab("http://127.0.0.1:5173/other");

  for (const tab of ["about:blank", undefined])
    expect(
      await askCall(place, "Basket.add", undefined, tab),
      tab
    ).toMatchObject({ ok: true });

  expect(browser.runs).toEqual([{ tool: "Basket.add", input: {} }]);
  expect(other.runs).toEqual([{ tool: "Basket.add", input: {} }]);
});

it("--params @<file> reads a file of exactly its size limit", async () => {
  const { served, browser } = await claimAndServe();
  if (served._tag !== "Success") throw served.failure;
  const json = `{"a":"${"x".repeat(PARAMS_FILE_LIMIT_BYTES - 8)}"}`;
  expect(Buffer.byteLength(json)).toBe(PARAMS_FILE_LIMIT_BYTES);
  writeFileSync(join(projectDir, "limit.json"), json);

  expect(await askCall(place, "Basket.add", "@limit.json")).toMatchObject({
    ok: true,
  });
  expect(browser.runs).toEqual([
    { tool: "Basket.add", input: JSON.parse(json) },
  ]);
});

/** How many files this process has open. */
const openFiles = () => readdirSync("/dev/fd").length;

it("a command leaves no file open: --params it refuses, and a start that fails", async () => {
  execFileSync("mkfifo", [join(projectDir, "pipe")]);
  writeFileSync(
    join(projectDir, "large.json"),
    `"${"x".repeat(PARAMS_FILE_LIMIT_BYTES)}"`
  );
  const before = openFiles();

  for (let time = 0; time < 10; time++) {
    for (const params of ["@pipe", "@large.json"])
      expect(await askCall(place, "Basket.add", params)).toMatchObject({
        ok: false,
      });
    expect(
      await openSession({
        projectDir,
        request: { open: { headed: false } },
        processCommand: ["-e", "process.exit(1)"],
      })
    ).toMatchObject({ ok: false });
  }

  expect(openFiles()).toBeLessThan(before + 5);
});

it("a command that finds the socket of a Session not yet started but nobody listening on it waits, as for a start not listening yet", async () => {
  const socket = await socketNotListenedOn();
  const owner = await otherProcess();
  const claimed = claimRecord(place, { ...owner, socket });
  if (!("generation" in claimed)) throw new Error("not claimed");

  const answer = askSession(place, { stop: {} });
  expect(await pendingAfter(answer, 100)).toBe(true);
  releaseRecord(place, claimed.generation);

  expect(await answer).toEqual({
    ok: false,
    text: `The Session in process ${owner.pid} ended before it answered.`,
  });
});

/** A socket file nobody listens on, as a process that listened and was
 * killed leaves it. */
async function socketNotListenedOn(): Promise<string> {
  const { socket } = sessionFolder();
  const listener = spawn(process.execPath, [
    "-e",
    `require("node:net").createServer().listen(${JSON.stringify(socket)}, () => process.kill(process.pid, "SIGKILL"))`,
  ]);
  await once(listener, "exit");
  expect(existsSync(socket)).toBe(true);
  return socket;
}

/** Another process, which runs until the test ends, as a started Session
 * on `socket`. */
async function startedProcess(socket: string): Promise<ChildProcess> {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1e9)"], {
    stdio: "ignore",
  });
  await once(child, "spawn");
  onTestFinished(() => void child.kill());
  startedSession(place, {
    pid: child.pid!,
    since: processStart(child.pid!)!,
    socket,
  });
  return child;
}

it.each([
  // As when the system cleaned the temporary folder the socket is in.
  ["is gone", () => Promise.resolve(sessionFolder().socket)],
  ["is not listened on", socketNotListenedOn],
])(
  "a command to a started Session whose socket %s answers at once that it cannot be reached, and names ayme close",
  async (_, socketOf) => {
    const socket = await socketOf();
    const child = await startedProcess(socket);
    const kill = vi.spyOn(process, "kill");
    onTestFinished(() => kill.mockRestore());

    expect(await askSession(place, { tools: {} })).toEqual({
      ok: false,
      text: `The Session in process ${child.pid} cannot be reached at its socket ${socket}. End it with ayme -s=default close.`,
    });
    // Not `child.exitCode`: it stays null when a signal ends the process.
    expect(kill).not.toHaveBeenCalledWith(child.pid, "SIGTERM");
  }
);

it("ayme close ends a started Session that cannot be reached with SIGTERM, and its name is free once its process ends", async () => {
  const child = await startedProcess(sessionFolder().socket);

  expect(await askSession(place, { stop: {} })).toEqual({
    ok: true,
    text: `The Session in process ${child.pid} could not be reached at its socket, so ayme sent its process SIGTERM.`,
  });
  expect(await endOf(child)).toBe("SIGTERM");
  expect(liveRecord(place)).toBeUndefined();
});

it("a command whose Session's process answers with something that is no answer says so", async () => {
  const { socket } = sessionFolder();
  const server = createServer((connection) =>
    connection.end("not an answer\n")
  );
  await new Promise<void>((resolve) => server.listen(socket, resolve));
  onTestFinished(() => void server.close());
  claimRecord(place, { ...thisProcess(), socket });

  expect(await askSession(place, { stop: {} })).toEqual({
    ok: false,
    text: `The Session's process (${process.pid}) did not answer: it answered with something that is no answer`,
  });
});

it("a process that ends before it answers, having printed nothing, is answered so", async () => {
  expect(
    await openSession({
      projectDir,
      request: { open: { headed: false } },
      processCommand: ["-e", "process.exit(1)"],
    })
  ).toEqual({
    ok: false,
    text: "The Session's process ended before the Session started.",
  });
});

it("a Session's process is told its place, its socket and its claim, and runs in a process group of its own, which the terminal's Ctrl+C does not reach", async () => {
  const review = { projectDir, name: "review" };

  const answer = await openSession({
    ...review,
    request: { open: { headed: true } },
    processCommand: [
      "-e",
      `process.once("message", (told) => {
        let leads = true;
        try { process.kill(-process.pid, 0); } catch { leads = false; }
        const text = JSON.stringify({ given: JSON.parse(process.argv.at(-1)), told, leads });
        process.send({ ok: true, text }, () => process.disconnect());
      });
      setInterval(() => {}, 1e9);`,
    ],
  });

  if (!answer.ok) throw new Error(answer.text);
  const { given, told, leads } = JSON.parse(answer.text) as {
    given: { socket: string };
    told: unknown;
    leads: boolean;
  };
  expect(given).toEqual({
    projectDir,
    name: "review",
    request: { open: { headed: true } },
    socket: liveRecord(review)!.socket,
  });
  expect(existsSync(dirname(given.socket))).toBe(true);
  expect(told).toEqual({ claimed: 1 });
  expect(leads).toBe(true);
});

it("a start that fails removes the Session's own folder", async () => {
  const answer = await openSession({
    projectDir,
    request: { open: { headed: false } },
    processCommand: [
      "-e",
      "console.log(JSON.parse(process.argv.at(-1)).socket); process.exit(1)",
    ],
  });

  expect(answer.ok).toBe(false);
  expect(answer.text).toMatch(/session\.sock$/);
  expect(existsSync(dirname(answer.text))).toBe(false);
});

it("a start that its process says failed is answered once the process ended, and the name is free from then on", async () => {
  const answer = await openSession({
    projectDir,
    request: { open: { headed: false } },
    processCommand: [
      "-e",
      'process.once("message", () => process.send({ ok: false, text: "No browser." }, () => setTimeout(() => process.exit(1), 200)))',
    ],
  });

  expect(answer).toEqual({ ok: false, text: "No browser." });
  expect(liveRecord(place)).toBeUndefined();
});

it("once a start succeeded, the command lets the Session's process go", async () => {
  const answer = await openSession({
    projectDir,
    request: { open: { headed: false } },
    processCommand: [
      "-e",
      `process.once("message", () => process.send({ ok: true, text: "started" }));
      process.once("disconnect", () => require("node:fs").writeFileSync("let go", ""));
      setInterval(() => {}, 1e9);`,
    ],
  });

  expect(answer).toEqual({ ok: true, text: "started" });
  await vi.waitFor(() =>
    expect(existsSync(join(projectDir, "let go"))).toBe(true)
  );
});

it("a start refused by the claim it lost ends the process it started", async () => {
  const review = { projectDir, name: "review" };
  // Each process ends by itself in time, whatever the test does.
  const start = () =>
    openSession({
      ...review,
      request: { open: { headed: false } },
      processCommand: [
        "-e",
        `process.once("message", () => process.send({ ok: true, text: "started" }, () => process.disconnect()));
        setTimeout(() => {}, 10_000);`,
      ],
    });

  const answers = await Promise.all([start(), start()]);

  expect(answers.filter(({ ok }) => ok)).toHaveLength(1);
  const winner = liveRecord(review)!.pid;
  const [loser, ...others] = sessionProcesses().filter(
    ({ pid }) => pid !== winner
  );
  expect(others).toEqual([]);
  expect(await endOf(loser!)).toBe("SIGTERM");
});
