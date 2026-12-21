// The commands' side of a Session's process: each command finds the
// process of its folder, sends one request and returns its answer.
import { spawn, type ChildProcess } from "node:child_process";
import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import type { SessionBrowserRequest } from "../../session/application";
import {
  failed,
  paramsNotAFile,
  paramsNotJson,
  paramsTooLarge,
  paramsUnreadable,
  commandLine,
  recordingsTold,
  recordingUnknown,
  type Recordings,
  type RunningRecording,
  type SessionAnswer,
  type SessionRequest,
  unknownRequest,
} from "../../session/domain";
import type { FromOpener } from "./background";
import {
  alreadyOpen,
  CannotTellError,
  cannotTell,
  claimRecord,
  endedBeforeAnswer,
  keptRecordings,
  liveRecord,
  liveRecords,
  nameOf,
  notClaimed,
  notOpen,
  privateFolder,
  processStart,
  readClaim,
  unreachable,
  unusableName,
  type SessionPlace,
  type SessionRecord,
} from "./record";
import { send } from "./wire";

/** Whether `error` says nobody listens on the socket yet. */
const notListening = (error: unknown) =>
  ["ENOENT", "ECONNREFUSED"].includes(
    (error as NodeJS.ErrnoException).code ?? ""
  );

/** The answer to a command of `place` that met `error`, when the system
 * would not say whether a Session's process runs; `error` itself otherwise. */
function unsure(place: SessionPlace, error: unknown): SessionAnswer {
  if (error instanceof CannotTellError)
    return failed(cannotTell(place, error.message));
  throw error;
}

/** Sends `request` to `place`'s Session. A Session still starting is
 * waited for, as long as its claim is live (rule 10): the command stays
 * with the claim it found, and a later start of the name is not its. A
 * started Session that cannot be reached is answered so at once, and a stop
 * ends its process instead. */
export async function askSession(
  place: SessionPlace,
  request: SessionRequest
): Promise<SessionAnswer> {
  const unusable = unusableName(place);
  if (unusable) return failed(unusable);
  try {
    return await reach(place, request);
  } catch (error) {
    return unsure(place, error);
  }
}

/** Why a command reaches no Session of `place`. */
const noSession = (place: SessionPlace): string =>
  notOpen(
    place,
    liveRecords(place.projectDir).map(({ name }) => name)
  );

async function reach(
  place: SessionPlace,
  request: SessionRequest
): Promise<SessionAnswer> {
  const record = liveRecord(place);
  if (!record) return failed(noSession(place));
  return reachAt(place, record, request, send);
}

/** Sends `request` with `send` to the Session of `record`, the live claim
 * of `place`. */
async function reachAt(
  place: SessionPlace,
  record: NonNullable<ReturnType<typeof liveRecord>>,
  request: SessionRequest,
  send: (socket: string, request: SessionRequest) => Promise<SessionAnswer>
): Promise<SessionAnswer> {
  // A Session listens before its claim is marked started, so one retry
  // covers a start that listened while the command looked.
  for (let retried = false; ;) {
    try {
      return await send(record.socket, request);
    } catch (error) {
      if (!notListening(error))
        return failed(
          `The Session's process (${record.pid}) did not answer: ${(error as Error).message}`
        );
    }
    await sleep(25);
    const now = readClaim(place);
    if (now.generation !== record.generation || !now.live)
      return failed(endedBeforeAnswer(record));
    if (now.started && retried)
      return "stop" in request
        ? endProcess(record)
        : failed(unreachable(place, record));
    retried ||= now.started;
  }
}

/** What `ayme mcp` hears of a recording it asks `place`'s Session for:
 * its answer, or that no Session is open. */
export type RecordingAnswer = SessionAnswer & { readonly noSession?: true };

/** Asks `place`'s Session to record its browser. The recording is the
 * Session's: it goes on when this process ends. */
