import { EventEmitter } from "node:events";
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";

import {
  RecorderStartError,
  type RecorderState,
  type RecorderUpdate,
  type RecordingOutcome,
} from "@ayme-dev/recorder";

import {
  browserOf,
  exitCode,
  launchOptions,
  closingLines,
  outcomeReport,
  runUntilEnd,
  startFailure,
  startLine,
  startLines,
  toolbarScript,
  windowFolder,
  windowLine,
} from "./capture";

describe("how ayme capture opens the browser", () => {
  it("opens the URL in a browser with a window", () => {
    expect(launchOptions("http://localhost:5173/cart", {})).toEqual({
      url: "http://localhost:5173/cart",
      headless: false,
    });
  });

  it("launches without a window when the tests ask for it", () => {
    expect(
      launchOptions("http://localhost", { AYME_RECORDER_HEADLESS: "1" })
    ).toEqual({ url: "http://localhost", headless: true });
  });

  it("follows the command line over the tests' setting for the window", () => {
    const env = { AYME_RECORDER_HEADLESS: "1" };

    expect(launchOptions("http://localhost", env, false)).toEqual({
      url: "http://localhost",
      headless: false,
    });
    expect(launchOptions("http://localhost", {}, true)).toEqual({
      url: "http://localhost",
      headless: true,
    });
  });

  it("opens the debug port the tests name", () => {
    expect(
      launchOptions("http://localhost", { AYME_RECORDER_DEBUG_PORT: "9333" })
    ).toEqual({ url: "http://localhost", headless: false, debugPort: 9333 });
  });
});

describe("where the recorder window's files are", () => {
  it("is the window folder beside the command's own file, which the build fills", () => {
    expect(windowFolder("file:///usr/lib/node_modules/cli/dist/cli.mjs")).toBe(
      "/usr/lib/node_modules/cli/dist/window"
    );
  });

  it("puts the toolbar's script in the toolbar folder beside it", () => {
    expect(toolbarScript("file:///usr/lib/node_modules/cli/dist/cli.mjs")).toBe(
      "/usr/lib/node_modules/cli/dist/toolbar/toolbar.js"
    );
  });
});

describe("what the terminal is told at the start", () => {
  it("says which page it opened", () => {
    expect(startLine({ launch: { url: "http://localhost:5173/cart" } })).toBe(
      "Opened http://localhost:5173/cart. Close the page, or press Ctrl+C here, to end.\n"
    );
  });

  it("says which browser it attached to, and that the browser stays open", () => {
    expect(
      startLine({ attach: { cdpEndpoint: "http://127.0.0.1:9222" } })
    ).toBe(
      "Attached to the browser at http://127.0.0.1:9222. Close its page, or press Ctrl+C here, to end: the browser stays open.\n"
    );
  });
});

