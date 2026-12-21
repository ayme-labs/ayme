import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";

// The user's home folder, which a test that needs one sets: os.homedir()
// ignores a HOME set in a worker thread, where Stryker runs the tests.
const home = vi.hoisted(() => ({ folder: undefined as string | undefined }));
vi.mock("node:os", async (actual) => ({
  ...(await actual<typeof import("node:os")>()),
  homedir: () => {
    if (home.folder === undefined) throw new Error("no home folder set");
    return home.folder;
  },
}));

// ps and /proc, which a test can fake: how macOS and Linux tell whether a
// process runs.
const system = vi.hoisted(() => ({
  ps: undefined as
    | ((
        args: readonly string[],
        env: NodeJS.ProcessEnv,
        options: { readonly stdio?: unknown }
      ) => string)
    | undefined,
  proc: undefined as ((path: string) => string) | undefined,
  /** A folder whose listing fails as one ayme may write but not list. */
  unlistable: undefined as string | undefined,
  /** How often it was listed: a command that lists it again and again
   * loops, and is given the folder's files after a few times so that it
   * ends. */
  listed: 0,
  spawned: 0,
}));
vi.mock("node:child_process", async (actual) => {
  const real = await actual<typeof import("node:child_process")>();
  return {
    ...real,
    execFileSync: ((
      file: string,
      args: readonly string[],
      options: import("node:child_process").ExecFileSyncOptions & {
        readonly env: NodeJS.ProcessEnv;
      }
    ) =>
      system.ps && file === "/bin/ps"
        ? system.ps(args, options.env, options)
        : real.execFileSync(file, args, options)) as typeof real.execFileSync,
    spawn: ((...args: Parameters<typeof real.spawn>) => {
      system.spawned++;
      return real.spawn(...args);
    }) as typeof real.spawn,
  };
});
vi.mock("node:fs", async (actual) => {
  const real = await actual<typeof import("node:fs")>();
  const read = real.readFileSync as (...args: unknown[]) => unknown;
  const list = real.readdirSync as (...args: unknown[]) => unknown;
  return {
    ...real,
    readFileSync: ((path: unknown, ...rest: unknown[]) =>
      system.proc && String(path).startsWith("/proc/")
        ? system.proc(String(path))
        : read(path, ...rest)) as typeof real.readFileSync,
    readdirSync: ((path: unknown, ...rest: unknown[]) => {
      if (String(path) === system.unlistable && ++system.listed <= 20)
        throw Object.assign(
          new Error(`EACCES: permission denied, scandir '${String(path)}'`),
          { code: "EACCES" }
        );
      return list(path, ...rest);
    }) as typeof real.readdirSync,
  };
});

import { askSession, listSessions, openSession } from "./commands";
import {
  CannotTellError,
  claimRecord,
  liveRecord,
  markStarted,
  processStart,
  readClaim,
  releaseRecord,
  thisProcess,
  unusableName,
  type SessionPlace,
  type SessionRecord,
} from "./record";

// The claims of a folder's Sessions in the user's cache folder, read and
// made as the commands do. process.integration.test.ts reaches them through the
// commands; these tests look at what a claim leaves in the cache folder.

/** A folder of the test's own, removed when it ends. */
function folder(name: string): string {
  const made = realpathSync(mkdtempSync(join(tmpdir(), `ayme-${name}-`)));
  onTestFinished(() => rmSync(made, { recursive: true, force: true }));
  return made;
}

/** Runs the test as if on `platform`. */
function asOn(platform: NodeJS.Platform) {
  const real = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { ...real, value: platform });
  onTestFinished(() => void Object.defineProperty(process, "platform", real));
}

let cacheDir: string;
let place: SessionPlace;
beforeEach(() => {
  cacheDir = folder("cache");
  vi.stubEnv("AYME_CACHE_DIR", cacheDir);
  place = { projectDir: folder("project") };
});
afterEach(() => {
  vi.unstubAllEnvs();
  home.folder = undefined;
  system.ps = undefined;
  system.proc = undefined;
  system.unlistable = undefined;
  system.listed = 0;
  system.spawned = 0;
});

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

