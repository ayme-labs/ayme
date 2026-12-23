import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startRecorder, type Recorder } from "@ayme-dev/recorder";
import {
  chromium,
  expect,
  test as base,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type Locator,
  type Page,
} from "@playwright/test";

export { expect };

/** This app's folder: a project with Playwright installed. */
export const fixtureProject = fileURLToPath(new URL("..", import.meta.url));

// The built command, found as a project finds it: through the package's bin.
const cliManifest = createRequire(import.meta.url).resolve(
  "@ayme-dev/cli/package.json"
);
const cliCommand = join(
  dirname(cliManifest),
  (
    JSON.parse(await readFile(cliManifest, "utf8")) as {
      bin: Record<string, string>;
    }
  ).bin["ayme"]!
);

/** The recorder window's built files and the toolbar's built script, as the
 * CLI finds them and hands them to the engine. */
const windowPackage = createRequire(import.meta.url);
export const windowFolder = dirname(
  windowPackage.resolve("@ayme-dev/recorder-window/window/index.html")
);
export const toolbarScript = windowPackage.resolve(
  "@ayme-dev/recorder-window/toolbar.js"
);

// A browser's debugging port. It is free when drawn but the browser binds it
// later, so it comes from below 32768: by default Linux hands out port 0 from
// 32768 and macOS from 49152, so no server that asks for port 0 can take it in
// between.
// Random, because agents share developers' machines and two runs of the suite
// rarely draw the same port at once. Another program that picks a fixed port in
// the range can still take it: the browser then starts anyway, and the test's
// connection reaches that program instead.
const pickDebugPort = async (): Promise<number> => {
  const port = 20000 + Math.floor(Math.random() * (32768 - 20000));
  // Only a taken port is worth another draw: any other error, such as running
  // out of file descriptors, would fail every draw and so never end.
  const free = await new Promise<boolean>((resolve, reject) => {
    const server = createNetServer()
      .once("error", (error: NodeJS.ErrnoException) =>
        error.code === "EADDRINUSE" ? resolve(false) : reject(error)
      )
      .listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
  });
  return free ? port : pickDebugPort();
};

/** The fixture pages, served for one test. */
export type FixturePages = {
  /** The address of a page in `app/`, such as `/closes-itself.html`. */
  url(path?: string): string;
  /** Every request so far, in order. */
  readonly requests: readonly { path: string; userAgent: string }[];
};

/** One run of `ayme`, as a child process. */
export type Run = {
  /** Everything it has written to stdout so far. */
  stdout(): string;
  stderr(): string;
  /** Resolves once stdout holds `text`. */
  waitForStdout(text: string): Promise<void>;
  /** Sends the signal the terminal's stop sends. */
  interrupt(): void;
  /** Closes the test's end of the run's output pipes, so its writes fail,
   * and sends it SIGHUP: what a closed terminal does, on pipes. */
  hangUp(): void;
  /** Closes the page at `url` in the recorder's browser, as the person
   * would, over the test's own connection to that browser. */
  closePage(url: string): Promise<void>;
  /** The DevTools protocol address of the browser the run launched, for a
   * connection of the test's own. */
  readonly debugEndpoint: string;
  /** How it ended. */
  readonly exit: Promise<{ code: number | null; signal: string | null }>;
};

/**
 * A person at the recorded browser: input given as raw input events over
 * the test's own connection, so that it reaches the page as a person's does
 * and is no call of the Playwright that records.
 */
export type Person = {
  /** Presses and releases the mouse on the middle of an element. */
  click(target: Locator): Promise<void>;
  /** Presses at one point of the page, moves, and releases at another. */
  drag(from: Point, to: Point): Promise<void>;
  /** The middle of an element, in the page's viewport. */
  middleOf(target: Locator): Promise<Point>;
  /**
   * Waits as a person does between two things: long enough for the page to
   * be a Settled Page and be read. The recorder gives no sign of that yet.
   */
  pause(): Promise<void>;
  /** Clicks twice on the middle of an element, as a double click. */
  doubleClick(
    target: Locator,
    firstClickReached: () => Promise<void>
  ): Promise<void>;
  /** Types text key by key, with a short gap between keys. */
  type(text: string): Promise<void>;
  /** Presses and releases one named key, such as "Enter". */
  press(key: "Enter" | "Escape" | "ArrowDown"): Promise<void>;
};
type Point = { x: number; y: number };

