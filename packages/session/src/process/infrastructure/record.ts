// Where a Session's process says how to reach it, in a cache folder of the
// user's, as Playwright CLI keeps its session files. A project folder can
// have several Sessions, each with a name. Each start of a Session of a name
// claims the next generation of that name's records in the folder:
// a claim is the creation of a file no other claim can create, so two
// starts never both win, and a record whose Session is gone is never
// removed to make room.
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

import { commandLine } from "../../session/domain";

/** Which Session of which project folder: one name of the folder's, the
 * default name when none is given. */
export type SessionPlace = {
  readonly projectDir: string;
  readonly name?: string | undefined;
};

/** The name of a Session started or reached without one, as Playwright
 * CLI's. */
const DEFAULT_NAME = "default";

/** The name of `place`'s Session. */
export const nameOf = ({ name }: SessionPlace): string => name ?? DEFAULT_NAME;

// A name is shown in hints such as `ayme -s=<name> close`, which a shell
// must read as one word.
const USABLE_NAME = /^[\w.-]+$/;
// Its claim folder's name holds it twice over, and a file name has at most
// 255 bytes.
const LONGEST_NAME = 64;

/** Why `place`'s name cannot name a Session, if it cannot. */
export function unusableName(place: SessionPlace): string | undefined {
  const name = nameOf(place);
  if (!USABLE_NAME.test(name))
    return `${JSON.stringify(name)} cannot name a Session: a name has letters, digits, ".", "_" and "-" only.`;
  if (name.length > LONGEST_NAME)
    return `${JSON.stringify(name)} cannot name a Session: a name has at most ${LONGEST_NAME} characters.`;
  return undefined;
}

/** What the process of a Session is known by while it runs. */
export type SessionRecord = {
  /** The Session's name in its project folder. */
  readonly name: string;
  readonly pid: number;
  /** When the process started, as the system tells it: with `pid`, it
   * tells the process from a later one that was given the same pid. */
  readonly since: string;
  /** The local socket it listens on. */
  readonly socket: string;
  /** How `since` is written: {@link FORMAT} in a record of this version.
   * ayme 0.4.0 wrote none. */
  readonly format?: number;
};

/** The format of the records this version writes: on macOS, `since` is
 * the start as ps prints it in the C locale and UTC. Without it, as ayme
 * 0.4.0 wrote it, `since` is as ps printed it in the locale and time zone
 * of the command that started the Session. 0.4.0 reads the record whatever
 * fields it has beside its own. */
const FORMAT = 1;

/** The newest claim of a folder: generation 0 when there is none. */
export type Claim = {
  readonly generation: number;
  readonly record?: SessionRecord;
  readonly live: boolean;
  /** Whether its Session's start succeeded. */
  readonly started: boolean;
};

// Only the user may read or change what a Session keeps.
const PRIVATE_FOLDER = 0o700;
const PRIVATE_FILE = 0o600;

function cacheFolder(): string {
  const { AYME_CACHE_DIR, XDG_CACHE_HOME } = process.env;
  if (AYME_CACHE_DIR) return AYME_CACHE_DIR;
  if (process.platform === "darwin")
    return join(homedir(), "Library", "Caches", "ayme");
  return join(XDG_CACHE_HOME ?? join(homedir(), ".cache"), "ayme");
}

const hash = (text: string) =>
  createHash("sha1").update(text).digest("hex").slice(0, 16);

const sessionsFolder = () => join(cacheFolder(), "sessions");

/** What the claim folders of a project folder's Sessions start with: a
 * hash of the project folder's real path. */
const folderKey = (projectDir: string) => `${hash(realpathSync(projectDir))}-`;

/** The folder of the claims of a Session of a project folder, named by
 * the project folder's key and the Session's name in hexadecimal: what a
 * claim is keyed by. Hexadecimal keeps two names apart exactly, also those
 * that differ only in case on a file system that ignores it. */
const claimFolder = (place: SessionPlace) =>
  join(
    sessionsFolder(),
    folderKey(place.projectDir) + Buffer.from(nameOf(place)).toString("hex")
  );

const recordFile = (folder: string, generation: number) =>
  join(folder, `${generation}.json`);
const endedFile = (folder: string, generation: number) =>
  join(folder, `${generation}.ended`);
const startedFile = (folder: string, generation: number) =>
  join(folder, `${generation}.started`);

/** Why ayme cannot tell whether a process runs: the system would not say.
 * A command must not read that as a process that is gone, or it would start
 * a second Session beside one that runs. */
