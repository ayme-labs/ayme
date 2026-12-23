import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import range from "@ayme-dev/browser/playwright-range.json";
import { RecorderStartError, startRecorder, type RecorderState } from "./index";

// Outside the repository, so no Playwright resolves from it: the engine
// never falls back to one of its own.
let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "ayme-recorder-project-"));
});
afterEach(() => rm(folder, { recursive: true }));

const start = (
  projectDir: string,
  launch: { debugPort?: number; loadStorage?: string } = {}
) =>
  startRecorder({
    projectDir,
    browser: { launch: { url: "about:blank", ...launch } },
  }).catch((error: unknown) => error);

/** Installs a stand-in for Playwright whose Chromium never launches, and
 * says what it was asked to launch with. */
async function installPlaywrightWithoutChromium(
  root: string,
  name: string,
  version = "1.64.0"
) {
  const installed = join(root, "node_modules", name);
  await mkdir(installed, { recursive: true });
  await writeFile(
    join(installed, "package.json"),
    JSON.stringify({ name, version, main: "index.js" })
  );
  await writeFile(
    join(installed, "index.js"),
    `exports.chromium = {
  launch: async (options) => { throw new Error("Cannot launch with " + JSON.stringify(options)); },
  connectOverCDP: async (endpoint, options) => { throw new Error("Cannot connect to " + endpoint + " with " + JSON.stringify(options)); },
};\n`
  );
}

it("fails to start, with a reason, when the project has no Playwright installed", async () => {
  const failure = await start(folder);

  expect(failure).toBeInstanceOf(RecorderStartError);
  expect(failure).toMatchObject({
    reason: "playwright-not-found",
    message: expect.stringContaining(folder),
  });
});

it("fails to start, naming the install, when the project's Playwright cannot be loaded", async () => {
  await installPlaywrightWithoutChromium(folder, "playwright");
  const installed = join(folder, "node_modules", "playwright");
  await rm(join(installed, "index.js"));

  const failure = await start(folder);

  expect(failure).toBeInstanceOf(RecorderStartError);
  expect(failure).toMatchObject({
    reason: "playwright-not-found",
    message: expect.stringMatching(
      /^The Playwright at .+ cannot be loaded \(Error: Cannot find module .+\)\. The recorder uses the project's own Playwright: install it there, for example with "npm install -D @playwright\/test"\.$/
    ),
  });
  expect((failure as Error).message).toContain(installed);
});

it.each(["playwright", "@playwright/test", "playwright-core"])(
  "fails to start, with a reason, when the project's %s cannot launch Chromium",
  async (name) => {
    await installPlaywrightWithoutChromium(folder, name);

    const failure = await start(folder);

    expect(failure).toBeInstanceOf(RecorderStartError);
    expect(failure).toMatchObject({
      reason: "browser-unavailable",
      message: expect.stringMatching(
        /^Playwright could not open Chromium\. Cannot launch with /
      ),
    });
  }
);

it("fails to start, naming the supported range, when the project's Playwright is older than it", async () => {
  await installPlaywrightWithoutChromium(folder, "@playwright/test", "1.61.1");

  const failure = await start(folder);

  expect(failure).toBeInstanceOf(RecorderStartError);
  expect(failure).toMatchObject({
    reason: "playwright-too-old",
    message: `${folder} has Playwright 1.61.1. The recorder needs Playwright ${range.floor} or newer, and is verified on ${range.floor} to ${range.lastVerified}: update the project's Playwright, for example with "npm install -D @playwright/test@latest".`,
  });
});

async function launchOptions(launch: { debugPort?: number } = {}) {
  await installPlaywrightWithoutChromium(folder, "playwright");
  const { message } = (await start(folder, launch)) as RecorderStartError;
  return JSON.parse(message.slice(message.indexOf("{"))) as unknown;
}