/** Claims `of` for `owner` and resolves with the claim's generation. */
function claim(of: SessionPlace, owner: Omit<SessionRecord, "name">): number {
  const claimed = claimRecord(of, owner);
  if (!("generation" in claimed)) throw new Error("the name has a Session");
  return claimed.generation;
}

/** The files of the only claim folder under `sessions`. */
function claimFiles(sessions = join(cacheDir, "sessions")) {
  const [claims, ...more] = readdirSync(sessions);
  if (claims === undefined || more.length > 0)
    throw new Error(`not one claim folder in ${sessions}`);
  const claimFolder = join(sessions, claims);
  return { folder: claimFolder, files: readdirSync(claimFolder).sort() };
}

it("a name of 64 characters can name a Session", () => {
  expect(
    unusableName({ projectDir: "", name: "n".repeat(64) })
  ).toBeUndefined();
});

it("a claim leaves its record alone in the cache folder, and clears the records and marks of the generations before it", async () => {
  const [first, second] = [await otherProcess(), await otherProcess()];
  const before = claim(place, { ...first, socket: "1.sock" });
  markStarted(place, before);
  releaseRecord(place, before);
  expect(claimFiles().files).toEqual(["1.ended", "1.json", "1.started"]);

  claim(place, { ...second, socket: "2.sock" });

  expect(claimFiles().files).toEqual(["2.json"]);
});

it("a name's claims go on past the ninth", async () => {
  const owner = await otherProcess();
  for (let generation = 1; generation < 10; generation++)
    releaseRecord(place, claim(place, { ...owner, socket: "s.sock" }));

  expect(claim(place, { ...owner, socket: "10.sock" })).toBe(10);
  expect(liveRecord(place)).toMatchObject({ socket: "10.sock" });
});

it("a record that cannot be read is no Session, and the next start claims the generation after it", async () => {
  const owner = await otherProcess();
  claim(place, { ...owner, socket: "s.sock" });
  writeFileSync(join(claimFiles().folder, "1.json"), "{");

  expect(readClaim(place)).toEqual({
    generation: 1,
    live: false,
    started: false,
  });
  expect(claim(place, { ...owner, socket: "next.sock" })).toBe(2);
});

it("a folder with no claim folder yet has no Session", () => {
  expect(readClaim(place)).toEqual({
    generation: 0,
    live: false,
    started: false,
  });
});

// Its records are there, and ayme cannot see them: as one with none, a
// start would claim a generation that is taken, again and again.
it("a claim folder that can be written but not listed is one ayme cannot tell of: a start claims nothing and starts nothing, and every command says so", async () => {
  const owner = await otherProcess();
  releaseRecord(place, claim(place, { ...owner, socket: "1.sock" }));
  const { folder: claimFolder } = claimFiles();
  system.unlistable = claimFolder;
  system.spawned = 0;
  const why = `ayme cannot tell whether a Session is open in ${place.projectDir}: its record folder ${claimFolder} could not be read: EACCES: permission denied, scandir '${claimFolder}'`;

  expect(() => claimRecord(place, { ...owner, socket: "2.sock" })).toThrow(
    new CannotTellError(
      `its record folder ${claimFolder} could not be read: EACCES: permission denied, scandir '${claimFolder}'`
    )
  );
  expect(
    await openSession({
      ...place,
      request: { open: { headed: false } },
      processCommand: ["-e", "process.exit(9)"],
    })
  ).toEqual({ ok: false, text: why });
  expect(await askSession(place, { stop: {} })).toEqual({
    ok: false,
    text: why,
  });
  expect(listSessions(place.projectDir)).toEqual({ ok: false, text: why });
  expect(system.spawned).toBe(0);
  expect(system.listed).toBeLessThan(20);
});