export async function startRecording(
  place: SessionPlace
): Promise<RecordingAnswer> {
  const answer = await askSession(place, { recording: { start: {} } });
  if (answer.ok || unusableName(place)) return answer;
  // By its sentence: an answer of an older ayme has nothing else to tell it by.
  if (answer.text === unknownRequest.text)
    return recordingUnknown(commandLine(nameOf(place), "close"));
  try {
    return liveRecord(place) ? answer : { ...answer, noSession: true };
  } catch {
    return answer;
  }
}

/** The recording that runs on `place`'s Session's browser, if one does, and
 * what to say of the last ones that do not, the last one last, also those
 * of Sessions that ended: how each ended, or that it was lost. */
export async function recordingsOf(place: SessionPlace): Promise<Recordings> {
  const answer = await askSession(place, { recording: { status: {} } });
  const { running } = ((answer.ok && answer.data) || {}) as {
    readonly running?: RunningRecording;
  };
  // Read after the answer: one that ended meanwhile is kept before the
  // Session says that none runs.
  const ended = keptRecordings(place).filter(([id]) => id !== running?.id);
  return { ...(running ? { running } : {}), ended };
}

/** What `ayme_capture_status` tells of `place`'s recordings, of the one
 * with the id `asked` when one is asked for. */
export const recordingStatus = async (
  place: SessionPlace,
  asked?: string
): Promise<string> => recordingsTold(await recordingsOf(place), asked);

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Ends the process of `record`, a Session that cannot be reached, as a
 * signal ends it: as a stop. The claim was just read live, which checks the
 * process's pid and start. */
function endProcess(record: SessionRecord): SessionAnswer {
  try {
    process.kill(record.pid, "SIGTERM");
  } catch (error) {
    return failed(
      `The Session in process ${record.pid} cannot be reached at its socket, and ayme could not end its process: ${messageOf(error)}`
    );
  }
  return {
    ok: true,
    text: `The Session in process ${record.pid} could not be reached at its socket, so ayme sent its process SIGTERM.`,
  };
}

/** The most of a `--params @<file>` ayme reads: a tool's input is a small
 * JSON object, and a larger file would only fill the command's memory. */
export const PARAMS_FILE_LIMIT_BYTES = 1024 * 1024;

/** The text of the regular file at `path`, or the answer that refuses it.
 * Opened without blocking, so a named pipe is refused rather than waited on. */
function paramsFile(file: string, path: string): string | SessionAnswer {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  } catch (error) {
    return paramsUnreadable(file, messageOf(error));
  }
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) return paramsNotAFile(file);
    if (stat.size > PARAMS_FILE_LIMIT_BYTES)
      return paramsTooLarge(file, PARAMS_FILE_LIMIT_BYTES);
    return readFileSync(fd, "utf8");
  } catch (error) {
    return paramsUnreadable(file, messageOf(error));
  } finally {
    closeSync(fd);
  }
}

/** The tool's input `params` gives: JSON, the JSON of the file `@<file>`
 * names, a relative path resolved from the project folder of `place`, or
 * none when it is not given. */
function inputOf(
  place: SessionPlace,
  params: string | undefined
): { readonly input: unknown } | SessionAnswer {
  if (params === undefined) return { input: {} };
  let json = params;
  if (params.startsWith("@")) {
    const file = params.slice(1);
    const read = paramsFile(file, resolve(place.projectDir, file));
    if (typeof read !== "string") return read;
    json = read;
  }
  try {
    return { input: JSON.parse(json) as unknown };
  } catch (error) {
    return paramsNotJson(messageOf(error), nameOf(place));
  }
}

/** Starts a Run of `tool` on the Session at `place`, with the input
 * `params` gives, as `ayme call --params` takes it: a file it names is read
 * from the project folder. `tab` is what `--tab` names. */
export async function askCall(
  place: SessionPlace,
  tool: string,
  params: string | undefined,
  tab?: string
): Promise<SessionAnswer> {
  const read = inputOf(place, params);
  return "input" in read
    ? askSession(place, {
        call: {
          tool,
          input: read.input,
          ...(tab === undefined ? {} : { tab }),
        },
      })
    : read;
}

/** The text the process of a start printed before it ended. */
function printed(log: string): string {
  try {
    return readFileSync(log, "utf8").trim();
  } catch {
    return "";
  }
}