describe("what the terminal is told at the end", () => {
  const counted = { steps: 7, recordedWithLess: 0, gaps: 0 };

  it("says why the recorder failed", () => {
    expect(
      closingLines({
        kind: "failed",
        reason: "ENOSPC: no space left on device",
      })
    ).toBe("The recorder failed: ENOSPC: no space left on device\n");
  });

  it("says that nothing was recorded", () => {
    expect(closingLines({ kind: "empty" })).toBe(
      "Recording was empty; no recording package was created.\n"
    );
  });

  it("names the saved package's file, as the released recorder does, and nothing more for a recording that lacks nothing", () => {
    expect(
      closingLines({
        kind: "saved",
        folder: "/project/ayme/recordings/rec_20261112T145047604Z",
        ...counted,
      })
    ).toBe(
      "Recording package: /project/ayme/recordings/rec_20261112T145047604Z/package.yaml\n"
    );
  });

  it("counts the steps recorded with less and the places that may be missing something, after the package's file", () => {
    expect(
      closingLines({
        kind: "saved",
        folder: "/p/rec_1",
        steps: 7,
        recordedWithLess: 1,
        gaps: 1,
      })
    ).toBe(
      "Recording package: /p/rec_1/package.yaml\n7 steps: 1 recorded with less, 1 may be missing something.\n"
    );
  });

  it("counts only what is above zero", () => {
    expect(
      closingLines({
        kind: "saved",
        folder: "/p/rec_1",
        steps: 1,
        recordedWithLess: 1,
        gaps: 0,
      })
    ).toBe(
      "Recording package: /p/rec_1/package.yaml\n1 step: 1 recorded with less.\n"
    );
    expect(
      closingLines({
        kind: "saved",
        folder: "/p/rec_1",
        steps: 3,
        recordedWithLess: 0,
        gaps: 2,
      })
    ).toBe(
      "Recording package: /p/rec_1/package.yaml\n3 steps: 2 may be missing something.\n"
    );
  });

  it("says that the storage state was not saved, with the file asked for and why", () => {
    expect(
      closingLines(
        {
          kind: "saved",
          folder: "/p/rec_1",
          steps: 7,
          recordedWithLess: 1,
          gaps: 1,
          storageNotSaved: "EACCES: permission denied, open 'auth.json'",
        },
        "auth.json"
      )
    ).toBe(
      "Recording package: /p/rec_1/package.yaml\n7 steps: 1 recorded with less, 1 may be missing something.\nNot saved: the storage state, auth.json. EACCES: permission denied, open 'auth.json'.\n"
    );
  });

  it("ends the storage state's reason with one full stop", () => {
    expect(
      closingLines(
        {
          kind: "empty",
          storageNotSaved: "The browser did not answer in time.",
        },
        "auth.json"
      )
    ).toBe(
      "Recording was empty; no recording package was created.\nNot saved: the storage state, auth.json. The browser did not answer in time.\n"
    );
  });

  it("says that the trace is saved without its call ids, last", () => {
    expect(
      closingLines(
        {
          kind: "saved",
          folder: "/p/rec_1",
          ...counted,
          storageNotSaved: "It broke",
          traceWithoutCallIds: true,
        },
        "auth.json"
      )
    ).toBe(
      "Recording package: /p/rec_1/package.yaml\nNot saved: the storage state, auth.json. It broke.\nThe trace is saved, without the call ids that open each step in it.\n"
    );
  });

  it("exits with 1 when no package was written for a failure, 2 when the storage state was not saved, and 0 otherwise", () => {
    expect(exitCode({ kind: "failed", reason: "ENOSPC" })).toBe(1);
    expect(
      exitCode({ kind: "failed", reason: "ENOSPC", storageNotSaved: "No." })
    ).toBe(1);
    expect(exitCode({ kind: "empty" })).toBe(0);
    expect(exitCode({ kind: "empty", storageNotSaved: "No." })).toBe(2);
    expect(exitCode({ kind: "saved", folder: "/p", ...counted })).toBe(0);
    expect(
      exitCode({
        kind: "saved",
        folder: "/p",
        steps: 7,
        recordedWithLess: 3,
        gaps: 2,
      })
    ).toBe(0);
    expect(
      exitCode({
        kind: "saved",
        folder: "/p",
        ...counted,
        storageNotSaved: "No.",
      })
    ).toBe(2);
    expect(
      exitCode({
        kind: "saved",
        folder: "/p",
        ...counted,
        traceWithoutCallIds: true,
      })
    ).toBe(0);
  });
});

describe("what the terminal is told of the window", () => {
  it("gives the recorder window's address, to open it in any browser", () => {
    expect(windowLine("http://127.0.0.1:53124/")).toBe(
      "Recorder UI: http://127.0.0.1:53124/\n"
    );
  });
});