/** The named keys a person presses here, as the DevTools protocol has them. */
const NAMED_KEYS = {
  Enter: { code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Escape: { code: "Escape", windowsVirtualKeyCode: 27 },
  ArrowDown: { code: "ArrowDown", windowsVirtualKeyCode: 40 },
} as const;

/** A recorder started in this process, on a fixture page. */
export type Recording = {
  /** The engine's handle: commands go through it while there is no window. */
  readonly recorder: Recorder;
  /** The recorded page, over the test's own connection to the browser. */
  readonly page: Page;
  readonly person: Person;
  /** The project the recorder runs in, and saves to. */
  readonly projectDir: string;
  /** The person at another page of the recorder's browser, such as one
   * the recorded page opened. */
  personOn(page: Page): Promise<Person>;
  /** The recorder window's address, when `startRecording` was asked to
   * serve it. */
  readonly windowUrl: string | null;
};

/** The page at `url` in a browser the test is connected to, once Playwright
 * knows of it: a moment after the browser lists it. */
export async function pageAt(browser: Browser, url: string): Promise<Page> {
  const find = () =>
    browser
      .contexts()
      .flatMap((context) => context.pages())
      .find((page) => page.url() === url);
  await expect.poll(find).toBeDefined();
  return find()!;
}

/** A person at a page, giving it real input over a DevTools session of
 * the test's own. */
export function personAt(session: CDPSession): Person {
  const mouse = (type: string, at: Point, more: Record<string, unknown> = {}) =>
    session.send("Input.dispatchMouseEvent", {
      type: type as "mouseMoved",
      x: at.x,
      y: at.y,
      button: "none",
      pointerType: "mouse",
      ...more,
    });
  const held = { button: "left", buttons: 1, clickCount: 1 };
  const released = { button: "left", buttons: 0, clickCount: 1 };
  const wait = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms));
  const person: Person = {
    async middleOf(target) {
      await target.scrollIntoViewIfNeeded();
      const box = (await target.boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    },
    async click(target) {
      const at = await person.middleOf(target);
      await mouse("mouseMoved", at);
      await mouse("mousePressed", at, held);
      await wait(70);
      await mouse("mouseReleased", at, released);
    },
    async drag(from, to) {
      await mouse("mouseMoved", from);
      await mouse("mousePressed", from, held);
      await wait(60);
      const steps = 8;
      for (let step = 1; step <= steps; step += 1) {
        await mouse(
          "mouseMoved",
          {
            x: from.x + ((to.x - from.x) * step) / steps,
            y: from.y + ((to.y - from.y) * step) / steps,
          },
          { button: "left", buttons: 1 }
        );
        await wait(15);
      }
      await mouse("mouseReleased", to, released);
    },
    pause: () => wait(1_000),
    async doubleClick(target, firstClickReached) {
      const at = await person.middleOf(target);
      await mouse("mouseMoved", at);
      await mouse("mousePressed", at, held);
      await wait(40);
      await mouse("mouseReleased", at, released);
      await firstClickReached();
      await mouse("mousePressed", at, { ...held, clickCount: 2 });
      await wait(40);
      await mouse("mouseReleased", at, { ...released, clickCount: 2 });
    },
    async type(text) {
      for (const character of text) {
        const key = {
          key: character,
          code: `Key${character.toUpperCase()}`,
          windowsVirtualKeyCode: character.toUpperCase().charCodeAt(0),
        };
        await session.send("Input.dispatchKeyEvent", {
          type: "keyDown",
          ...key,
          text: character,
          unmodifiedText: character,
        });
        await session.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
        await wait(10);
      }
    },
    async press(name) {
      const key = { key: name, ...NAMED_KEYS[name] };
      await session.send("Input.dispatchKeyEvent", { type: "keyDown", ...key });
      await session.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
    },
  };
  return person;
}

/**
 * The Chromium of the Playwright under test, which launches the running
 * browser a recorder attaches to, so that each Playwright version needs only
 * the browser build it installs. It is found in the project folder that
 * AYME_RECORDER_PLAYWRIGHT_PROJECT names as the recorder finds Playwright;
 * without one, the Playwright under test is this app's.
 */