export class CannotTellError extends Error {}

/** The environment `ps` reads a start in: fixed, so that a start reads the
 * same to every command, whatever its locale and time zone. */
const FIXED_FORMAT = { LC_ALL: "C", TZ: "UTC" };

/**
 * When the process `pid` started, or undefined when there is none. A
 * process that ended but was never reaped, a zombie, is none: in a container
 * without an init process an orphan stays one for good. Throws
 * {@link CannotTellError} when the system does not say. On macOS, `ps` runs
 * in `env`.
 */
export function processStart(
  pid: number,
  env: NodeJS.ProcessEnv = { ...process.env, ...FIXED_FORMAT }
): string | undefined {
  return process.platform === "linux" ? procStart(pid) : psStart(pid, env);
}

function procStart(pid: number): string | undefined {
  let stat: string;
  try {
    stat = readFileSync(`/proc/${pid}/stat`, "utf8");
  } catch (error) {
    // ESRCH: the process ended while it was read.
    if (["ENOENT", "ESRCH"].includes((error as NodeJS.ErrnoException).code!))
      return undefined;
    throw new CannotTellError((error as Error).message);
  }
  // Counted after the name, which may hold spaces: the 3rd field is the
  // state, the 22nd the start.
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  return fields[0] === "Z" ? undefined : fields[19];
}

function psStart(pid: number, env: NodeJS.ProcessEnv): string | undefined {
  let printed: string;
  try {
    // By its path: a command run without ps on its PATH would read every
    // Session as gone.
    printed = execFileSync(
      "/bin/ps",
      ["-o", "stat=", "-o", "lstart=", "-p", String(pid)],
      { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }
    );
  } catch (error) {
    return psFailed(error);
  }
  const [state, ...started] = printed.trim().split(/\s+/);
  return state!.startsWith("Z") ? undefined : started.join(" ") || undefined;
}

/** What ps that failed with `error` says: that no process has the pid,
 * when it exits 1 having printed nothing, or else nothing ayme can tell
 * by. */
function psFailed(error: unknown): undefined {
  const { status, stdout, stderr, message } = error as Error & {
    readonly status?: number | null;
    readonly stdout?: string | null;
    readonly stderr?: string | null;
  };
  if (status === 1 && !stdout && !stderr) return undefined;
  throw new CannotTellError(`/bin/ps failed: ${stderr?.trim() || message}`);
}

/** This process, as a record names it. */
export function thisProcess(): Omit<SessionRecord, "socket" | "name"> {
  const since = processStart(process.pid);
  // A record without its start would name any process given its pid.
  if (since === undefined)
    throw new CannotTellError("the system does not know this process.");
  return { pid: process.pid, since };
}

/** Whether the process of `record` still runs. `since` is a string, as
 * {@link readRecord} reads it, so a process ps finds nothing of never
 * matches. */
function runs({ pid, since, format }: SessionRecord): boolean {
  if (processStart(pid) === since) return true;
  // A command in the locale and time zone that started a Session of ayme
  // 0.4.0 still reads its start: drop this once no released version
  // writes a record without a format.
  return format === undefined && processStart(pid, process.env) === since;
}

function readRecord(file: string): SessionRecord | undefined {
  let record: Partial<SessionRecord>;
  try {
    record = JSON.parse(readFileSync(file, "utf8")) as Partial<SessionRecord>;
  } catch {
    return undefined;
  }
  // Without its start, a record would name any process given its pid.
  return typeof record.since === "string" && Number.isInteger(record.pid)
    ? (record as SessionRecord)
    : undefined;
}

/** The names in `folder`, which `what` names in a sentence: none while it
 * does not exist. Throws {@link CannotTellError} when it cannot be listed. */
function namesIn(folder: string, what: string): string[] {
  try {
    return readdirSync(folder);
  } catch (error) {
    // ENOTDIR: a file is where a folder above it should be, so it is not.
    if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code!))
      return [];
    // Records are there unseen: read as none, a command would miss a
    // Session that runs, and a claim retry a taken generation for good.
    throw new CannotTellError(
      `${what} ${folder} could not be read: ${(error as Error).message}`
    );
  }
}

/** The generations claimed in `folder`. */
const generations = (folder: string): number[] =>
  namesIn(folder, "its record folder").flatMap((name) => {
    const found = /^(\d+)\.json$/.exec(name);
    return found ? [Number(found[1])] : [];
  });