/**
 * How a start ends, as its process tells it: the process is spawned, the
 * folder claimed for it, and it answers the start over its IPC channel.
 * A process that fails to spawn, or ends before it answers, is answered
 * with why.
 */
function startOf(
  child: ChildProcess,
  place: SessionPlace,
  socket: string,
  log: string
): Promise<SessionAnswer> {
  return new Promise((resolve) => {
    child.once("error", (error) =>
      resolve(failed(`The Session's process could not start: ${error.message}`))
    );
    child.once("spawn", () => {
      const pid = child.pid!;
      let claim: ReturnType<typeof claimRecord>;
      try {
        const since = processStart(pid);
        // A process already gone is answered by its exit.
        if (since === undefined) return;
        claim = claimRecord(place, { pid, since, socket });
      } catch (error) {
        // The process waits for its claim, which it would never get.
        child.kill();
        return resolve(
          error instanceof CannotTellError
            ? unsure(place, error)
            : failed(notClaimed(messageOf(error)))
        );
      }
      if ("holder" in claim) {
        child.kill();
        return resolve(failed(alreadyOpen(place, claim.holder)));
      }
      child.send({ claimed: claim.generation } satisfies FromOpener);
    });
    // A Session that did not start is gone once its process is: a new
    // start in the folder is not refused by it.
    let told: SessionAnswer | undefined;
    child.once("message", (answer: SessionAnswer) => {
      told = answer;
      if (answer.ok) resolve(answer);
    });
    child.once("exit", () =>
      resolve(
        told ??
          failed(
            printed(log) ||
              "The Session's process ended before the Session started."
          )
      )
    );
  });
}

/**
 * Starts a Session in a background process of its own, and resolves with
 * the answer to its start once the start succeeded or failed.
 * `processCommand` is the command line of that process before its options,
 * run with this Node.
 */
export async function openSession({
  projectDir,
  name,
  request,
  processCommand,
}: SessionPlace & {
  readonly request: SessionBrowserRequest;
  readonly processCommand: readonly string[];
}): Promise<SessionAnswer> {
  const place = { projectDir, name };
  const unusable = unusableName(place);
  if (unusable) return failed(unusable);
  // Also refused by the claim: refused here, no process starts.
  let holder: ReturnType<typeof liveRecord>;
  try {
    holder = liveRecord(place);
  } catch (error) {
    return unsure(place, error);
  }
  if (holder) return failed(alreadyOpen(place, holder));
  const { folder, socket, log } = privateFolder();
  const output = openSync(log, "w", 0o600);
  const child = spawn(
    process.execPath,
    [
      // The stacks of the project's built Page Objects then name its source
      // files, which the line a failure of Page Object Code ends with reads.
      "--enable-source-maps",
      ...processCommand,
      JSON.stringify({ projectDir, name, request, socket }),
    ],
    {
      cwd: projectDir,
      detached: true,
      stdio: ["ignore", output, output, "ipc"],
    }
  );
  closeSync(output);
  const answer = await startOf(child, place, socket, log);
  if (answer.ok) {
    if (child.connected) child.disconnect();
    child.unref();
  } else rmSync(folder, { recursive: true, force: true });
  return answer;
}

/** The answer to `ayme list`: the live Sessions of `projectDir`, each by
 * its name and process, and whether it is still starting. */
export function listSessions(projectDir: string): SessionAnswer {
  let live: ReturnType<typeof liveRecords>;
  try {
    live = liveRecords(projectDir);
  } catch (error) {
    return unsure({ projectDir }, error);
  }
  const sessions = live.map(({ name, pid, starting }) => ({
    name,
    pid,
    starting,
  }));
  return {
    ok: true,
    text:
      sessions.length === 0
        ? `No Session is open in ${projectDir}.`
        : [
            `Sessions in ${projectDir}:`,
            ...sessions.map(
              ({ name, pid, starting }) =>
                `${name}, in process ${pid}${starting ? ", starting" : ""}`
            ),
          ].join("\n"),
    data: { sessions },
  };
}