it("a cache folder whose sessions folder can be written but not listed is one ayme cannot tell of: list says so, rather than listing none", async () => {
  expect(listSessions(place.projectDir)).toMatchObject({
    ok: true,
    data: { sessions: [] },
  });
  const owner = await otherProcess();
  claim(place, { ...owner, socket: "s.sock" });
  const sessions = join(cacheDir, "sessions");
  system.unlistable = sessions;

  expect(listSessions(place.projectDir)).toEqual({
    ok: false,
    text: `ayme cannot tell whether a Session is open in ${place.projectDir}: the folder of Sessions' records ${sessions} could not be read: EACCES: permission denied, scandir '${sessions}'`,
  });
});

/** ps's failure as execFileSync throws it, having printed `stderr`. */
const psExit = (stderr: string) =>
  Object.assign(new Error("Command failed: /bin/ps"), {
    status: 1,
    stdout: "",
    stderr,
  });

/** Runs the test as on macOS, with `ps` in place of /bin/ps: it is given
 * ps's arguments and environment, and returns what ps prints or throws as
 * ps fails. */
function onMacWithPs(ps: NonNullable<(typeof system)["ps"]>) {
  asOn("darwin");
  system.ps = ps;
}

/** The pid a fake ps is asked about. */
const pidOf = (args: readonly string[]) => args.at(-1)!;

it("on macOS, a process's start is what /bin/ps prints of it in the C locale and UTC; a zombie, or a pid ps finds nothing of, is no process", () => {
  const asked: unknown[] = [];
  onMacWithPs((args, env, { stdio }) => {
    asked.push({ args, LC_ALL: env.LC_ALL, TZ: env.TZ, stdio });
    if (pidOf(args) === "3") throw psExit("");
    return pidOf(args) === "1"
      ? "Ss   Sun Dec  6 09:14:42 2026\n"
      : "Z+   Sun Dec 13 19:14:42 2026\n";
  });

  expect([1, 2, 3].map((pid) => processStart(pid))).toEqual([
    "Sun Dec 6 09:14:42 2026",
    undefined,
    undefined,
  ]);
  expect(asked[0]).toEqual({
    args: ["-o", "stat=", "-o", "lstart=", "-p", "1"],
    LC_ALL: "C",
    TZ: "UTC",
    // Its output, and why it failed when it does.
    stdio: ["ignore", "pipe", "pipe"],
  });
});

it("when ps cannot run, or exits saying why, ayme cannot tell whether a process runs", () => {
  onMacWithPs((args) => {
    throw pidOf(args) === "1"
      ? psExit("ps: sysctl: Operation not permitted\n")
      : Object.assign(new Error("spawnSync /bin/ps ENOENT"), {
          code: "ENOENT",
          status: null,
        });
  });

  expect(() => processStart(1)).toThrow(CannotTellError);
  expect(() => processStart(1)).toThrow(
    "/bin/ps failed: ps: sysctl: Operation not permitted"
  );
  expect(() => processStart(2)).toThrow(
    "/bin/ps failed: spawnSync /bin/ps ENOENT"
  );
});

it("a record of this process is not made without its start", () => {
  onMacWithPs(() => "");

  expect(() => thisProcess()).toThrow(
    new CannotTellError("the system does not know this process.")
  );
});

it("a record of this version is live only for the start it names; one of ayme 0.4.0 also for that start as ps prints it in the command's own locale and time zone", () => {
  // A process that ps prints as started at 10:00 in UTC, and at 11:00 in
  // the command's time zone.
  onMacWithPs(
    (_, env) => `Ss   Sun Dec 13 ${env.TZ === "UTC" ? "10" : "11"}:00:00 2026`
  );
  vi.stubEnv("TZ", "Europe/Vienna");
  const atEleven = { pid: 42, since: "Sun Dec 13 11:00:00 2026" };
  // This version's record of a process that started at 11:00 in UTC,
  // whose pid the process started an hour earlier now has.
  claim(place, { ...atEleven, socket: "s.sock" });

  expect(readClaim(place)).toMatchObject({ live: false });

  writeFileSync(
    join(claimFiles().folder, "1.json"),
    JSON.stringify({ name: "default", ...atEleven, socket: "s.sock" })
  );

  expect(readClaim(place)).toMatchObject({ live: true });

  writeFileSync(
    join(claimFiles().folder, "1.json"),
    JSON.stringify({
      name: "default",
      pid: 42,
      since: "Sun Dec 13 12:00:00 2026",
      socket: "s.sock",
    })
  );

  expect(readClaim(place)).toMatchObject({ live: false });
});

