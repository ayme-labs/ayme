import type { EventEmitter } from "node:events";
import { dirname, join } from "node:path";
import type { Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import {
  RecorderStartError,
  startRecorder,
  type PageObjectsRead,
  type PageObjectsReader,
  type Recorder,
  type RecorderOptions,
  type RecordingOutcome,
  type UnverifiedPlaywright,
} from "@ayme-dev/recorder";
import { askSession, type SessionAnswer } from "@ayme-dev/session";

import type { CaptureTarget } from "./readCommand";

/**
 * How `ayme capture <url>` opens the browser: with a window by default, and
 * without one for `--headless`; `--start-recording` opens it already
 * recording. The two environment variables are for the tests: they run where
 * there is no screen, so one of them opens the browser without a window too,
 * and they act in the recorded browser over a connection of their own.
 */
export function launchOptions(
  url: string,
  env: NodeJS.ProcessEnv,
  headless?: boolean,
  startRecording?: true
): Extract<RecorderOptions["browser"], { launch: unknown }>["launch"] {
  const debugPort = env.AYME_RECORDER_DEBUG_PORT;
  return {
    url,
    headless: headless ?? env.AYME_RECORDER_HEADLESS === "1",
    ...(debugPort ? { debugPort: Number(debugPort) } : {}),
    ...(startRecording ? { startRecording } : {}),
  };
}

export function browserOf(
  target: CaptureTarget,
  env: NodeJS.ProcessEnv
): RecorderOptions["browser"] {
  return "url" in target
    ? {
        launch: {
          ...launchOptions(
            target.url,
            env,
            target.headless,
            target.startRecording
          ),
          // Playwright's codegen files: the recorder opens the context, so it
          // loads and saves them itself.
          ...(target.loadStorage !== undefined
            ? { loadStorage: target.loadStorage }
            : {}),
          ...(target.saveStorage !== undefined
            ? { saveStorage: target.saveStorage }
            : {}),
        },
      }
    : { attach: { cdpEndpoint: target.cdp } };
}

export function startLine(browser: RecorderOptions["browser"]): string {
  return "attach" in browser
    ? `Attached to the browser at ${browser.attach.cdpEndpoint}. Close its page, or press Ctrl+C here, to end: the browser stays open.\n`
    : `Opened ${browser.launch.url}. Close the page, or press Ctrl+C here, to end.\n`;
}

export function windowLine(url: string): string {
  return `Recorder UI: ${url}\n`;
}

/** That the project's Playwright is newer than ayme supports, in the words
 * the recorder window's banner uses. */
export function playwrightLine({
  version,
  supportedUpTo,
}: UnverifiedPlaywright): string {
  return `Playwright ${version} is newer than ayme supports (up to ${supportedUpTo}). Recording works, but a step may be missed or misread.\n`;
}

export function startLines(
  browser: RecorderOptions["browser"],
  windowUrl: string | null | undefined,
  playwright?: UnverifiedPlaywright
): string {
  return (
    (playwright ? playwrightLine(playwright) : "") +
    startLine(browser) +
    (windowUrl ? windowLine(windowUrl) : "")
  );
}

/**
 * The folder of the recorder window's built files: the build puts them in a
 * `window` folder beside the command's own file, so that the packed package
 * carries the window and needs nothing resolved where it is installed.
 */
export const windowFolder = (commandFile: string): string =>
  join(dirname(fileURLToPath(commandFile)), "window");

/** The in-page toolbar's built script, which the build puts in a `toolbar`
 * folder beside the command's own file, as it does the window. */
export const toolbarScript = (commandFile: string): string =>
  join(dirname(fileURLToPath(commandFile)), "toolbar", "toolbar.js");

/** The package's line, or why there is none. */
function outcomeLine(outcome: RecordingOutcome): string {
  switch (outcome.kind) {
    case "saved":
      return `Recording package: ${join(outcome.folder, "package.yaml")}\n`;
    case "empty":
      return "Recording was empty; no recording package was created.\n";
    case "failed":
      return `The recorder failed: ${outcome.reason}\n`;
  }
}

/** How many of the package's steps were recorded with less, and how many
 * places may be missing something: nothing when neither is above zero. */
function countLine(outcome: RecordingOutcome): string {
  if (outcome.kind !== "saved") return "";
  const { steps, recordedWithLess, gaps } = outcome;
  const counts = [
    ...(recordedWithLess > 0 ? [`${recordedWithLess} recorded with less`] : []),
    ...(gaps > 0 ? [`${gaps} may be missing something`] : []),
  ];
  if (counts.length === 0) return "";
  return `${steps} ${steps === 1 ? "step" : "steps"}: ${counts.join(", ")}.\n`;
}

/** A reason as the end of a sentence: with one full stop. */
const sentence = (reason: string) =>
  /[.!?]$/.test(reason) ? reason : `${reason}.`;

/**
 * What the terminal is told as the recorder ends: the package's file, or
 * why there is none; then what the package lacks, counted; then each thing
 * the save left out. `storageFile` is the file the storage state was to be
 * saved to, as it was given.
 */
export function closingLines(
  outcome: RecordingOutcome,
  storageFile?: string
): string {
  const storage =
    outcome.storageNotSaved === undefined
      ? ""
      : `Not saved: the storage state${storageFile === undefined ? "" : `, ${storageFile}`}. ${sentence(outcome.storageNotSaved)}\n`;
  const trace =
    outcome.kind === "saved" && outcome.traceWithoutCallIds
      ? "The trace is saved, without the call ids that open each step in it.\n"
      : "";
  return outcomeLine(outcome) + countLine(outcome) + storage + trace;
}

/** 1 when the recorder failed, as no package was written; 2 when the
 * storage state asked for was not saved; 0 when all that was asked for was
 * saved. A trace without its call ids is saved. */
export const exitCode = (outcome: RecordingOutcome): number =>
  outcome.kind === "failed" ? 1 : outcome.storageNotSaved === undefined ? 0 : 2;

export function outcomeReport(
  outcome: RecordingOutcome,
  storageFile?: string
): {
  stream: "stdout" | "stderr";
  text: string;
  code: number;
} {
  return {
    stream: outcome.kind === "failed" ? "stderr" : "stdout",
    text: closingLines(outcome, storageFile),
    code: exitCode(outcome),
  };
}

/** What a person is told of an error that stopped the recorder from starting:
 * its own sentence, with no stack trace, and Playwright's own command that
 * installs Chromium when a browser it was to open could not be. Nothing for
 * any other error, which is not theirs to read. */
export function startFailure(
  error: unknown,
  browser: RecorderOptions["browser"]
): string | undefined {
  if (!(error instanceof RecorderStartError)) return undefined;
  const install =
    error.reason === "browser-unavailable" && "launch" in browser
      ? "If Chromium is not installed for the project's Playwright, install it with: npx playwright install chromium\n"
      : "";
  return `${error.message}\n${install}`;
}

/** Whether two addresses of a DevTools protocol name one browser: the same
 * port on this machine. */
const sameBrowser = (one: string, other: string) => {
  try {
    return new URL(one).port === new URL(other).port;
  } catch {
    return false;
  }
};

/**
 * SPIKE (recorder Page Objects): the project's Page Objects of the browser
 * at `cdp`, as the folder's Session reads them: the one `AYME_SESSION`
 * names, or the default one. A Session is the only Host of Page Objects
 * (ADR-0074), so the Recorder asks it over the commands' socket. With no
 * Session there, or one on another browser, it reads nothing, and the
 * recording is as without Page Objects.
 */
export function sessionPageObjects(
  cdp: string,
  ask: (request: Parameters<typeof askSession>[1]) => Promise<SessionAnswer>
): PageObjectsReader {
  // No Session on this browser: no later read asks again.
  let none = false;
  return {
    async read(url) {
      if (none) return null;
      const answer = await ask({ pageObjectRead: { tab: url } });
      if (!answer.ok) {
        if (/too many Page Objects/.test(answer.text)) return "tooMany";
        // A Tab that could not be read may be readable next time.
        none = / is open in /.test(answer.text);
        return null;
      }
      const { address, id, tab, tree, actions, targets, phases } =
        answer.data as {
          address: string;
          id: string;
          tab: string;
          tree: string;
          actions: Record<string, readonly string[]>;
          targets?: PageObjectsRead["targets"];
          phases?: Record<string, number>;
        };
      if (!sameBrowser(address, cdp)) {
        none = true;
        return null;
      }
      return {
        id,
        tab,
        tree,
        actions,
        ...(targets ? { targets } : {}),
        ...(phases ? { phases } : {}),
      };
    },
    async changes(tab, before, after) {
      const answer = await ask({ pageObjectChanges: { tab, before, after } });
      return answer.ok
        ? (answer.data as { changes: string | null }).changes
        : null;
    },
  };
}

/** Starts the recorder in the project the command was started in. A start
 * error is printed and gives no recorder. */
async function start(
  browser: RecorderOptions["browser"]
): Promise<Recorder | undefined> {
  try {
    return await startRecorder({
      projectDir: process.cwd(),
      browser,
      window: {
        folder: windowFolder(import.meta.url),
        // SPIKE (one window): the Session that started this recorder names
        // its Inspector window's origin, which may then open the channel.
        ...(process.env["AYME_SPIKE_WINDOW_ORIGIN"]
          ? { admits: process.env["AYME_SPIKE_WINDOW_ORIGIN"] }
          : {}),
      },
      toolbar: { script: toolbarScript(import.meta.url) },
      // SPIKE (recorder Page Objects): only a joined browser can have a
      // Session on it.
      ...("attach" in browser &&
      process.env["AYME_SPIKE_NO_PAGE_OBJECTS"] !== "1"
        ? {
            pageObjects: sessionPageObjects(
              browser.attach.cdpEndpoint,
              (request) =>
                askSession(
                  {
                    projectDir: process.cwd(),
                    name: process.env["AYME_SESSION"],
                  },
                  request
                )
            ),
          }
        : {}),
    });
  } catch (error) {
    const told = startFailure(error, browser);
    if (told === undefined) throw error;
    process.stderr.write(told);
    return undefined;
  }
}

/** The signals that end a run with a save: Ctrl+C, a kill, and the terminal
 * closing, as a window, a tab or an SSH session does. */
const ENDING_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** The errors nothing caught, which would otherwise end the process at once,
 * with nothing saved. */
const UNCAUGHT = ["uncaughtException", "unhandledRejection"] as const;

/** What an error nothing caught is, as a line can show it. Anything can be
 * thrown, also a value no text can be made of. */
function shown(cause: unknown): string {
  try {
    // Made text here, where a throw is caught: a stack can be any value.
    return `${cause instanceof Error ? (cause.stack ?? cause.message) : cause}`;
  } catch {
    return "an error that cannot be shown";
  }
}

/**
 * Runs a started recorder to its end, wired to the terminal. Resolves with
 * the process's exit code: the outcome's, or 1 after an error nothing
 * caught, which ends the recorder as Ctrl+C does, with a save.
 */
export async function runUntilEnd(
  recorder: Pick<Recorder, "end" | "done" | "windowUrl" | "playwright">,
  browser: RecorderOptions["browser"],
  terminal: EventEmitter & {
    readonly stdout: Writable;
    readonly stderr: Writable;
  }
): Promise<number> {
  // Never removed: a failed write, as to a closed terminal, reports its error after the write, even after this returns, and that error would crash the process after a good save.
  terminal.stdout.on("error", () => {});
  terminal.stderr.on("error", () => {});
  const write = (stream: "stdout" | "stderr", text: string) =>
    void terminal[stream].write(text);

  // Another stop lands here again and does no harm.
  const end = () => recorder.end();
  let saying = true;
  const endOnSignal = () => {
    // The save can take a while, and a Ctrl+C that seems to do nothing invites another.
    if (saying) write("stdout", "Saving…\n");
    saying = false;
    end();
  };
  let broke = false;
  const unexpected = (cause?: unknown) => {
    // The save first, once: an error the save itself throws only adds its line.
    if (!broke) {
      broke = true;
      end();
    }
    write(
      "stderr",
      `The recorder hit an error it did not expect, and ends with what it has recorded: ${shown(cause)}\n`
    );
  };
  for (const signal of ENDING_SIGNALS) terminal.on(signal, endOnSignal);
  for (const event of UNCAUGHT) terminal.on(event, unexpected);
  try {
    write(
      "stdout",
      startLines(browser, recorder.windowUrl, recorder.playwright)
    );

    const { stream, text, code } = outcomeReport(
      await recorder.done,
      "launch" in browser ? browser.launch.saveStorage : undefined
    );
    write(stream, text);
    return broke ? 1 : code;
  } finally {
    // An error after the end is the process's own again.
    for (const signal of ENDING_SIGNALS) terminal.off(signal, endOnSignal);
    for (const event of UNCAUGHT) terminal.off(event, unexpected);
  }
}

/**
 * Runs `ayme capture <url>`, or `ayme capture --cdp=<url>` when given the
 * running browser's address, to its end. Resolves with the process's
 * exit code.
 */
export async function capture(target: CaptureTarget): Promise<number> {
  const browser = browserOf(target, process.env);
  const recorder = await start(browser);
  if (!recorder) return 1;
  const code = await runUntilEnd(recorder, browser, process);
  // SPIKE (recorder Page Objects): a read the Session has not answered yet
  // holds a socket open, and the command would wait for it after the save.
  if ("attach" in browser) process.stdout.write("", () => process.exit(code));
  return code;
}