describe("which browser a target asks for", () => {
  it("launches a browser on a URL, with the window setting, the storage state files and the tests' variables", () => {
    expect(
      browserOf({ url: "http://localhost:3000", headless: true }, {})
    ).toEqual({ launch: { url: "http://localhost:3000", headless: true } });
    expect(
      browserOf(
        { url: "http://localhost:3000" },
        { AYME_RECORDER_HEADLESS: "1", AYME_RECORDER_DEBUG_PORT: "9333" }
      )
    ).toEqual({
      launch: { url: "http://localhost:3000", headless: true, debugPort: 9333 },
    });
    expect(
      browserOf(
        {
          url: "http://localhost:3000",
          startRecording: true,
          loadStorage: "auth.json",
          saveStorage: "saved.json",
        },
        {}
      )
    ).toEqual({
      launch: {
        url: "http://localhost:3000",
        headless: false,
        startRecording: true,
        loadStorage: "auth.json",
        saveStorage: "saved.json",
      },
    });
  });

  it("attaches to the running browser at an address", () => {
    expect(
      browserOf(
        { cdp: "http://127.0.0.1:9222" },
        { AYME_RECORDER_HEADLESS: "1" }
      )
    ).toEqual({ attach: { cdpEndpoint: "http://127.0.0.1:9222" } });
  });
});

describe("what the terminal is told once the recorder has started", () => {
  const launched = { launch: { url: "http://localhost:3000" } };

  it("is the start line and, when the recorder serves a window, its address", () => {
    expect(startLines(launched, "http://127.0.0.1:53124/")).toBe(
      "Opened http://localhost:3000. Close the page, or press Ctrl+C here, to end.\nRecorder UI: http://127.0.0.1:53124/\n"
    );
  });

  it("is the start line alone when there is no window", () => {
    expect(startLines(launched, undefined)).toBe(
      "Opened http://localhost:3000. Close the page, or press Ctrl+C here, to end.\n"
    );
  });

  it("first says that the project's Playwright is newer than supported, with its version and the newest supported, when it is", () => {
    expect(
      startLines(launched, "http://127.0.0.1:53124/", {
        version: "1.99.0",
        supportedUpTo: "1.66",
      })
    ).toBe(
      "Playwright 1.99.0 is newer than ayme supports (up to 1.66). Recording works, but a step may be missed or misread.\nOpened http://localhost:3000. Close the page, or press Ctrl+C here, to end.\nRecorder UI: http://127.0.0.1:53124/\n"
    );
  });
});

describe("how a start error is told to a person", () => {
  const launched = { launch: { url: "http://localhost:3000" } };
  const attached = { attach: { cdpEndpoint: "http://127.0.0.1:9222" } };

  it("is the error's own sentence, with no stack trace", () => {
    expect(
      startFailure(
        new RecorderStartError("playwright-not-found", "No Playwright in /p."),
        launched
      )
    ).toBe("No Playwright in /p.\n");
  });

  it("names Playwright's own command that installs Chromium when Chromium could not be opened", () => {
    expect(
      startFailure(
        new RecorderStartError(
          "browser-unavailable",
          "Playwright could not open Chromium. Executable doesn't exist."
        ),
        launched
      )
    ).toBe(
      "Playwright could not open Chromium. Executable doesn't exist.\nIf Chromium is not installed for the project's Playwright, install it with: npx playwright install chromium\n"
    );
  });

  it("names no install command when a running browser could not be reached", () => {
    expect(
      startFailure(
        new RecorderStartError(
          "browser-unavailable",
          "Playwright could not connect to the browser at http://127.0.0.1:9222."
        ),
        attached
      )
    ).toBe(
      "Playwright could not connect to the browser at http://127.0.0.1:9222.\n"
    );
  });

  it("is nothing for any other error, which is not the person's to read", () => {
    expect(startFailure(new Error("boom"), launched)).toBeUndefined();
    expect(startFailure("boom", launched)).toBeUndefined();
  });
});