it.each([
  // ps fails for a pid that is no number.
  { pid: "not a number", since: "Sun Dec 13 10:00:00 2026" },
  // A start the record does not name would match a process ps finds
  // nothing of when it looks again.
  { pid: 42 },
])(
  "a record that does not name its process by a pid and a start is no Session, and the next start claims the generation after it: $pid",
  (written) => {
    vi.stubEnv("LC_ALL", "en_US.UTF-8");
    onMacWithPs((args, env) => {
      if (!/^\d+$/.test(pidOf(args)))
        throw psExit(`ps: Invalid process id: ${pidOf(args)}\n`);
      // It ended between the two looks.
      if (env.LC_ALL !== "C") throw psExit("");
      return "Ss   Sun Dec 13 10:00:00 2026";
    });
    const owner = { pid: 42, since: "Sun Dec 13 10:00:00 2026" };
    claim(place, { ...owner, socket: "s.sock" });
    writeFileSync(
      join(claimFiles().folder, "1.json"),
      JSON.stringify({ name: "default", ...written, socket: "s.sock" })
    );

    expect(readClaim(place)).toMatchObject({ live: false });
    expect(claim(place, { ...owner, socket: "next.sock" })).toBe(2);
  }
);

it("on Linux, a process whose /proc entry cannot be read is one ayme cannot tell of, and one that ended as it was read is gone", () => {
  claim(place, { pid: 42, since: "1234", socket: "s.sock" });
  asOn("linux");
  system.proc = (path) => {
    throw Object.assign(
      new Error(`EACCES: permission denied, open '${path}'`),
      { code: "EACCES" }
    );
  };

  expect(() => readClaim(place)).toThrow(
    new CannotTellError("EACCES: permission denied, open '/proc/42/stat'")
  );

  system.proc = () => {
    throw Object.assign(new Error("ESRCH: no such process, read"), {
      code: "ESRCH",
    });
  };

  expect(readClaim(place)).toMatchObject({ live: false });
});

it("a start that fails once its claim is out ends that claim, and leaves no Session", async () => {
  const [gone, owner] = [await otherProcess(), await otherProcess()];
  releaseRecord(place, claim(place, { ...gone, socket: "1.sock" }));
  // An end mark the next claim cannot clear: a folder in its place.
  const ended = join(claimFiles().folder, "1.ended");
  rmSync(ended);
  mkdirSync(join(ended, "kept"), { recursive: true });

  expect(() => claim(place, { ...owner, socket: "2.sock" })).toThrow(
    /is a directory/
  );
  expect(readClaim(place)).toMatchObject({ generation: 2, live: false });
});

// A command started by an agent often runs in another locale or time zone
// than the terminal the developer started the Session from.
it.each([
  { opened: { LC_ALL: "de_DE.UTF-8" }, asked: { LC_ALL: "C" } },
  { opened: { TZ: "Asia/Tokyo" }, asked: { TZ: "UTC" } },
])(
  "a Session started in one locale or time zone is live for a command in another: $opened against $asked",
  ({ opened, asked }) => {
    for (const [name, value] of Object.entries(opened)) vi.stubEnv(name, value);
    claim(place, { ...thisProcess(), socket: "s.sock" });

    for (const [name, value] of Object.entries(asked)) vi.stubEnv(name, value);

    expect(liveRecord(place)).toBeDefined();
  }
);