it("launches Chromium with a window, and leaves the terminal's signals to its caller", async () => {
  expect(await launchOptions()).toEqual({
    headless: false,
    args: [],
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
});

it("opens the browser's DevTools protocol on the debug port it is given", async () => {
  expect(await launchOptions({ debugPort: 9333 })).toMatchObject({
    args: ["--remote-debugging-port=9333"],
  });
});

it.each([
  {
    name: "is not there",
    content: undefined,
    reason: /^ENOENT: no such file or directory/,
  },
  { name: "is not JSON", content: "cookies", reason: /JSON/ },
  {
    name: "holds no storage state object",
    content: '"other.json"',
    reason: /^it holds a string, not a storage state object\.$/,
  },
])(
  "fails to start, before Chromium is launched, when the storage state file to load $name",
  async ({ content, reason }) => {
    await installPlaywrightWithoutChromium(folder, "playwright");
    const file = join(folder, "state.json");
    if (content !== undefined) await writeFile(file, content);

    const failure = await start(folder, { loadStorage: file });

    expect(failure).toBeInstanceOf(RecorderStartError);
    expect(failure).toMatchObject({ reason: "storage-unreadable" });
    const { message } = failure as RecorderStartError;
    const prefix = `The storage state in ${file} could not be read: `;
    expect(message.startsWith(prefix)).toBe(true);
    expect(message.slice(prefix.length)).toMatch(reason);
  }
);

const attach = (projectDir: string, cdpEndpoint: string) =>
  startRecorder({ projectDir, browser: { attach: { cdpEndpoint } } }).catch(
    (error: unknown) => error
  );

it("attaches to the running browser at the address it is given, leaving its default settings alone", async () => {
  await installPlaywrightWithoutChromium(folder, "playwright");

  const failure = await attach(folder, "http://127.0.0.1:9222");

  expect(failure).toBeInstanceOf(RecorderStartError);
  expect(failure).toMatchObject({
    reason: "browser-unavailable",
    message:
      'Playwright could not connect to the browser at http://127.0.0.1:9222. Cannot connect to http://127.0.0.1:9222 with {"noDefaults":true}',
  });
});

it.each([
  "http://localhost:9222",
  "ws://127.0.0.1:9222/devtools/browser/abc",
  "http://[::1]:9222",
  "http://127.1.2.3:9222/",
])("attaches to a browser on this machine at %s", async (cdpEndpoint) => {
  await installPlaywrightWithoutChromium(folder, "playwright");

  expect(await attach(folder, cdpEndpoint)).toMatchObject({
    message: expect.stringContaining(`Cannot connect to ${cdpEndpoint}`),
  });
});

it.each([
  "http://192.168.1.20:9222",
  "http://example.com:9222",
  "https://127.0.0.1:9222",
  "127.0.0.1:9222",
])(
  "fails to start, as the released recorder does, for an address that is not on this machine or not of the DevTools protocol: %s",
  async (cdpEndpoint) => {
    await installPlaywrightWithoutChromium(folder, "playwright");

    const failure = await attach(folder, cdpEndpoint);

    expect(failure).toBeInstanceOf(RecorderStartError);
    expect(failure).toMatchObject({
      reason: "browser-unavailable",
      message: `The recorder attaches only to a browser on this machine, at an http:// or ws:// address on localhost or 127.0.0.1, such as http://127.0.0.1:9222. It was given ${cdpEndpoint}.`,
    });
  }
);

it("uses the Playwright installed above the project folder, as in a monorepo", async () => {
  await installPlaywrightWithoutChromium(folder, "playwright");
  const projectDir = join(folder, "packages", "app");
  await mkdir(projectDir, { recursive: true });

  expect(await start(projectDir)).toMatchObject({
    reason: "browser-unavailable",
  });
});

/**
 * Installs a stand-in for Playwright whose Chromium opens one page that can
 * never be read: a snapshot of it never comes. `control.holdClick()` plays
 * the page holding a click back. Its contexts start Playwright's recorder as
 * 1.64 does, unless `withRecorder` is false.
 */
async function installPlaywrightWithUnreadablePage(
  root: string,
  { version = "1.64.0", withRecorder = true } = {}
) {
  const installed = join(root, "node_modules", "playwright");
  await mkdir(installed, { recursive: true });
  await writeFile(
    join(installed, "package.json"),
    JSON.stringify({ name: "playwright", version, main: "index.js" })
  );
  await writeFile(
    join(installed, "index.js"),
    `
const emitter = (target) => {
  const listeners = {};
  target.on = (event, listener) => void (listeners[event] ??= []).push(listener);
  target.off = (event, listener) => {
    listeners[event] = (listeners[event] ?? []).filter((one) => one !== listener);
  };
  target.emit = (event, value) => (listeners[event] ?? []).forEach((listener) => listener(value));
  return target;
};
exports.control = {};
exports.chromium = {
  launch: async () => {
    const browser = emitter({ close: async () => {} });
    // Its contexts, as the recorder's dialog listener finds them.
    const contexts = [];
    browser.contexts = () => contexts;
    browser.newContext = async () => {
      const context = emitter({});
      contexts.push(context);
      browser.emit("context", context);
      const frame = { evaluate: async () => undefined, url: () => "http://stand-in.test/" };
      const page = emitter({
        goto: () =>
          exports.control.loading ? new Promise(() => {}) : Promise.resolve(),
        url: () => "http://stand-in.test/",
        mainFrame: () => frame,
        frames: () => [frame],
        ariaSnapshot: () =>
          exports.control.readable
            ? Promise.resolve('- button "Save" [ref=e1]')
            : new Promise(() => {}),
      });
      frame.page = () => page;
      context.pages = () => [page];
      context.addInitScript = async () => {};
      context.exposeBinding = async (name, held) => {
        if (name === "__aymeRecorderHeld")
          exports.control.holdClick = () =>
            held({ page, frame }, { x: 1, y: 1, detail: 1, modifiers: [] });
      };
      exports.control.recorder = [];
      // The context's trace, as the adapter drives it.
      exports.control.tracing = [];
      context.tracing = {
        start: async () => {
          if (exports.control.tracingBroken) throw new Error("No trace here.");
          exports.control.tracing.push("start");
        },
        stop: async (options) => {
          exports.control.tracing.push(options?.path ? "stop, kept" : "stop, thrown away");
          if (options?.path) require("node:fs").writeFileSync(options.path, "a trace");
        },
        group: async (name) => void exports.control.tracing.push("group " + name),
        groupEnd: async () => {},
      };
      if (${withRecorder})
        context._startRecording = async () => {
          if (exports.control.recorderBroken) throw new Error("No recorder here.");
          exports.control.recorder.push("started");
        };
      // Playwright's recorder, as the adapter reaches it to switch its mode.
      const recorder = {
        mode: () => "recording",
        setMode: async (mode) => void exports.control.recorder.push(mode),
      };
      context._connection = {
        toImpl: () => ({ [Symbol("recorderSymbol")]: Promise.resolve(recorder) }),
      };
      context.newPage = async () => {
        context.emit("page", page);
        return page;
      };
      return context;
    };
    return browser;
  },
};
`
  );
  return (
    createRequire(import.meta.url)(installed) as {
      control: {
        holdClick(): void;
        /** Set, Playwright's recorder cannot be started. */
        recorderBroken?: boolean;
        /** Set, the page never finishes loading. */
        loading?: boolean;
        /** Set, the page can be read after all. */
        readable?: boolean;
        /** Set, the trace cannot be started. */
        tracingBroken?: boolean;
        /** What was done to the context's trace, in order. */
        tracing: string[];
        /** What was done to Playwright's recorder, in order: "started", or
         * the mode it was switched to. */
        recorder: string[];
      };
    }
  ).control;
}

// The stock adapter itself, on a page that never answers: the recorder must
// not wait on the browser. The wrap-up's time limit is real time here.
it(
  "takes Finish while the page cannot be read, and ends when the wrap-up time limit has passed",
  { timeout: 20_000 },
  async () => {
    const control = await installPlaywrightWithUnreadablePage(folder);
    const recorder = await startRecorder({
      projectDir: folder,
      browser: { launch: { url: "http://stand-in.test/" } },
    });
    const phases: string[] = [];
    recorder.subscribe(({ state }) => {
      // A phase is told again with each entry: once is enough here.
      if (phases.at(-1) !== state.phase) phases.push(state.phase);
    });
    await expect(recorder.send({ type: "record" })).resolves.toBe("applied");
    // Its "before" snapshot is asked for, and never comes.
    control.holdClick();

    await expect(recorder.send({ type: "finish" })).resolves.toBe("applied");
    expect(phases).toEqual(["notRecording", "recording", "wrappingUp"]);

    await expect(recorder.done).resolves.toEqual({ kind: "empty" });
    // The save did not wait for the page: its trace was stopped all the same.
    expect(control.tracing).toEqual(["start", "stop, kept"]);
  }
);

it("starts while the page at its URL is still loading, and takes Record", async () => {
  const control = await installPlaywrightWithUnreadablePage(folder);
  control.loading = true;
  control.readable = true;

  const recorder = await startRecorder({
    projectDir: folder,
    browser: { launch: { url: "http://stand-in.test/" } },
  });

  await expect(recorder.send({ type: "record" })).resolves.toBe("applied");
  recorder.end();
  await expect(recorder.done).resolves.toEqual({ kind: "empty" });
});

it("fails to start, naming the supported range, when Playwright's recorder is not found", async () => {
  await installPlaywrightWithUnreadablePage(folder, {
    version: "1.67.0",
    withRecorder: false,
  });

  const failure = await start(folder);

  expect(failure).toBeInstanceOf(RecorderStartError);
  expect(failure).toMatchObject({
    reason: "playwright-recorder-not-found",
    message: `The recorder could not find Playwright's own recorder in Playwright 1.67.0, in ${folder}. It needs Playwright ${range.floor} or newer, and is verified on ${range.floor} to ${range.lastVerified}.`,
  });
});

it(
  "records on a Playwright newer than the verified range when it finds Playwright's recorder, and says it is newer from the start",
  { timeout: 20_000 },
  async () => {
    await installPlaywrightWithUnreadablePage(folder, { version: "1.67.0" });
    const recorder = await startRecorder({
      projectDir: folder,
      browser: { launch: { url: "http://stand-in.test/" } },
    });
    let state: RecorderState | undefined;
    recorder.subscribe((update) => (state = update.state));

    const newer = { version: "1.67.0", supportedUpTo: range.lastVerified };
    expect(recorder.playwright).toEqual(newer);
    expect(state?.playwright).toEqual(newer);
    await expect(recorder.send({ type: "record" })).resolves.toBe("applied");
    recorder.end();
    await expect(recorder.done).resolves.toEqual({ kind: "empty" });
  }
);

it.each([
  { version: `${range.floor}.0`, newer: false },
  { version: `${range.lastVerified}.9`, newer: false },
  { version: "2.0.0", newer: true },
])(
  "on Playwright $version, starts, and says it is newer than supported: $newer",
  async ({ version, newer }) => {
    await installPlaywrightWithUnreadablePage(folder, { version });
    const recorder = await startRecorder({
      projectDir: folder,
      browser: { launch: { url: "http://stand-in.test/" } },
    });
    let state: RecorderState | undefined;
    recorder.subscribe((update) => (state = update.state));

    const fact = newer
      ? { version, supportedUpTo: range.lastVerified }
      : undefined;
    expect(recorder.playwright).toEqual(fact);
    expect(state?.playwright).toEqual(fact);
    recorder.end();
    await recorder.done;
  },
  20_000
);

// A request the stock adapter cannot carry out is told, not swallowed:
// Record must not wait until the recorder ends.
it("answers Record 'ignored' and ends 'failed', with the reason, when Playwright's recorder cannot be started", async () => {
  const control = await installPlaywrightWithUnreadablePage(folder);
  control.recorderBroken = true;
  const recorder = await startRecorder({
    projectDir: folder,
    browser: { launch: { url: "http://stand-in.test/" } },
  });

  await expect(recorder.send({ type: "record" })).resolves.toBe("ignored");

  await expect(recorder.done).resolves.toEqual({
    kind: "failed",
    reason: "Recording could not start. No recorder here.",
  });
});

it("answers Record 'ignored' and ends 'failed', with the reason, when the trace cannot be started", async () => {
  const control = await installPlaywrightWithUnreadablePage(folder);
  control.tracingBroken = true;
  const recorder = await startRecorder({
    projectDir: folder,
    browser: { launch: { url: "http://stand-in.test/" } },
  });

  await expect(recorder.send({ type: "record" })).resolves.toBe("ignored");

  await expect(recorder.done).resolves.toEqual({
    kind: "failed",
    reason: "Recording could not start. No trace here.",
  });
});

it("traces from the first Record, through a pause, and starts a new trace after Clear", async () => {
  const control = await installPlaywrightWithUnreadablePage(folder);
  control.readable = true;
  const recorder = await startRecorder({
    projectDir: folder,
    browser: { launch: { url: "http://stand-in.test/" } },
  });
  // The marks of the snapshots are another matter.
  const started = () =>
    control.tracing.filter((done) => !done.startsWith("group"));
  let phase = "";
  recorder.subscribe(({ state }) => {
    phase = state.phase;
  });

  await recorder.send({ type: "record" });
  await recorder.send({ type: "stop" });
  await expect.poll(() => phase).toBe("paused");
  await recorder.send({ type: "continue" });
  expect(started()).toEqual(["start"]);

  await recorder.send({ type: "clear" });
  await expect.poll(() => phase).toBe("notRecording");
  await recorder.send({ type: "record" });
  expect(started()).toEqual(["start", "stop, thrown away", "start"]);

  recorder.end();
  await recorder.done;
});

it("switches Playwright's recorder off and on by its mode, and starts it once", async () => {
  const control = await installPlaywrightWithUnreadablePage(folder);
  control.readable = true;
  const recorder = await startRecorder({
    projectDir: folder,
    browser: { launch: { url: "http://stand-in.test/" } },
  });
  let phase = "";
  recorder.subscribe(({ state }) => {
    phase = state.phase;
  });

  await recorder.send({ type: "record" });
  expect(control.recorder).toEqual(["started"]);

  await recorder.send({ type: "stop" });
  await expect.poll(() => phase).toBe("paused");
  expect(control.recorder).toEqual(["started", "none"]);

  await expect(recorder.send({ type: "continue" })).resolves.toBe("applied");
  expect(control.recorder).toEqual(["started", "none", "recording"]);

  await recorder.send({ type: "clear" });
  await expect.poll(() => phase).toBe("notRecording");
  await expect(recorder.send({ type: "record" })).resolves.toBe("applied");
  expect(control.recorder).toEqual([
    "started",
    "none",
    "recording",
    "none",
    "recording",
  ]);

  recorder.end();
  await expect(recorder.done).resolves.toEqual({ kind: "empty" });
});

it("hands the recorder the window it serves: its handle says where", async () => {
  await installPlaywrightWithUnreadablePage(folder);
  const window = join(folder, "window");
  await mkdir(window);
  await writeFile(join(window, "index.html"), "the recorder's window");
  const recorder = await startRecorder({
    projectDir: folder,
    browser: { launch: { url: "http://stand-in.test/" } },
    window: { folder: window },
  });

  expect(recorder.windowUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
  expect(await (await fetch(recorder.windowUrl!)).text()).toBe(
    "the recorder's window"
  );
  recorder.end();
  await expect(recorder.done).resolves.toEqual({ kind: "empty" });
});

// The guide cannot import the range, so it spells it out: moving the range
// in playwright-range.json fails here until the guide says the same.
it("the guide states the range the recorder names", async () => {
  const guide = await readFile(
    // eslint-disable-next-line package-folder/paths -- the guide belongs to no package.
    new URL("../../../docs/guide/guides/recorder.md", import.meta.url),
    "utf8"
  );

  expect(guide).toContain(
    `needs Playwright ${range.floor} or newer, and is verified on ${range.floor} to ${range.lastVerified}.`
  );
});