describe("what to print, where, and the exit code, for an outcome", () => {
  it("tells a saved recording on stdout, and exits with 0", () => {
    expect(
      outcomeReport({
        kind: "saved",
        folder: "/p/rec_1",
        steps: 1,
        recordedWithLess: 0,
        gaps: 0,
      })
    ).toEqual({
      stream: "stdout",
      text: "Recording package: /p/rec_1/package.yaml\n",
      code: 0,
    });
  });

  it("tells an empty recording on stdout, and exits with 0", () => {
    expect(outcomeReport({ kind: "empty" })).toEqual({
      stream: "stdout",
      text: "Recording was empty; no recording package was created.\n",
      code: 0,
    });
  });

  it("tells a failure on stderr, and exits with 1", () => {
    expect(outcomeReport({ kind: "failed", reason: "ENOSPC" })).toEqual({
      stream: "stderr",
      text: "The recorder failed: ENOSPC\n",
      code: 1,
    });
  });
});

/** A terminal the run is wired to: the process's events, and two streams
 * that keep what is written. Once `gone`, a stream fails each write, and
 * Node tells it as an "error" event after the write. */
function terminal() {
  const output = () => {
    const stream = Object.assign(
      new Writable({
        write(chunk, _encoding, done) {
          if (stream.gone) return done(new Error("write EIO"));
          stream.text += String(chunk);
          done();
        },
      }),
      { text: "", gone: false }
    );
    return stream;
  };
  return Object.assign(new EventEmitter(), {
    stdout: output(),
    stderr: output(),
  });
}

/** A recorder the test ends: `ends` counts how often it was asked to. It
 * tells a subscriber each of `states` as it subscribes. */
function recorder(states: RecorderState[] = []) {
  let finish!: (outcome: RecordingOutcome) => void;
  let stay!: (failed: RecordingOutcome | null) => void;
  const windowStays = new Promise<RecordingOutcome | null>(
    (resolve) => (stay = resolve)
  );
  const done = new Promise<RecordingOutcome>((resolve) => (finish = resolve));
  const handle = {
    windowUrl: null,
    ends: 0,
    end() {
      handle.ends += 1;
    },
    subscribe: (listener: (update: RecorderUpdate) => void) => {
      states.forEach((state, revision) => listener({ revision, state }));
      return () => {};
    },
    done,
    windowStays,
  };
  return {
    handle,
    /** It has ended, and its window is closed. */
    finish(outcome: RecordingOutcome) {
      stay(null);
      finish(outcome);
    },
    /** It failed, and its window stays open to say so. */
    failInWindow: stay,
  };
}

const launched = { launch: { url: "http://shop.test/", headless: true } };
const saved: RecordingOutcome = {
  kind: "saved",
  folder: "/p/rec_1",
  steps: 1,
  recordedWithLess: 0,
  gaps: 0,
};