/** The newest claim of `place`'s Session. It is live while its process
 * runs and its Session has not ended. Throws {@link CannotTellError} when
 * the system does not say whether its process runs. */
export function readClaim(place: SessionPlace): Claim {
  return readClaimIn(claimFolder(place));
}

function readClaimIn(folder: string): Claim {
  const generation = Math.max(0, ...generations(folder));
  if (generation === 0) return { generation, live: false, started: false };
  const record = readRecord(recordFile(folder, generation));
  // The end marker first: an ended claim needs no look at its process.
  const live =
    record !== undefined &&
    !existsSync(endedFile(folder, generation)) &&
    runs(record);
  const started = existsSync(startedFile(folder, generation));
  return record
    ? { generation, record, live, started }
    : { generation, live, started };
}

/** The record of `place`'s Session, while it is live. */
export function liveRecord(
  place: SessionPlace
): (SessionRecord & { readonly generation: number }) | undefined {
  const { generation, record, live } = readClaim(place);
  return live && record ? { ...record, generation } : undefined;
}

/** The records of the live Sessions of a project folder, by name, each
 * with whether its start is still under way. */
export function liveRecords(
  projectDir: string
): readonly (SessionRecord & { readonly starting: boolean })[] {
  const key = folderKey(projectDir);
  return namesIn(sessionsFolder(), "the folder of Sessions' records")
    .filter((name) => name.startsWith(key))
    .flatMap((name) => {
      const { record, live, started } = readClaimIn(
        join(sessionsFolder(), name)
      );
      return live && record ? [{ ...record, starting: !started }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Claims the generation after `seen`, a claim of the folder that is not
 * live, for `record`, and resolves with it; undefined when another claim got
 * there first. A claim made from an older read can create a generation that
 * a later claim already passed and cleared: it then finds a newer one and
 * gives its own up.
 */
export function claimAfter(
  place: SessionPlace,
  seen: Claim,
  owner: Omit<SessionRecord, "name" | "format">
): number | undefined {
  const folder = claimFolder(place);
  const record: SessionRecord = {
    name: nameOf(place),
    ...owner,
    format: FORMAT,
  };
  mkdirSync(folder, { recursive: true, mode: PRIVATE_FOLDER });
  const generation = seen.generation + 1;
  const written = join(folder, `${randomUUID()}.tmp`);
  try {
    writeFileSync(written, JSON.stringify(record), {
      mode: PRIVATE_FILE,
      flag: "wx",
    });
    linkSync(written, recordFile(folder, generation));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return undefined;
    throw error;
  } finally {
    try {
      rmSync(written, { force: true });
    } catch {
      // A file left behind is no claim: only N.json is read.
    }
  }
  try {
    return settle(folder, generation);
  } catch (error) {
    // The claim is out, and its start fails: no claim is left of it.
    end(folder, generation);
    throw error;
  }
}

/** `generation`, just claimed in `folder`, unless a later claim passed it:
 * the generations before it are cleared. */
function settle(folder: string, generation: number): number | undefined {
  const all = generations(folder);
  if (all.some((other) => other > generation)) {
    rmSync(recordFile(folder, generation), { force: true });
    return undefined;
  }
  // The generations before this one are over for good.
  for (const old of all.filter((other) => other < generation)) {
    rmSync(recordFile(folder, old), { force: true });
    rmSync(endedFile(folder, old), { force: true });
    rmSync(startedFile(folder, old), { force: true });
  }
  return generation;
}

/**
 * Makes `place`'s Session the one of `owner`, unless a live Session has
 * its name: then that Session's record is returned.
 */
export function claimRecord(
  place: SessionPlace,
  owner: Omit<SessionRecord, "name" | "format">
): { readonly generation: number } | { readonly holder: SessionRecord } {
  for (;;) {
    const seen = readClaim(place);
    if (seen.live && seen.record) return { holder: seen.record };
    const generation = claimAfter(place, seen, owner);
    if (generation !== undefined) return { generation };
  }
}

/** Says that the Session of `place`'s claim `generation` started. */
export function markStarted(place: SessionPlace, generation: number): void {
  try {
    writeFileSync(startedFile(claimFolder(place), generation), "", {
      mode: PRIVATE_FILE,
      flag: "wx",
    });
  } catch {
    // Already said, or a later claim cleared the generation.
  }
}

/** Says that the Session of `place`'s claim `generation` ended: from then
 * on the folder has no Session of it. */
export function releaseRecord(place: SessionPlace, generation: number): void {
  end(claimFolder(place), generation);
}

function end(folder: string, generation: number): void {
  try {
    writeFileSync(endedFile(folder, generation), "", {
      mode: PRIVATE_FILE,
      flag: "wx",
    });
  } catch {
    // Already said, or a later claim cleared the generation.
  }
}

// Beside the claims, whose files a later start clears: how a recording ended
// is asked for after its Session, as when the developer closed the browser.
const recordingsFile = (place: SessionPlace) =>
  join(claimFolder(place), "recordings");
/** How many are kept: a chat drawn again asks for its own, seldom old. */
const KEPT_RECORDINGS = 20;

/** Keeps what to say of the recording `id` of `place`'s Session, in place
 * of what was kept of it before. */
export function keepRecording(
  place: SessionPlace,
  id: string,
  how: string
): void {
  try {
    writeFileSync(
      recordingsFile(place),
      JSON.stringify(
        [
          ...keptRecordings(place).filter(([kept]) => kept !== id),
          [id, how],
        ].slice(-KEPT_RECORDINGS)
      ),
      { mode: PRIVATE_FILE }
    );
  } catch {
    // The Recording Package is saved all the same.
  }
}

/** What is kept of the last recordings of `place`'s Sessions, the last one
 * last. */
export function keptRecordings(
  place: SessionPlace
): readonly (readonly [id: string, how: string])[] {
  try {
    return JSON.parse(readFileSync(recordingsFile(place), "utf8")) as [
      string,
      string,
    ][];
  } catch {
    return [];
  }
}

/** The `ayme` command line of `word` for `place`'s Session. */
const commandFor = (place: SessionPlace, word: string) =>
  commandLine(nameOf(place), word);

/** `place`'s Session, as a sentence names it after "A" or "No". */
const session = (place: SessionPlace) =>
  nameOf(place) === DEFAULT_NAME ? "Session" : `Session named ${nameOf(place)}`;

/** Why `place`'s Session cannot start while `holder` keeps its name. */
export const alreadyOpen = (
  place: SessionPlace,
  holder: SessionRecord
): string =>
  `A ${session(place)} is already open in ${place.projectDir}, in process ${holder.pid}. End it with ${commandFor(place, "close")} first.`;

/** Why a command reaches no Session of `place`, while the Sessions named
 * `open` are open in its folder. */
export const notOpen = (
  place: SessionPlace,
  open: readonly string[]
): string =>
  open.length === 0
    ? `No ${session(place)} is open in ${place.projectDir}. Start one with ${commandFor(place, "open")}.`
    : `No Session named ${nameOf(place)} is open in ${place.projectDir}. The Sessions open there are named: ${open.join(", ")}. Start one with ${commandFor(place, "open")}.`;

/** Why a command cannot tell whether `place`'s Session is open, for `why`
 * the system did not say. */
export const cannotTell = (place: SessionPlace, why: string): string =>
  `ayme cannot tell whether a ${session(place)} is open in ${place.projectDir}: ${why}`;

/** Why a start whose claim could not be written, for `why`, did not start. */
export const notClaimed = (why: string): string =>
  `ayme could not write the Session's record in ${sessionsFolder()}, so the Session did not start: ${why}`;

/** Why a command that waited for the Session of `record` to listen has no
 * answer from it. */
export const endedBeforeAnswer = (record: SessionRecord): string =>
  `The Session in process ${record.pid} ended before it answered.`;

/** Why a command has no answer from the started Session of `record`,
 * whose socket is gone or not listened on: the system may have cleaned the
 * temporary folder it is in. */
export const unreachable = (
  place: SessionPlace,
  record: SessionRecord
): string =>
  `The Session in process ${record.pid} cannot be reached at its socket ${record.socket}. End it with ${commandFor(place, "close")}.`;

/** A folder of one Session's own, which only the user can enter: its socket
 * and the log of its process. It is in the system's temporary folder, whose
 * path is short enough for a local socket, which one in the cache folder is
 * not always. */
export function privateFolder(): {
  readonly folder: string;
  readonly socket: string;
  readonly log: string;
} {
  // mkdtemp makes the folder with no access for anyone but the user.
  const folder = mkdtempSync(join(tmpdir(), "ayme-"));
  return {
    folder,
    socket: join(folder, "session.sock"),
    log: join(folder, "session.log"),
  };
}