it.runIf(process.platform === "darwin")(
  "a Session that ayme 0.4.0 started, whose record has its start as ps printed it in that command's locale and time zone, is live for a command in the same ones",
  async () => {
    vi.stubEnv("LC_ALL", "de_DE.UTF-8");
    vi.stubEnv("TZ", "Asia/Tokyo");
    const owner = await otherProcess();
    // As ayme 0.4.0 read it.
    const since = execFileSync("ps", ["-o", "lstart=", "-p", `${owner.pid}`], {
      encoding: "utf8",
    })
      .trim()
      .split(/\s+/)
      .join(" ");
    expect(since).not.toBe(owner.since);
    claim(place, { ...owner, socket: "s.sock" });
    writeFileSync(
      join(claimFiles().folder, "1.json"),
      JSON.stringify({
        name: "default",
        pid: owner.pid,
        since,
        socket: "s.sock",
      })
    );

    expect(liveRecord(place)).toMatchObject({ pid: owner.pid });
  }
);

it("the marks of a Session's start and end are the user's alone", async () => {
  const owner = await otherProcess();
  const generation = claim(place, { ...owner, socket: "s.sock" });
  markStarted(place, generation);
  releaseRecord(place, generation);
  const { folder: claimFolder } = claimFiles();
  const mode = (file: string) => statSync(join(claimFolder, file)).mode & 0o777;

  expect(mode("1.started")).toBe(0o600);
  expect(mode("1.ended")).toBe(0o600);
});

it("list shows the folder's Sessions in the order of their names, whatever order they started in", async () => {
  const owner = await otherProcess();
  for (const name of ["D", "c", "B", "a"])
    claim({ ...place, name }, { ...owner, socket: `${name}.sock` });

  expect(listSessions(place.projectDir)).toMatchObject({
    data: {
      sessions: ["a", "B", "c", "D"].map((name) => ({ name })),
    },
  });
});

/** Runs the test as if on `platform`, in a home folder of its own, with no
 * cache folder set for ayme: the home folder is returned. */
function onPlatform(platform: NodeJS.Platform): string {
  home.folder = folder("home");
  vi.stubEnv("AYME_CACHE_DIR", undefined);
  vi.stubEnv("XDG_CACHE_HOME", undefined);
  asOn(platform);
  return home.folder;
}

it("without AYME_CACHE_DIR, a Session's claims are in the user's cache folder on macOS", () => {
  const homeFolder = onPlatform("darwin");

  claim(place, { pid: 1, since: "then", socket: "s.sock" });

  expect(
    claimFiles(join(homeFolder, "Library", "Caches", "ayme", "sessions")).files
  ).toEqual(["1.json"]);
});

it("without AYME_CACHE_DIR, a Session's claims are in XDG_CACHE_HOME elsewhere, or in ~/.cache without it", () => {
  const homeFolder = onPlatform("linux");
  const xdg = folder("xdg");

  claim(place, { pid: 1, since: "then", socket: "s.sock" });
  vi.stubEnv("XDG_CACHE_HOME", xdg);
  claim(place, { pid: 1, since: "then", socket: "s.sock" });

  expect(
    claimFiles(join(homeFolder, ".cache", "ayme", "sessions")).files
  ).toEqual(["1.json"]);
  expect(claimFiles(join(xdg, "ayme", "sessions")).files).toEqual(["1.json"]);
});

// A slim container may have no ps: on Linux, a process's start is read from
// /proc.
it.runIf(process.platform === "linux")(
  "on Linux, a process's start is known without ps",
  () => {
    system.ps = () => {
      throw new Error("no ps here");
    };

    expect(processStart(process.pid)).toEqual(expect.any(String));
  }
);

it("a process's start tells it from a process started later, as one that is given its pid would be", async () => {
  const first = await otherProcess();
  // ps tells a start to the second.
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const later = await otherProcess();

  expect(later.since).toEqual(expect.any(String));
  expect(later.since).not.toBe(first.since);
});