describe("how a run of ayme capture ends", () => {
  it.each(["SIGINT", "SIGTERM", "SIGHUP"])(
    "ends the recorder on %s, and tells the saved recording: Ctrl+C, a kill and a closed terminal end it alike",
    async (signal) => {
      const { handle, finish } = recorder();
      const at = terminal();
      const run = runUntilEnd(handle, launched, at);

      at.emit(signal);
      expect(handle.ends).toBe(1);
      finish(saved);

      expect(await run).toBe(0);
      expect(at.stdout.text).toContain(
        "Recording package: /p/rec_1/package.yaml\n"
      );
    }
  );

  it("says it is saving on the first Ctrl+C, and only then: a second one joins the save", async () => {
    const { handle, finish } = recorder();
    const at = terminal();
    const run = runUntilEnd(handle, launched, at);
    const started = at.stdout.text;

    at.emit("SIGINT");
    at.emit("SIGINT");
    finish(saved);

    expect(await run).toBe(0);
    expect(at.stdout.text.slice(started.length)).toBe(
      "Saving…\nRecording package: /p/rec_1/package.yaml\n"
    );
  });

  it("says at the start, once, that the project's Playwright is newer than supported", async () => {
    const { handle, finish } = recorder();
    const at = terminal();
    const run = runUntilEnd(
      { ...handle, playwright: { version: "2.0.0", supportedUpTo: "1.66" } },
      launched,
      at
    );
    finish(saved);

    expect(await run).toBe(0);
    expect(at.stdout.text).toBe(
      "Playwright 2.0.0 is newer than ayme supports (up to 1.66). Recording works, but a step may be missed or misread.\nOpened http://shop.test/. Close the page, or press Ctrl+C here, to end.\nRecording package: /p/rec_1/package.yaml\n"
    );
    expect(at.stderr.text).toBe("");
  });

  it("tells the storage state it was asked to save and could not, by the file it was given, and exits with 2", async () => {
    const { handle, finish } = recorder();
    const at = terminal();
    const run = runUntilEnd(
      handle,
      { launch: { ...launched.launch, saveStorage: "auth.json" } },
      at
    );
    const started = at.stdout.text;
    finish({
      kind: "saved",
      folder: "/p/rec_1",
      steps: 2,
      recordedWithLess: 0,
      gaps: 1,
      storageNotSaved: "EACCES: permission denied",
    });

    expect(await run).toBe(2);
    expect(at.stdout.text.slice(started.length)).toBe(
      "Recording package: /p/rec_1/package.yaml\n2 steps: 1 may be missing something.\nNot saved: the storage state, auth.json. EACCES: permission denied.\n"
    );
    expect(at.stderr.text).toBe("");
  });

  it("prints no line between its startup lines and its closing lines, whatever kind of problem the recording had", async () => {
    const playwright = { version: "1.99.0", supportedUpTo: "1.66" };
    const { handle, finish } = recorder([
      {
        phase: "recording",
        commands: ["pause", "clear", "finish"],
        url: "http://shop.test/",
        playwright,
        visits: [
          {
            visitId: "visit_1",
            url: "http://shop.test/",
            cause: "initial",
            inputsNotRecorded: true,
            entries: [
              {
                kind: "interaction",
                id: "interaction_1",
                timestamp: 10,
                interaction: {
                  id: "interaction_1",
                  type: "click",
                  targetRef: null,
                },
                changes: null,
                incomplete: ["targetRef", "changeTree"],
              },
              {
                kind: "change",
                id: "change_1",
                timestamp: 20,
                changes: [],
                incomplete: ["changeTree"],
              },
              {
                kind: "gap",
                id: "gap_1",
                timestamp: 30,
                missed: { type: "fill", targetSelector: "#name" },
              },
              { kind: "gap", id: "gap_2", timestamp: 40, discarded: true },
            ],
          },
        ],
      } as unknown as RecorderState,
    ]);
    const at = terminal();
    const run = runUntilEnd(
      { ...handle, playwright },
      { launch: { ...launched.launch, saveStorage: "auth.json" } },
      at
    );
    finish({
      kind: "saved",
      folder: "/p/rec_1",
      steps: 1,
      recordedWithLess: 1,
      gaps: 1,
      traceWithoutCallIds: true,
      storageNotSaved: "EACCES: permission denied",
    });

    expect(await run).toBe(2);
    expect(at.stdout.text).toBe(
      "Playwright 1.99.0 is newer than ayme supports (up to 1.66). Recording works, but a step may be missed or misread.\n" +
        "Opened http://shop.test/. Close the page, or press Ctrl+C here, to end.\n" +
        "Recording package: /p/rec_1/package.yaml\n" +
        "1 step: 1 recorded with less, 1 may be missing something.\n" +
        "Not saved: the storage state, auth.json. EACCES: permission denied.\n" +
        "The trace is saved, without the call ids that open each step in it.\n"
    );
    expect(at.stderr.text).toBe("");
  });

  it("says why a recording failed while its window stays open, once, and how to end, and exits with 1", async () => {
    const { handle, finish, failInWindow } = recorder();
    const at = terminal();
    const run = runUntilEnd(handle, launched, at);
    const started = at.stdout.text;
    const told =
      "The recorder failed: ENOSPC\nThe Recorder window stays open and says why. Close it, or press Ctrl+C here, to end.\n";

    failInWindow({ kind: "failed", reason: "ENOSPC" });
    await expect.poll(() => at.stderr.text).toBe(told);
    at.emit("SIGINT");
    expect(handle.ends).toBe(1);
    finish({ kind: "failed", reason: "ENOSPC" });

    expect(await run).toBe(1);
    expect(at.stderr.text).toBe(told);
    // Not "Saving…": nothing is left to save.
    expect(at.stdout.text).toBe(started);
  });

  it("goes on to the end when the terminal is gone and every write fails", async () => {
    const { handle, finish } = recorder();
    const at = terminal();
    at.stdout.gone = true;
    at.stderr.gone = true;
    const run = runUntilEnd(handle, launched, at);

    at.emit("SIGHUP");
    finish(saved);

    expect(await run).toBe(0);
    expect(handle.ends).toBe(1);
  });

  it.each(["uncaughtException", "unhandledRejection"])(
    "ends the recorder on an error nothing caught (%s), as Ctrl+C does, says what it was, and fails",
    async (event) => {
      const { handle, finish } = recorder();
      const at = terminal();
      const run = runUntilEnd(handle, launched, at);

      at.emit(
        event,
        Object.assign(new Error("boom"), { stack: "Error: boom\n    at here" })
      );
      expect(handle.ends).toBe(1);
      finish(saved);

      expect(await run).toBe(1);
      expect(at.stderr.text).toBe(
        "The recorder hit an error it did not expect, and ends with what it has recorded: Error: boom\n    at here\n"
      );
      expect(at.stdout.text).toContain(
        "Recording package: /p/rec_1/package.yaml\n"
      );
    }
  );

  it("asks for the save before it tells of the error, also for an error that cannot be shown", async () => {
    const { handle, finish } = recorder();
    const at = terminal();
    const run = runUntilEnd(handle, launched, at);

    // No prototype, so no way to turn it into text.
    at.emit("uncaughtException", Object.create(null));
    expect(handle.ends).toBe(1);
    finish(saved);

    expect(await run).toBe(1);
    expect(at.stderr.text).toBe(
      "The recorder hit an error it did not expect, and ends with what it has recorded: an error that cannot be shown\n"
    );
  });

  it("tells an error whose stack and message are no text as one that cannot be shown", async () => {
    const { handle, finish } = recorder();
    const at = terminal();
    const run = runUntilEnd(handle, launched, at);

    at.emit(
      "uncaughtException",
      Object.assign(new Error(), {
        stack: Symbol("stack"),
        message: Symbol("message"),
      })
    );
    expect(handle.ends).toBe(1);
    finish(saved);

    expect(await run).toBe(1);
    expect(at.stderr.text).toBe(
      "The recorder hit an error it did not expect, and ends with what it has recorded: an error that cannot be shown\n"
    );
  });

  it("ends the recorder once for errors that come while it saves, tells each, and still tells the saved recording", async () => {
    const { handle, finish } = recorder();
    const at = terminal();
    const run = runUntilEnd(handle, launched, at);

    at.emit("uncaughtException", new Error("first"));
    at.emit("unhandledRejection", "second");
    at.emit("uncaughtException", new Error("third"));
    expect(handle.ends).toBe(1);
    finish(saved);

    expect(await run).toBe(1);
    expect(at.stderr.text).toContain("second\n");
    expect(at.stderr.text).toContain("third");
    expect(at.stdout.text).toContain(
      "Recording package: /p/rec_1/package.yaml\n"
    );
  });

  it("listens to the process no more once the recorder has ended: an error after it is the process's own", async () => {
    const { handle, finish } = recorder();
    const at = terminal();
    const run = runUntilEnd(handle, launched, at);
    finish(saved);
    await run;

    for (const event of [
      "SIGINT",
      "SIGTERM",
      "SIGHUP",
      "uncaughtException",
      "unhandledRejection",
    ])
      expect(at.listenerCount(event), event).toBe(0);
  });
});