const chromiumUnderTest = ((): typeof chromium => {
  const project = process.env.AYME_RECORDER_PLAYWRIGHT_PROJECT;
  if (!project) return chromium;
  for (const name of ["@playwright/test", "playwright", "playwright-core"])
    for (let dir = resolve(project); ; dir = dirname(dir)) {
      const folder = join(dir, "node_modules", name);
      if (existsSync(folder))
        return (
          createRequire(import.meta.url)(folder) as {
            chromium: typeof chromium;
          }
        ).chromium;
      if (dirname(dir) === dir) break;
    }
  throw new Error(`No Playwright is installed in ${project}.`);
})();

/** A Chromium that runs before the recorder comes, as someone else's: the
 * test launched it, and its connection is another automation client. */
export type RunningBrowser = {
  /** The address of its DevTools protocol. */
  readonly cdpEndpoint: string;
  /** Its one page, over the test's own connection. */
  readonly page: Page;
  readonly context: BrowserContext;
};

export const test = base.extend<{
  /** Which browser `startRecording` records: one the recorder launches, or
   * a running one it attaches to. The project "attach" sets it. */
  recordedBrowser: "launch" | "attach";
  /** Launches a running browser with one page open at `url`. It is closed
   * at the end of the test, after every recorder. */
  runningBrowser: (url: string) => Promise<RunningBrowser>;
  fixturePages: FixturePages;
  /** Runs `ayme` with these arguments in a project folder, with these
   * environment variables added. */
  runRecorder: (
    args: string[],
    options?: { cwd?: string; env?: NodeJS.ProcessEnv }
  ) => Promise<Run>;
  /** Starts a recorder in this process on a fixture page such as
   * `/cart.html`. Its project is a folder of the test's own inside this
   * app, so the app's Playwright is the one it finds; or, when
   * AYME_RECORDER_PLAYWRIGHT_PROJECT names a project with another
   * Playwright installed, a folder of the test's own inside that one. */
  startRecording: (
    path: string,
    options?: {
      /** Serve the recorder window as well. Every recorded page has the
       * toolbar, as the CLI gives it. */
      readonly window?: boolean;
    }
  ) => Promise<Recording>;
}>({
  recordedBrowser: ["launch", { option: true }],

  // eslint-disable-next-line no-empty-pattern
  runningBrowser: async ({}, use) => {
    const closes: (() => Promise<unknown>)[] = [];
    await use(async (url) => {
      const debugPort = await pickDebugPort();
      const cdpEndpoint = `http://127.0.0.1:${debugPort}`;
      const launched = await chromiumUnderTest.launchPersistentContext("", {
        headless: true,
        args: [`--remote-debugging-port=${debugPort}`],
      });
      closes.push(() => launched.close());
      // A person's running browser has no client that answers its dialogs:
      // this launch is the test's, and must not answer them either.
      launched.on("dialog", () => {});
      await launched.pages()[0]!.goto(url);
      // The test's own connection: its page is one this Playwright's
      // `expect` reads, whatever Playwright launched the browser.
      const connection = await chromium.connectOverCDP(cdpEndpoint);
      closes.unshift(() => connection.close());
      const context = connection.contexts()[0]!;
      const page = context.pages().find((open) => open.url() === url);
      if (!page) throw new Error(`No page at ${url} in the running browser.`);
      return { cdpEndpoint, page, context };
    });
    for (const close of closes) await close();
  },

  startRecording: async (
    { fixturePages, recordedBrowser, runningBrowser },
    use,
    testInfo
  ) => {
    const ends: (() => Promise<unknown>)[] = [];
    /** Project folders made inside another project, removed at the end. */
    const madeInside: string[] = [];
    await use(async (path, options = {}) => {
      const shown = {
        toolbar: { script: toolbarScript },
        ...(options.window ? { window: { folder: windowFolder } } : {}),
      };
      const otherPlaywright = process.env.AYME_RECORDER_PLAYWRIGHT_PROJECT;
      const projectDir = otherPlaywright
        ? await mkdtemp(join(otherPlaywright, "recorder-fixture-"))
        : testInfo.outputPath("project");
      await mkdir(projectDir, { recursive: true });
      if (otherPlaywright) madeInside.push(projectDir);
      const url = fixturePages.url(path);
      const personOn = async (other: Page) =>
        personAt(await other.context().newCDPSession(other));
      if (recordedBrowser === "attach") {
        const { cdpEndpoint, page } = await runningBrowser(url);
        const recorder = await startRecorder({
          projectDir,
          browser: { attach: { cdpEndpoint } },
          ...shown,
        });
        ends.push(() => {
          recorder.end();
          return recorder.done.catch(() => {});
        });
        return {
          recorder,
          page,
          person: await personOn(page),
          projectDir,
          personOn,
          windowUrl: recorder.windowUrl,
        };
      }
      const debugPort = await pickDebugPort();
      const recorder = await startRecorder({
        projectDir,
        browser: { launch: { url, headless: true, debugPort } },
        ...shown,
      });
      ends.push(() => {
        recorder.end();
        return recorder.done.catch(() => {});
      });
      // The test's own way into the recorder's browser.
      const browser = await chromium.connectOverCDP(
        `http://127.0.0.1:${debugPort}`
      );
      ends.unshift(() => browser.close());
      // The recorder does not wait for its page to load. A test does.
      const page = await pageAt(browser, url);
      await page.waitForLoadState();
      return {
        recorder,
        page,
        person: await personOn(page),
        projectDir,
        personOn,
        windowUrl: recorder.windowUrl,
      };
    });
    for (const end of ends) await end();
    for (const folder of madeInside)
      await rm(folder, { recursive: true, force: true });
  },

  // eslint-disable-next-line no-empty-pattern
  fixturePages: async ({}, use) => {
    const requests: { path: string; userAgent: string }[] = [];
    const server = createServer((request, response) => {
      const path = new URL(request.url ?? "/", "http://fixture").pathname;
      requests.push({ path, userAgent: request.headers["user-agent"] ?? "" });
      readFile(join(fixtureProject, "app", path === "/" ? "index.html" : path))
        .then((page) => {
          response.setHeader("content-type", "text/html; charset=utf-8");
          response.end(page);
        })
        .catch(() => {
          response.statusCode = 404;
          response.end();
        });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve)
    );
    const { port } = server.address() as AddressInfo;
    await use({
      url: (path = "/") => `http://127.0.0.1:${port}${path}`,
      requests,
    });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  },

  // eslint-disable-next-line no-empty-pattern
  runRecorder: async ({}, use) => {
    const children: ReturnType<typeof spawn>[] = [];
    await use(async (args, { cwd = fixtureProject, env = {} } = {}) => {
      const debugPort = await pickDebugPort();
      const child = spawn(process.execPath, [cliCommand, ...args], {
        cwd,
        env: {
          ...process.env,
          // The tests run where there is no screen.
          AYME_RECORDER_HEADLESS: "1",
          // The test's own way into the recorder's browser.
          AYME_RECORDER_DEBUG_PORT: String(debugPort),
          ...env,
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      children.push(child);
      let stdout = "";
      let stderr = "";
      const waiting: (() => void)[] = [];
      child.stdout!.on("data", (chunk: Buffer) => {
        stdout += chunk.toString();
        for (const check of waiting) check();
      });
      child.stderr!.on("data", (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      const exit = new Promise<{ code: number | null; signal: string | null }>(
        (resolve) =>
          child.on("exit", (code, signal) => {
            resolve({ code, signal });
            for (const check of waiting) check();
          })
      );
      return {
        stdout: () => stdout,
        stderr: () => stderr,
        waitForStdout: (text) =>
          new Promise<void>((resolve, reject) => {
            const check = () => {
              if (stdout.includes(text)) resolve();
              else if (child.exitCode !== null || child.signalCode !== null)
                reject(
                  new Error(
                    `ayme ended before printing "${text}".\nstdout: ${stdout}\nstderr: ${stderr}`
                  )
                );
            };
            waiting.push(check);
            check();
          }),
        interrupt: () => void child.kill("SIGINT"),
        hangUp: () => {
          child.stdout!.destroy();
          child.stderr!.destroy();
          child.kill("SIGHUP");
        },
        debugEndpoint: `http://127.0.0.1:${debugPort}`,
        closePage: async (url) => {
          // The browser's DevTools protocol, over its HTTP endpoints.
          const devtools = `http://127.0.0.1:${debugPort}/json`;
          let pages: { id: string; type: string; url: string }[] = [];
          // The page may only just be on its way to the address.
          await expect
            .poll(async () => {
              const listed = await fetch(`${devtools}/list`);
              pages = ((await listed.json()) as typeof pages).filter(
                ({ type }) => type === "page"
              );
              return pages.map((page) => page.url);
            })
            .toContain(url);
          const { id } = pages.find((page) => page.url === url)!;
          await fetch(`${devtools}/close/${id}`);
        },
        exit,
      };
    });
    // A run a failed test left behind takes its browser with it.
    for (const child of children)
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
  },
});
