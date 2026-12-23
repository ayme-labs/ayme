import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import {
  chmod,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
  isSyntheticRef,
  StructuralTree,
  SyntheticAriaRefFactory,
} from "@ayme-dev/core/structural-observation";
import { Effect, ManagedRuntime, Queue } from "effect";
import {
  chromium,
  type BrowserContext,
  type Dialog,
  type Frame,
  type Locator,
  type Page,
} from "playwright-core";
import { afterEach, expect, it, vi } from "vitest";
import { projectPlaywright, projectPlaywrightCli } from "@ayme-dev/browser";

import { RecordedBrowser } from "../../../session/application";
import type {
  BrowserRequest,
  BrowserSignal,
  Written,
} from "../../../session/domain";
import {
  labelOf,
  snapshotRef,
  Timeline,
  type ElementLookup,
} from "../../../timeline/domain";
import { startGate } from "../in-page/gate";
import { installGate, startPickingIn } from "./pageFunctions";
import { stockBrowser } from "./stockBrowser";
import { snapshotId } from "../../../../testing/ids";
import { zipText } from "../../../../testing/zip";

// The compatibility suite: the stock adapter on each supported Playwright.
// Each private detail of Playwright the adapter uses has its test here
// (ADR-0077), and every test speaks only the recorded browser's seam:
// requests asked, signals told. CI runs this file once per supported
// Playwright version, and the weekly canary against the newest one.
//
// The Playwright under test is the one installed in the project folder that
// AYME_RECORDER_PLAYWRIGHT_PROJECT names, or else this package's own. To add
// a private detail, add one test that uses `onStockPlaywright`.
//
// The suite runs twice (vitest.compat.config.ts): on a browser the adapter
// launches, and, with AYME_RECORDER_BROWSER=attach, on a browser that is
// already running, with its page open, when the adapter attaches to it. That
// browser is the test's own: it launched it, and its connection is another
// automation client in the recorded browser.
const attaching = process.env.AYME_RECORDER_BROWSER === "attach";

const projectDir =
  process.env.AYME_RECORDER_PLAYWRIGHT_PROJECT ??
  fileURLToPath(new URL("../../../..", import.meta.url));

/** The Chromium of the Playwright under test, which starts the running
 * browser an attaching recorder finds: each version needs only the browser
 * build it installs. The test's own connections use this package's
 * Playwright, which needs no browser to connect. */
const underTest = await Effect.runPromise(projectPlaywright(projectDir));
const { chromium: projectChromium } = underTest.playwright;

/** A recorded browser on stock Playwright, as the engine sees it. */
type Harness = {
  /** Takes the ids a test writes by hand, as the browser's requests carry
   * them. */
  ask(request: Written<BrowserRequest>): Promise<void>;
  /** Everything told so far, in order. */
  readonly told: readonly BrowserSignal[];
  /** Resolves with the first signal told that matches. */
  toldOf<K extends BrowserSignal["kind"]>(
    kind: K,
    matches?: (signal: Extract<BrowserSignal, { kind: K }>) => boolean
  ): Promise<Extract<BrowserSignal, { kind: K }>>;
  /** The recorded page, over the test's own connection to the browser. */
  readonly page: Page;
  /** The address of the served page. */
  readonly url: string;
  /** A person at the recorded browser: raw input over that connection, so
   * that it is no call of the Playwright under test. A count of 2 is the
   * second click of a double click. */
  click(
    target: Locator,
    button?: "left" | "right" | "middle",
    count?: number
  ): Promise<void>;
  /** Closes the layer's scope, as the end of a recorder does. */
  letGo(): Promise<void>;
};

const ends: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const end of ends.splice(0).reverse()) await end();
});

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createNetServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });

/** Serves one page of HTML, and resolves with its address. */
async function serve(html: string): Promise<string> {
  const server = createServer((_, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(`<!doctype html><html><body>${html}</body></html>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  ends.push(
    () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      })
  );
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}

/** Serves one page of HTML, and opens the recorded browser on it, or, to
 * start recording, on a blank page that goes there once Record holds
 * inputs back. `storage` gives the storage state files of a launch, once
 * the page's address is known. */
async function onStockPlaywright(
  html: string,
  {
    startRecording = false,
    storage,
    toolbar,
    fullBuild = false,
  }: {
    startRecording?: boolean;
    toolbar?: { script: string; answer: () => Promise<unknown> };
    /** Attaches to Chromium's own build, as a person's browser is, not its
     * headless shell, which answers a dialog with Cancel as soon as the
     * recorder's connection closes. */
    fullBuild?: boolean;
    storage?: (
      url: string
    ) => Promise<{ loadStorage?: string; saveStorage?: string }>;
  } = {}
): Promise<Harness> {
  const url = await serve(html);
  const debugPort = await freePort();
  const storageFiles = storage ? await storage(url) : {};

  let running: BrowserContext | undefined;
  if (attaching) {
    // Someone else's browser, open on the page before the recorder comes.
    running = await projectChromium.launchPersistentContext("", {
      headless: true,
      ...(fullBuild ? { channel: "chromium" } : {}),
      args: [`--remote-debugging-port=${debugPort}`],
    });
    const open = running;
    ends.push(() => open.close());
    await open.pages()[0]!.goto(url);
  }
  const runtime = ManagedRuntime.make(
    attaching
      ? stockBrowser({
          projectDir,
          cdpEndpoint: `http://127.0.0.1:${debugPort}`,
          ...(toolbar ? { toolbar } : {}),
        })
      : stockBrowser({
          projectDir,
          url,
          headless: true,
          debugPort,
          ...(startRecording ? { startRecording } : {}),
          ...storageFiles,
        })
  );
  ends.push(() => runtime.dispose());
  const browser = await runtime.runPromise(RecordedBrowser);
  const told: BrowserSignal[] = [];
  runtime.runFork(
    Effect.forever(
      Queue.take(browser.signals).pipe(
        Effect.map((signal) => told.push(signal))
      )
    )
  );

  let contexts: BrowserContext[];
  if (running) contexts = [running];
  else {
    const connection = await chromium.connectOverCDP(
      `http://127.0.0.1:${debugPort}`
    );
    ends.push(() => connection.close());
    contexts = connection.contexts();
  }
  const opensAt = startRecording ? "about:blank" : url;
  const page = contexts
    .flatMap((context) => context.pages())
    .find((candidate) => candidate.url() === opensAt);
  if (!page) throw new Error(`No page at ${url} in the recorded browser.`);
  const session = await page.context().newCDPSession(page);
  const mouse = (
    type: string,
    at: { x: number; y: number },
    buttons: number,
    button: "left" | "right" | "middle" = "left",
    clickCount = 1
  ) =>
    session.send("Input.dispatchMouseEvent", {
      type: type as "mouseMoved",
      x: at.x,
      y: at.y,
      button: type === "mouseMoved" ? "none" : button,
      buttons,
      clickCount,
      pointerType: "mouse",
    });

  return {
    ask: (request) =>
      runtime.runPromise(browser.ask(request as BrowserRequest)),
    told,
    url,
    toldOf: async (kind, matches = () => true) => {
      const found = () =>
        told.find(
          (signal): signal is Extract<BrowserSignal, { kind: typeof kind }> =>
            signal.kind === kind && matches(signal as never)
        );
      await expect.poll(found, { timeout: 10_000 }).toBeDefined();
      return found()!;
    },
    page,
    async click(target, button = "left", count = 1) {
      const box = (await target.boundingBox())!;
      const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await mouse("mouseMoved", at, 0);
      const pressed = { left: 1, right: 2, middle: 4 }[button];
      await mouse("mousePressed", at, pressed, button, count);
      await mouse("mouseReleased", at, 0, button, count);
    },
    letGo: () => runtime.dispose(),
  };
}

const BUTTONS = `
  <h1>Orders</h1>
  <button id="first">First</button>
  <button id="second">Second</button>
  <button id="third">Third</button>`;

async function reporting(browser: Harness) {
  await browser.ask({ kind: "reportInteractions", on: true });
  await browser.toldOf("reportingInteractions");
}

/** The line of a report's picture that names its target. */
const namedLine = ({
  target,
}: Extract<BrowserSignal, { kind: "interactionReported" }>["report"]) => {
  const ref = target!.ref ?? target!.ancestors?.[0];
  return target!.tree.split("\n").find((line) => line.includes(`[ref=${ref}]`));
};

/** Whether the Playwright under test holds a left click's report back, to
 * see whether a double click follows (1.63 and later): the page's note of
 * the click then comes before the report. 1.62 reports a click at once,
 * before the page's note of it, and a double click as a revision of its
 * first click's report. */
const holdsClickReports = (() => {
  const [major = 0, minor = 0] = underTest.version.split(".").map(Number);
  return major > 1 || minor >= 63;
})();

/** A link that a click removes when `condition` holds, where Playwright
 * holds the click's report back: its selector then matches nothing by the
 * time the report could be read through it, so only the page's note of the
 * click names the link. On 1.62, whose report comes before the note, the
 * link stays, and its selector names it. */
const linkRemovedOn = (
  condition: string,
  name = "Pull requests",
  id = "inner"
) =>
  `<a href="#a" onclick="event.preventDefault(); if (${holdsClickReports} && ${condition}) this.remove()"><span id="${id}" style="display:inline-block">${name}</span></a>`;
const REMOVED_LINK = linkRemovedOn("true");

it("starts Playwright's recorder, which reports a person's click with its target in its own snapshot", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await reporting(browser);

  await browser.click(browser.page.locator("#second"));

  const { report } = await browser.toldOf("interactionReported");
  expect(report).toMatchObject({
    type: "click",
    selector: expect.stringContaining("Second"),
    target: {
      ref: expect.stringMatching(/^e\d+$/),
      tree: expect.stringContaining(`button "Second"`),
    },
    values: { button: "left", modifiers: 0, clickCount: 1 },
  });
  // The ref names the clicked button in the report's own snapshot.
  expect(report.target!.tree).toMatch(
    new RegExp(`button "Second"[^\\n]*\\[ref=${report.target!.ref}\\]`)
  );
});

it("reports the person's inputs in the order they were given", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await reporting(browser);

  for (const name of ["third", "first", "second", "first"])
    await browser.click(browser.page.locator(`#${name}`));

  await expect
    .poll(
      () =>
        browser.told
          .filter((signal) => signal.kind === "interactionReported")
          .map(({ report }) => report.selector),
      { timeout: 10_000 }
    )
    .toEqual([
      expect.stringContaining("Third"),
      expect.stringContaining("First"),
      expect.stringContaining("Second"),
      expect.stringContaining("First"),
    ]);
});

it("gives each report a snapshot of the shape a public snapshot has", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await reporting(browser);
  await browser.ask({ kind: "takeSnapshot", snapshot: "s1", page: "page_1" });
  const { snapshot } = await browser.toldOf("snapshotTaken");

  await browser.click(browser.page.locator("#third"));

  const { report } = await browser.toldOf("interactionReported");
  // Refs are each snapshot's own, and so are marks of what has focus now.
  const shape = (tree: string) => tree.replaceAll(/ \[(ref=\w+|active)\]/g, "");
  expect(shape(report.target!.tree)).toBe(shape(snapshot.tree));
});

it("hides what Playwright's recorder draws over the page", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await reporting(browser);

  const overlay = browser.page.locator("x-pw-glass");
  await expect.poll(() => overlay.count(), { timeout: 10_000 }).toBe(1);
  expect(
    await overlay.evaluate((element) => getComputedStyle(element).display)
  ).toBe("none");
});

it("reports a click the page held back once, after it is passed on", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  await browser.click(browser.page.locator("#first"));
  const { input } = await browser.toldOf("inputHeld");
  // Playwright's recorder has not seen it yet.
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  expect(browser.told.map(({ kind }) => kind)).not.toContain(
    "interactionReported"
  );

  await browser.ask({ kind: "passOn", input });

  await browser.toldOf("interactionReported");
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  expect(
    browser.told
      .filter((signal) => signal.kind === "interactionReported")
      .map(({ report }) => report.selector)
  ).toEqual([expect.stringContaining("First")]);
});

// Ticket #1765: the page's dialogs are heard on a DevTools session of the
// adapter's own, which answers none.
const DIALOGS = `
  <button id="name" onclick="this.textContent = prompt('Name the list:', 'Shopping') ?? 'No name'">Name</button>
  <button id="delete" onclick="this.textContent = confirm('Delete Milk?') ? 'Deleted' : 'Kept'">Delete</button>
  <button id="chain" onclick="if (confirm('Delete Milk?')) alert('Deleted')">Delete and tell</button>`;

/** The person's answers: the test's own connection keeps each dialog open
 * until the test answers it, as the person would. */
function dialogsOf(page: Page) {
  const open: Dialog[] = [];
  page.on("dialog", (dialog) => open.push(dialog));
  return {
    next: async () => {
      await expect.poll(() => open.length).toBeGreaterThan(0);
      return open.shift()!;
    },
  };
}

async function heldClickOn(browser: Harness, target: string) {
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  await browser.click(browser.page.locator(target));
  const { input } = await browser.toldOf("inputHeld");
  await browser.ask({ kind: "passOn", input });
  return input;
}

/** A person's double click whose two clicks the page holds, not passed on. */
async function heldDoubleClickOn(browser: Harness, target: string) {
  await holding(browser);
  const held = () =>
    browser.told.flatMap((signal) =>
      signal.kind === "inputHeld" ? [signal.input] : []
    );
  await browser.click(browser.page.locator(target));
  await browser.click(browser.page.locator(target), "left", 2);
  await expect.poll(held).toHaveLength(2);
  const [first, second] = held();
  return [first!, second!] as const;
}

it("tells of the dialog a held click opened, leaves it to the person, and answers the passing on with their answer once they gave it", async () => {
  const browser = await onStockPlaywright(DIALOGS);
  const dialogs = dialogsOf(browser.page);
  await reporting(browser);

  const input = await heldClickOn(browser, "#name");

  expect(await browser.toldOf("dialogOpened")).toMatchObject({
    input,
    dialog: { type: "prompt", message: "Name the list:" },
  });
  const dialog = await dialogs.next();
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(browser.told.map(({ kind }) => kind)).not.toContain("inputPassedOn");
  await dialog.accept("Groceries");
  expect(await browser.toldOf("inputPassedOn")).toMatchObject({
    input,
    answer: { answer: "accept", promptText: "Groceries" },
  });
  // The closing first, since the release is answered once the page has
  // handled it.
  expect(
    browser.told
      .map(({ kind }) => kind)
      .filter((kind) => kind === "dialogClosed" || kind === "inputPassedOn")
  ).toEqual(["dialogClosed", "inputPassedOn"]);
  await expect
    .poll(() => browser.page.locator("#name").textContent())
    .toBe("Groceries");
});

// The engine asks for every input still held at once when a wrap-up's time
// is up.
it("tells of each dialog as the one of the held click that opened it, when both clicks were asked for at once", async () => {
  const browser = await onStockPlaywright(DIALOGS);
  const dialogs = dialogsOf(browser.page);
  const inputs = await heldDoubleClickOn(browser, "#delete");

  for (const input of inputs) await browser.ask({ kind: "passOn", input });

  for (const input of inputs) {
    await (await dialogs.next()).dismiss();
    await browser.toldOf("inputPassedOn", (told) => told.input === input);
  }
  expect(
    browser.told.flatMap((signal) =>
      signal.kind === "dialogOpened" ? [signal.input] : []
    )
  ).toEqual(inputs);
});

it("tells of Cancel as the answer to a confirm dialog", async () => {
  const browser = await onStockPlaywright(DIALOGS);
  const dialogs = dialogsOf(browser.page);

  const input = await heldClickOn(browser, "#delete");
  await (await dialogs.next()).dismiss();

  expect(await browser.toldOf("inputPassedOn")).toMatchObject({
    input,
    answer: { answer: "dismiss" },
  });
});

it("waits for no page whose dialog is open: a read of it fails at once, and the pages hold inputs back no more without it", async () => {
  const browser = await onStockPlaywright(DIALOGS);
  const dialogs = dialogsOf(browser.page);
  await heldClickOn(browser, "#delete");
  await browser.toldOf("dialogOpened");

  await browser.ask({
    kind: "takeSnapshot",
    snapshot: "snapshot_1",
    page: "page_1",
  });
  await browser.ask({ kind: "holdInputs", on: false });

  expect(await browser.toldOf("requestFailed")).toMatchObject({
    request: { kind: "takeSnapshot" },
  });
  await browser.toldOf("inputsHeld", ({ on }) => !on);
  await (await dialogs.next()).accept();
});

it("fails the passing on of a held click whose page closed with its dialog open", async () => {
  const browser = await onStockPlaywright(DIALOGS);
  const dialogs = dialogsOf(browser.page);
  await heldClickOn(browser, "#delete");
  await dialogs.next();

  await browser.page.close();

  expect(await browser.toldOf("requestFailed")).toMatchObject({
    request: { kind: "passOn" },
  });
});

it("tells of a second dialog the click opened with the first one and the person's answer to it, which a page closed meanwhile keeps", async () => {
  const browser = await onStockPlaywright(DIALOGS);
  const dialogs = dialogsOf(browser.page);
  const input = await heldClickOn(browser, "#chain");
  await (await dialogs.next()).accept();

  expect(
    await browser.toldOf("dialogOpened", ({ answer }) => answer !== undefined)
  ).toMatchObject({
    input,
    dialog: { type: "confirm", message: "Delete Milk?" },
    answer: { answer: "accept" },
  });
  expect(browser.told.map(({ kind }) => kind)).not.toContain("inputPassedOn");
  await dialogs.next();
  await browser.page.close();

  expect(await browser.toldOf("requestFailed")).toMatchObject({
    request: { kind: "passOn" },
  });
  expect(
    browser.told
      .map(({ kind }) => kind)
      .filter((kind) => kind === "dialogOpened" || kind === "dialogClosed")
  ).toEqual(["dialogOpened", "dialogClosed", "dialogOpened", "dialogClosed"]);
});

it("tells of the 'Leave page?' dialog a held click on a link opened", async () => {
  const browser = await onStockPlaywright(`
    <a id="leave" href="about:blank">Leave</a>
    <script>addEventListener("beforeunload", (event) => event.preventDefault())</script>`);
  const dialogs = dialogsOf(browser.page);
  const input = await heldClickOn(browser, "#leave");

  expect(await browser.toldOf("dialogOpened")).toMatchObject({
    input,
    dialog: { type: "beforeunload" },
  });
  await (await dialogs.next()).dismiss();
  expect(await browser.toldOf("inputPassedOn")).toMatchObject({
    input,
    answer: { answer: "dismiss" },
  });
});

it("switches Playwright's recorder off and on again by its mode", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await reporting(browser);
  const reported = () =>
    browser.told
      .filter((signal) => signal.kind === "interactionReported")
      .map(({ report }) => report.selector);

  await browser.ask({ kind: "reportInteractions", on: false });
  await browser.toldOf("reportingInteractions", ({ on }) => !on);
  await browser.click(browser.page.locator("#first"));
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  expect(reported()).toEqual([]);

  await browser.ask({ kind: "reportInteractions", on: true });
  await expect
    .poll(
      () =>
        browser.told.filter(
          (signal) => signal.kind === "reportingInteractions" && signal.on
        ).length
    )
    .toBe(2);
  await browser.click(browser.page.locator("#second"));
  await expect
    .poll(reported, { timeout: 10_000 })
    .toEqual([expect.stringContaining("Second")]);
});

// The trace (ticket #1274): one trace for a recording, a mark for each
// snapshot, and for each mark the call id the stock trace tool opens it by.
// The tool is run as a reader runs it, on the project's own Playwright; it
// names the flag that picks the phase of a snapshot differently on 1.62 than
// from 1.63.

/** What `expression` gives on the page the stock trace tool opens at
 * the call `callId` of the trace in `file`, in the "after" phase. */
async function stockToolEvaluates(
  file: string,
  callId: string,
  expression: string
) {
  const cli = projectPlaywrightCli(projectDir)!;
  const { version } = JSON.parse(
    await readFile(join(dirname(cli), "package.json"), "utf8")
  ) as { version: string };
  const [major, minor] = version.split(".").map(Number);
  const phase = major === 1 && minor! <= 62 ? "--name" : "--phase";
  // The tool keeps what it has opened in the folder it runs in.
  const cwd = await mkdtemp(join(tmpdir(), "ayme-recorder-compat-"));
  const tool = (...args: string[]) =>
    promisify(execFile)(process.execPath, [cli, "trace", ...args], {
      cwd,
      maxBuffer: 1 << 26,
    }).then(({ stdout }) => stdout);
  try {
    await tool("open", file);
    const output = await tool(
      "snapshot",
      callId,
      phase,
      "after",
      "eval",
      expression
    );
    return JSON.parse(/### Result\n(.*)\n/.exec(output)![1]!) as unknown;
  } finally {
    await tool("close").catch(() => {});
    await rm(cwd, { recursive: true, force: true });
  }
}

const stockToolActions = (file: string) => stockToolList(file, "actions");

const stockToolRequests = (file: string) => stockToolList(file, "requests");

async function stockToolList(file: string, list: "actions" | "requests") {
  const cli = projectPlaywrightCli(projectDir)!;
  const cwd = await mkdtemp(join(tmpdir(), "ayme-recorder-compat-"));
  const tool = (...args: string[]) =>
    promisify(execFile)(process.execPath, [cli, "trace", ...args], {
      cwd,
      maxBuffer: 1 << 26,
    }).then(({ stdout }) => stdout);
  try {
    await tool("open", file);
    return await tool(list);
  } finally {
    await tool("close").catch(() => {});
    await rm(cwd, { recursive: true, force: true });
  }
}

it("traces the recording, marks each snapshot, and gives each mark the call id the stock trace tool opens it by", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await browser.ask({ kind: "startTrace" });
  // The engine asks for a snapshot once the trace is told started.
  await browser.toldOf("traceStarted");

  await browser.page.evaluate(() => {
    document.querySelector("h1")!.textContent = "One";
  });
  await browser.ask({
    kind: "takeSnapshot",
    snapshot: "snapshot_1",
    page: "page_1",
  });
  await browser.toldOf(
    "snapshotTaken",
    ({ snapshot }) => snapshot.id === "snapshot_1"
  );
  await browser.page.evaluate(() => {
    document.querySelector("h1")!.textContent = "Two";
  });
  await browser.ask({
    kind: "takeSnapshot",
    snapshot: "snapshot_2",
    page: "page_1",
  });
  await browser.toldOf(
    "snapshotTaken",
    ({ snapshot }) => snapshot.id === "snapshot_2"
  );
  await browser.ask({ kind: "stopTrace", keep: true });
  const { trace } = await browser.toldOf("traceStopped");

  expect(Object.keys(trace.callIds).sort()).toEqual([
    "snapshot_1",
    "snapshot_2",
  ]);
  // An id of Playwright's own, never a place in the tool's list: the tool
  // reads its argument as a number first.
  for (const callId of Object.values(trace.callIds))
    expect(callId).toMatch(/^[a-z]+@\d+$/);
  const title = "document.querySelector('h1').textContent";
  expect(
    await stockToolEvaluates(
      trace.file,
      trace.callIds[snapshotId("snapshot_1")]!,
      title
    )
  ).toBe("One");
  expect(
    await stockToolEvaluates(
      trace.file,
      trace.callIds[snapshotId("snapshot_2")]!,
      title
    )
  ).toBe("Two");
});

it("keeps no screenshot in the trace, while its DOM snapshots and network log are there", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await browser.ask({ kind: "startTrace" });
  await browser.toldOf("traceStarted");
  await browser.page.reload();
  await browser.page.locator("#first").waitFor();
  await browser.ask({
    kind: "takeSnapshot",
    snapshot: "snapshot_1",
    page: "page_1",
  });
  await browser.toldOf("snapshotTaken");
  // Screenshots are on only for a trace started with them: a page that
  // paints and changes gives the trace frames to keep.
  await browser.page.evaluate(() => {
    document.querySelector("h1")!.textContent = "Changed";
  });
  await browser.page.waitForTimeout(500);
  await browser.ask({ kind: "stopTrace", keep: true });
  const { trace } = await browser.toldOf("traceStopped");

  const events = await zipText(trace.file, "trace.trace");
  // A screenshot is a frame of the page's screencast: the trace names each
  // one it keeps among its events.
  expect(events).not.toContain("screencast-frame");
  // The DOM snapshots and the network log are still there.
  expect(events).toContain("frame-snapshot");
  const { host } = new URL(browser.url);
  expect(await stockToolRequests(trace.file)).toMatch(
    new RegExp(`GET\\s+200\\s+${host.replaceAll(".", "\\.")}\\s`)
  );
});

it.runIf(!attaching)(
  "opens a blank page to start recording, and goes to the URL only once Record holds inputs back, so that the trace holds the first page load",
  { meta: { compatProjects: ["launch"] } },
  async () => {
    const browser = await onStockPlaywright(BUTTONS, { startRecording: true });
    await browser.ask({ kind: "startTrace" });
    await browser.toldOf("traceStarted");
    await browser.ask({ kind: "reportInteractions", on: true });
    await browser.toldOf("reportingInteractions");
    expect(browser.page.url()).toBe("about:blank");

    await browser.ask({ kind: "holdInputs", on: true });
    await browser.toldOf("inputsHeld");
    await expect.poll(() => browser.page.url()).toBe(browser.url);
    await browser.page.locator("#first").waitFor();
    await browser.page.evaluate("window.stayed = true");
    // Holding again, as after Stop and Continue, goes nowhere.
    await browser.ask({ kind: "holdInputs", on: false });
    await browser.toldOf("inputsHeld", ({ on }) => !on);
    await browser.ask({ kind: "holdInputs", on: true });
    await expect
      .poll(
        () =>
          browser.told.filter(
            (signal) => signal.kind === "inputsHeld" && signal.on
          ).length
      )
      .toBe(2);
    expect(await browser.page.evaluate("window.stayed")).toBe(true);

    await browser.ask({ kind: "stopTrace", keep: true });
    const { trace } = await browser.toldOf("traceStopped");
    // The page's own load, as the tool lists it: by its host and path.
    const { host } = new URL(browser.url);
    expect(await stockToolRequests(trace.file)).toMatch(
      new RegExp(`GET\\s+200\\s+${host.replaceAll(".", "\\.")}\\s`)
    );
  }
);

it("tells of a trace that is kept, and of none that is thrown away, and starts a new one after it that holds nothing of the one thrown away", async () => {
  const browser = await onStockPlaywright(
    `${BUTTONS}<input id="secret" type="password" />`
  );
  await browser.ask({ kind: "startTrace" });
  await browser.toldOf("traceStarted");
  await browser.page.fill("#secret", "typed-before-clear");
  await browser.ask({
    kind: "takeSnapshot",
    snapshot: "snapshot_0",
    page: "page_1",
  });
  await browser.toldOf("snapshotTaken");
  await browser.page.fill("#secret", "");
  // Each request is asked when the last is told: the adapter orders none.
  await browser.ask({ kind: "stopTrace", keep: false });
  await browser.toldOf("traceDiscarded");
  await browser.ask({ kind: "startTrace" });
  await expect
    .poll(
      () => browser.told.filter((signal) => signal.kind === "traceStarted"),
      { timeout: 10_000 }
    )
    .toHaveLength(2);
  await browser.ask({
    kind: "takeSnapshot",
    snapshot: "snapshot_1",
    page: "page_1",
  });
  // The engine stops the trace once its snapshots are in.
  await browser.toldOf(
    "snapshotTaken",
    ({ snapshot }) => snapshot.id === "snapshot_1"
  );

  await browser.ask({ kind: "stopTrace", keep: true });

  const { trace } = await browser.toldOf("traceStopped");
  expect(Object.keys(trace.callIds)).toEqual(["snapshot_1"]);
  const events = await zipText(trace.file, "trace.trace");
  expect(events).toContain("snapshot_1");
  expect(events).not.toContain("snapshot_0");
  expect(events).not.toContain("typed-before-clear");
  expect(
    browser.told.filter((signal) => signal.kind === "traceStopped")
  ).toHaveLength(1);
  expect(
    browser.told.filter((signal) => signal.kind === "requestFailed")
  ).toEqual([]);
});

it("counts no mark against the next trace for a read that began before its trace was thrown away", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await browser.ask({ kind: "startTrace" });
  await browser.toldOf("traceStarted");
  // The page is busy for a while, so the read waits for it: the engine
  // gives up on such a read and goes on, as a Clear then a Record do here.
  await browser.page.evaluate(() =>
    setTimeout(() => {
      const until = Date.now() + 3_000;
      while (Date.now() < until);
    })
  );
  await browser.page.waitForTimeout(100);
  await browser.ask({
    kind: "takeSnapshot",
    snapshot: "snapshot_0",
    page: "page_1",
  });
  await browser.ask({ kind: "stopTrace", keep: false });
  await browser.toldOf("traceDiscarded");
  // The read is still under way as the next trace starts.
  expect(browser.told.map((signal) => signal.kind)).not.toContain(
    "snapshotTaken"
  );
  await browser.ask({ kind: "startTrace" });
  await expect
    .poll(
      () => browser.told.filter((signal) => signal.kind === "traceStarted"),
      { timeout: 10_000 }
    )
    .toHaveLength(2);
  await browser.toldOf(
    "snapshotTaken",
    ({ snapshot }) => snapshot.id === "snapshot_0"
  );
  await browser.ask({
    kind: "takeSnapshot",
    snapshot: "snapshot_1",
    page: "page_1",
  });
  await browser.toldOf(
    "snapshotTaken",
    ({ snapshot }) => snapshot.id === "snapshot_1"
  );
  await browser.ask({ kind: "stopTrace", keep: true });

  const { trace } = await browser.toldOf("traceStopped");
  expect(Object.keys(trace.callIds)).toEqual(["snapshot_1"]);
});

// The temp folder (#1714, #1720): a kept trace is in a folder of its own
// there, which only the recorder's user can open; the store removes the
// trace it is handed, and the adapter every trace's folder once its scope
// closes, after any save. os.tmpdir() reads TMPDIR on each call, so the
// adapter's temp files land in a folder the test gives it.

/** Runs `use` with the system temp folder set to a fresh one, which it
 * gets, and puts the temp folder back after. */
async function inTempFolder(use: (folder: string) => Promise<void>) {
  const folder = await mkdtemp(join(tmpdir(), "ayme-tmp-"));
  // Put back through Vitest, which deletes a TMPDIR that was unset, as on
  // Linux: assigned back, `undefined` would become the folder "undefined".
  vi.stubEnv("TMPDIR", folder);
  try {
    await use(folder);
  } finally {
    vi.unstubAllEnvs();
    await chmod(folder, 0o700);
    await rm(folder, { recursive: true, force: true });
  }
}

/** What the recorder left in the temp folder. */
const leftIn = async (folder: string) =>
  (await readdir(folder)).filter((name) => name.startsWith("ayme-recorder-"));

/** A kept trace, as the engine is told of it. */
async function keptTrace(browser: Harness) {
  await browser.ask({ kind: "stopTrace", keep: true });
  return (await browser.toldOf("traceStopped")).trace;
}

it("keeps a trace in a folder of its own that only its user can open, gone with the scope once the store removed the trace", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await browser.ask({ kind: "startTrace" });
  await browser.toldOf("traceStarted");

  await inTempFolder(async (folder) => {
    const trace = await keptTrace(browser);

    // It holds the pages' snapshots and network, in a shared temp folder.
    expect(dirname(dirname(trace.file))).toBe(folder);
    expect((await stat(dirname(trace.file))).mode & 0o777).toBe(0o700);
    // As the store removes the file it is handed.
    await rm(trace.file);
    await browser.letGo();
    expect(await leftIn(folder)).toEqual([]);
  });
});

it("removes with its scope a trace it told of that nothing took, as one told after the save went on without it", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await browser.ask({ kind: "startTrace" });
  await browser.toldOf("traceStarted");

  await inTempFolder(async (folder) => {
    const trace = await keptTrace(browser);
    await browser.letGo();

    expect(existsSync(trace.file)).toBe(false);
    expect(await leftIn(folder)).toEqual([]);
  });
});

it("lets go all the same when a trace's folder cannot be removed", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await browser.ask({ kind: "startTrace" });
  await browser.toldOf("traceStarted");

  await inTempFolder(async (folder) => {
    await keptTrace(browser);
    // Nothing in the temp folder can be removed now.
    await chmod(folder, 0o500);

    await expect(browser.letGo()).resolves.toBeUndefined();
  });
});

it("leaves no trace in the temp folder when its scope closes while the trace is being written", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await browser.ask({ kind: "startTrace" });
  await browser.toldOf("traceStarted");

  await inTempFolder(async (folder) => {
    await browser.ask({ kind: "stopTrace", keep: true });
    // The trace's folder is made before Playwright writes the trace into it.
    await expect
      .poll(async () => (await leftIn(folder)).length, {
        timeout: 10_000,
        interval: 1,
      })
      .toBe(1);
    await browser.letGo();

    // Whichever ended first, the writing or the scope, the trace was handed
    // to nothing: it goes with the scope.
    await expect.poll(() => leftIn(folder), { timeout: 5_000 }).toEqual([]);
  });
});

// The storage state (ticket #1356): --load-storage and --save-storage make
// the library calls Playwright's own codegen makes, on the recorded context.
// Playwright reads the local storage of an origin no page is at from a page
// of its own, which it tells of to no listener: no page is told opened.
it.skipIf(attaching)(
  "loads the storage state file into the recorded context, and saves the context's to the file asked for, with the local storage of an origin no page is at, telling of no page",
  { meta: { compatProjects: ["launch"] } },
  async () => {
    const folder = await mkdtemp(join(tmpdir(), "ayme-recorder-storage-"));
    ends.push(() => rm(folder, { recursive: true, force: true }));
    const saved = join(folder, "saved.json");
    const browser = await onStockPlaywright(BUTTONS, {
      storage: async (url) => {
        const loaded = join(folder, "loaded.json");
        await writeFile(
          loaded,
          JSON.stringify({
            cookies: [
              {
                name: "session",
                value: "s3cret",
                domain: "127.0.0.1",
                path: "/",
                expires: -1,
                httpOnly: false,
                secure: false,
                sameSite: "Lax",
              },
            ],
            origins: [
              {
                origin: new URL(url).origin,
                localStorage: [{ name: "user", value: "ada" }],
              },
            ],
          })
        );
        return { loadStorage: loaded, saveStorage: saved };
      },
    });
    expect(
      await browser.page.evaluate(() => [
        document.cookie,
        localStorage.getItem("user"),
      ])
    ).toEqual(["session=s3cret", "ada"]);
    await browser.page.evaluate(() => localStorage.setItem("theme", "dark"));
    // Another origin of the same server: no page is left at the first one.
    const elsewhere = new URL(browser.url);
    elsewhere.hostname = "localhost";
    await browser.page.goto(elsewhere.href);
    const pagesTold = () =>
      browser.told.filter(
        (signal) => signal.kind === "pageOpened" || signal.kind === "pageClosed"
      ).length;
    const before = pagesTold();

    await browser.ask({ kind: "saveStorage" });
    await browser.toldOf("storageSaved");

    const state = JSON.parse(await readFile(saved, "utf8")) as {
      cookies: unknown[];
      origins: unknown[];
    };
    expect(state.cookies).toContainEqual(
      expect.objectContaining({
        name: "session",
        value: "s3cret",
        domain: "127.0.0.1",
      })
    );
    expect(state.origins).toContainEqual(
      expect.objectContaining({
        origin: new URL(browser.url).origin,
        localStorage: expect.arrayContaining([
          { name: "user", value: "ada" },
          { name: "theme", value: "dark" },
        ]),
      })
    );
    expect(pagesTold()).toBe(before);
  }
);

it.skipIf(attaching)(
  "tells that the storage state could not be saved, with the system's error, when the file cannot be written",
  { meta: { compatProjects: ["launch"] } },
  async () => {
    const folder = await mkdtemp(join(tmpdir(), "ayme-recorder-storage-"));
    ends.push(() => rm(folder, { recursive: true, force: true }));
    // A file where the storage file's folder would be.
    await writeFile(join(folder, "not-a-folder"), "");
    const saved = join(folder, "not-a-folder", "saved.json");
    const browser = await onStockPlaywright(BUTTONS, {
      storage: async () => ({ saveStorage: saved }),
    });

    await browser.ask({ kind: "saveStorage" });

    const failed = await browser.toldOf("requestFailed");
    expect(failed.request).toEqual({ kind: "saveStorage" });
    expect(failed.reason).toMatch(/ENOTDIR|EEXIST/);
  }
);

it("starts a document the page goes to with the gate as it was last set", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  await browser.page.goto(`${browser.page.url()}?next`);
  await browser.click(browser.page.locator("#first"));

  await browser.toldOf("inputHeld");
});

it("tells of a held click whose document is gone, and never sends it to the next", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  await browser.click(browser.page.locator("#first"));
  const { input } = await browser.toldOf("inputHeld");

  await browser.page.goto(`${browser.page.url()}?next`);
  await browser.page.evaluate(() => {
    (window as unknown as { clicks: number }).clicks = 0;
    document.addEventListener(
      "click",
      () => ((window as unknown as { clicks: number }).clicks += 1),
      true
    );
  });
  await browser.ask({ kind: "passOn", input });

  await browser.toldOf("inputGone", (gone) => gone.input === input);
  expect(browser.told.map(({ kind }) => kind)).not.toContain("inputPassedOn");
  expect(await browser.page.evaluate("window.clicks")).toBe(0);

  // No report of it is awaited: the next click's report is named from that
  // click's own note, where Playwright holds the report back.
  await browser.page.evaluate(
    (link) => document.body.insertAdjacentHTML("beforeend", link),
    REMOVED_LINK
  );
  await browser.click(browser.page.locator("#inner"));
  const next = await browser.toldOf(
    "inputHeld",
    (told) => told.input !== input
  );
  await browser.ask({ kind: "passOn", input: next.input });
  // Playwright reported the page going to `?next` before it.
  const { report } = await browser.toldOf(
    "interactionReported",
    (told) => told.report.type === "click"
  );
  expect(namedLine(report)).toMatch(/link "Pull requests"/);
});

it("holds a right-click by its context menu event until it is sent on: the page then gets it once, and Playwright reports a click of the right button", async () => {
  const browser = await onStockPlaywright(`${BUTTONS}
    <script>
      window.events = [];
      for (const type of ["contextmenu", "auxclick", "click"])
        document.addEventListener(type, (event) => {
          event.preventDefault();
          window.events.push(type + " " + event.button);
        });
    </script>`);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  await browser.click(browser.page.locator("#second"), "right");
  const { input } = await browser.toldOf("inputHeld");
  // The release reaches the page as it comes; the context menu event waits.
  expect(await browser.page.evaluate("window.events")).toEqual(["auxclick 2"]);
  await browser.ask({ kind: "passOn", input });
  await browser.toldOf("inputPassedOn", (told) => told.input === input);

  expect(await browser.page.evaluate("window.events")).toEqual([
    "auxclick 2",
    "contextmenu 2",
  ]);
  const { report } = await browser.toldOf("interactionReported");
  expect(report).toMatchObject({
    type: "click",
    selector: expect.stringContaining("Second"),
    values: { button: "right" },
  });
});

it("holds a middle click by its auxclick until it is sent on: the page then gets it once, and Playwright reports a click of the middle button", async () => {
  const browser = await onStockPlaywright(`${BUTTONS}
    <script>
      window.events = [];
      for (const type of ["auxclick", "click"])
        document.addEventListener(type, (event) => {
          event.preventDefault();
          window.events.push(type + " " + event.button);
        });
    </script>`);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  await browser.click(browser.page.locator("#second"), "middle");
  const { input, held } = await browser.toldOf("inputHeld");
  expect(held).toEqual({ kind: "click", count: 1, button: "middle" });
  expect(await browser.page.evaluate("window.events")).toEqual([]);
  await browser.ask({ kind: "passOn", input });
  await browser.toldOf("inputPassedOn", (told) => told.input === input);

  expect(await browser.page.evaluate("window.events")).toEqual(["auxclick 1"]);
  const { report } = await browser.toldOf("interactionReported");
  expect(report).toMatchObject({
    type: "click",
    selector: expect.stringContaining("Second"),
    values: { button: "middle" },
  });
});

it("holds a middle click on a checkbox and on a radio, and sends it on without checking either: Playwright reports it as a check or an uncheck that names no button", async () => {
  const browser = await onStockPlaywright(`
    <label><input type="checkbox" id="box"> Box</label>
    <label><input type="radio" id="dot" name="dot"> Dot</label>
    <script>
      window.events = [];
      for (const type of ["auxclick", "click"])
        document.addEventListener(type, (event) =>
          window.events.push(type + " " + event.button + " " + event.target.id));
    </script>`);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  const sentOn = new Set<unknown>();
  for (const [id, name] of [
    ["box", "checkbox"],
    ["dot", "radio"],
  ] as const) {
    await browser.click(browser.page.locator(`#${id}`), "middle");
    const { input, held } = await browser.toldOf(
      "inputHeld",
      (told) => !sentOn.has(told.input)
    );
    expect(held).toEqual({ kind: "click", count: 1, button: "middle" });
    sentOn.add(input);
    await browser.ask({ kind: "passOn", input });
    await browser.toldOf("inputPassedOn", (told) => told.input === input);

    const { report } = await browser.toldOf(
      "interactionReported",
      (told) => told.report.selector?.includes(name) === true
    );
    expect(report.type).toBe("uncheck");
    expect(report.values["button"]).toBeUndefined();
    expect(await browser.page.locator(`#${id}`).isChecked()).toBe(false);
  }
  expect(await browser.page.evaluate("window.events")).toEqual([
    "auxclick 1 box",
    "auxclick 1 dot",
  ]);
});

it.runIf(attaching)(
  "lets go of a browser it attached to as it found it: open, its page where it was, and Playwright's recorder no longer acting on it",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(`${BUTTONS}
      <script>
        window.events = [];
        for (const type of ["mousedown", "contextmenu", "click"])
          document.addEventListener(type, (event) =>
            window.events.push(type + " " + event.button));
      </script>`);
    await reporting(browser);
    await browser.ask({ kind: "holdInputs", on: true });
    await browser.toldOf("inputsHeld");
    const url = browser.page.url();

    await browser.letGo();

    expect(browser.page.isClosed()).toBe(false);
    expect(browser.page.url()).toBe(url);
    // A right click and a left click reach the page, each once: nothing
    // holds them back or takes them any more.
    await browser.page.locator("#first").click({ button: "right" });
    await browser.page.locator("#first").click();
    await expect
      .poll(() => browser.page.evaluate("window.events"))
      .toEqual(["mousedown 2", "contextmenu 2", "mousedown 0", "click 0"]);
    // Playwright's recorder leaves no mark that makes every element look
    // clickable.
    expect(
      await browser.page.evaluate(() =>
        document.body.getAttribute("data-pw-cursor")
      )
    ).toBeNull();
  }
);

/** A page that notes each press and click it gets, by its target's id. */
const NOTING = `${BUTTONS}
  <script>
    window.events = [];
    for (const type of ["mousedown", "click"])
      document.addEventListener(type, (event) =>
        window.events.push(type + " " + event.target.id));
  </script>`;

/** A document of the served page that calls `confirm()` as it loads: the
 * one at `?dialog`, or at `?frame` inside the one at `?framed` or
 * `?masked`. The one at `?masked` replaces `Array.from` as Prototype.js 1.6
 * and 1.7 do, whose `$A` takes no mapping function, and `window.frames`. */
const CONFIRMS_AS_IT_LOADS = `${NOTING}
  <script>
    if (location.search === "?dialog" || location.search === "?frame")
      confirm("Leave?");
    if (location.search === "?masked") {
      Array.from = (items) => Array.prototype.slice.call(items);
      window.frames = [];
    }
    if (location.search === "?framed" || location.search === "?masked")
      document.write('<iframe src="?frame"></iframe>');
  </script>`;

/** Well under the 5 seconds letting go waited for a page whose dialog was
 * open. */
const AT_ONCE_MS = 2_500;

/** A person's click and another client's Playwright click each reach the
 * document once: a gate left on lets the press through and swallows the
 * click, while Playwright's `click()` still succeeds. */
async function clicksReach(browser: Harness, frame: Frame) {
  await frame.evaluate("window.events = []");
  await browser.click(frame.locator("#first"));
  await frame.locator("#second").click();
  await expect
    .poll(() => frame.evaluate("window.events"))
    .toEqual([
      "mousedown first",
      "click first",
      "mousedown second",
      "click second",
    ]);
}

/** Lets go while `dialog` is open, or one that opens as it lets go, then
 * the person answers Cancel: the page takes clicks again, in each of
 * `frames`, and letting go waited for none of it. */
async function letGoBehind(
  browser: Harness,
  dialog: Dialog | (() => Promise<Dialog>),
  frames: () => Frame[] = () => [browser.page.mainFrame()]
) {
  const start = Date.now();
  await browser.letGo();
  const took = Date.now() - start;

  await (typeof dialog === "function" ? await dialog() : dialog).dismiss();
  await browser.page.waitForLoadState();
  for (const frame of frames()) await clicksReach(browser, frame);
  expect(took).toBeLessThan(AT_ONCE_MS);
}

/** Goes to a document of the served page that opens a dialog as it loads,
 * and resolves with the dialog once the recorder knows of it: a read of
 * its page fails at once. */
async function toDialogAsItLoads(
  browser: Harness,
  dialogs: ReturnType<typeof dialogsOf>,
  search: string
) {
  await browser.page.goto(`${browser.url}${search}`, { waitUntil: "commit" });
  const dialog = await dialogs.next();
  await browser.ask({
    kind: "takeSnapshot",
    snapshot: "snapshot_1",
    page: "page_1",
  });
  await browser.toldOf("requestFailed");
  return dialog;
}

it.runIf(attaching)(
  "lets go at once of a page whose dialog a held click opened, which takes clicks again once the dialog is answered",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(`${DIALOGS}${NOTING}`, {
      fullBuild: true,
    });
    const dialogs = dialogsOf(browser.page);
    await reporting(browser);
    await heldClickOn(browser, "#delete");

    await letGoBehind(browser, await dialogs.next());

    expect(await browser.page.locator("#delete").textContent()).toBe("Kept");
  }
);

// The second click of a double click is held while the first is passed on,
// and opens the dialog.
it.runIf(attaching)(
  "drops a click held behind the dialog when it lets go, so that the page takes clicks again once the dialog is answered",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(`${DIALOGS}${NOTING}`, {
      fullBuild: true,
    });
    const dialogs = dialogsOf(browser.page);
    const [input] = await heldDoubleClickOn(browser, "#delete");
    await browser.ask({ kind: "passOn", input });

    await letGoBehind(browser, await dialogs.next());
  }
);

/** A page that notes each click and double click it gets, with its count. */
const COUNTING = `${NOTING}
  <script>
    window.clicks = [];
    for (const type of ["click", "dblclick"])
      document.addEventListener(type, (event) =>
        window.clicks.push(type + " " + event.detail));
  </script>`;

// A document's gate passes on one held input at a time.
it.runIf(attaching)(
  "passes on both held clicks of a double click in order when it lets go, so that the page gets the double click and takes clicks again",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(COUNTING);
    await heldDoubleClickOn(browser, "#third");

    await browser.letGo();

    expect(await browser.page.evaluate("window.clicks")).toEqual([
      "click 1",
      "click 2",
      "dblclick 2",
    ]);
    await clicksReach(browser, browser.page.mainFrame());
  }
);

// As the engine does when a wrap-up's time is up: it asks for every input
// still held at once, and waits for none before it lets go.
it.runIf(attaching)(
  "passes on both held clicks of a double click in order when both were asked for at once and it lets go meanwhile, so that the page gets the double click and takes clicks again",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(COUNTING);
    const [first, second] = await heldDoubleClickOn(browser, "#third");
    await browser.ask({ kind: "holdInputs", on: false });
    await browser.toldOf("inputsHeld", ({ on }) => !on);
    await browser.ask({ kind: "passOn", input: first });
    await browser.ask({ kind: "passOn", input: second });

    await browser.letGo();

    expect(await browser.page.evaluate("window.clicks")).toEqual([
      "click 1",
      "click 2",
      "dblclick 2",
    ]);
    await clicksReach(browser, browser.page.mainFrame());
  }
);

/** A page that notes its presses and clicks, with itself in a frame. */
const WITH_FRAME = `${NOTING}
  <script>
    if (location.search !== "?frame")
      document.write('<iframe src="?frame"></iframe>');
  </script>`;

async function pageAndFrame(browser: Harness) {
  await expect.poll(() => browser.page.frames().length).toBe(2);
  const [page, frame] = browser.page.frames();
  await frame!.locator("#third").waitFor();
  return [page!, frame!] as const;
}

// The page and its frames share one mouse.
it.runIf(attaching)(
  "passes on a click held in the page and one held in its frame one after the other when it lets go, so that each gets its click",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(WITH_FRAME);
    const documents = await pageAndFrame(browser);
    await holding(browser);
    for (const document of documents)
      await browser.click(document.locator("#third"));
    await expect
      .poll(() => browser.told.filter(({ kind }) => kind === "inputHeld"))
      .toHaveLength(2);

    await browser.letGo();

    for (const document of documents)
      expect(
        (await document.evaluate<string[]>("window.events")).filter((event) =>
          event.startsWith("click")
        )
      ).toEqual(["click third"]);
    for (const document of documents) await clicksReach(browser, document);
  }
);

/** A page that says so on the console as it takes a click, and is then busy
 * for a while: what comes meanwhile waits behind it. */
const BUSY_ON_CLICK = `${NOTING}
  <script>
    window.busyFor = 400;
    document.addEventListener("click", () => {
      console.log("busy");
      for (const end = Date.now() + window.busyFor; Date.now() < end; );
    });
  </script>`;

// Nothing is left to pass on what a gate holds from then on, and a gate that
// still waits for a held input would go on holding every click.
it.runIf(attaching)(
  "leaves a click the person gives while it lets go to the page, which takes clicks again",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(BUSY_ON_CLICK);
    await holding(browser);
    for (const id of ["#first", "#second", "#first", "#second"])
      await browser.click(browser.page.locator(id));
    await expect
      .poll(() => browser.told.filter(({ kind }) => kind === "inputHeld"))
      .toHaveLength(4);
    const at = (await browser.page.locator("#third").boundingBox())!;

    const firstClick = browser.page.waitForEvent("console");
    const letGo = browser.letGo();
    await firstClick;
    await browser.page.mouse.click(at.x + 5, at.y + 5);
    await letGo;

    const events = await browser.page.evaluate<string[]>("window.events");
    expect(events.filter((event) => event.startsWith("click")).sort()).toEqual([
      "click first",
      "click first",
      "click second",
      "click second",
      "click third",
    ]);
    await browser.page.evaluate("window.busyFor = 0");
    await clicksReach(browser, browser.page.mainFrame());
  }
);

// The page handles the click before the calls that put it back, and what it
// tells of the click comes after them. letGoOrders.integration.test.ts goes
// through the other orders.
it.runIf(attaching)(
  "passes on a click that a busy page tells of only as it lets go, so that the page gets it and takes clicks again",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(NOTING);
    await holding(browser);
    const at = (await browser.page.locator("#third").boundingBox())!;
    const busy = browser.page.waitForEvent("console");
    const done = browser.page.evaluate(() => {
      console.log("busy");
      for (const end = Date.now() + 500; Date.now() < end;);
    });
    await busy;

    const clicked = browser.page.mouse.click(at.x + 5, at.y + 5);
    await browser.letGo();
    await Promise.all([done, clicked]);

    const events = await browser.page.evaluate<string[]>("window.events");
    expect(events.filter((event) => event.startsWith("click"))).toEqual([
      "click third",
    ]);
    await clicksReach(browser, browser.page.mainFrame());
  }
);

/** Opens another page behind the recorded one, busy for `ms` from when the
 * result is called: letting go waits for it. */
async function busyPage(browser: Harness, ms: number) {
  const busy = await browser.page.context().newPage();
  await busy.goto(browser.url);
  await browser.page.bringToFront();
  return () =>
    busy.evaluate((ms) => {
      setTimeout(() => {
        for (const end = Date.now() + ms; Date.now() < end;);
      });
    }, ms);
}

/** Opens a tab from the recorded page whose address answers only once the
 * result is called, which resolves with the tab once it has loaded. */
async function tabThatLoadsLater(browser: Harness) {
  let answer: () => void;
  let answered = false;
  const asked = new Promise<void>((resolve) => {
    const server = createServer((_, response) => {
      answer = () => {
        response.setHeader("content-type", "text/html; charset=utf-8");
        response.end(`<!doctype html><html><body>${NOTING}</body></html>`);
      };
      if (answered) answer();
      resolve();
    }).listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      void browser.page.evaluate(
        (url) => void window.open(url),
        `http://127.0.0.1:${port}/`
      );
    });
    ends.push(
      () =>
        new Promise((closed) => {
          server.closeAllConnections();
          server.close(closed);
        })
    );
  });
  const opened = browser.page.context().waitForEvent("page");
  await asked;
  return async () => {
    answered = true;
    answer();
    const tab = await opened;
    await tab.waitForLoadState();
    return tab;
  };
}

/** A person's click on a tab, or a frame of one, reaches it, as
 * `clicksReach` has it. */
async function clicksReachTab(tab: Page | Frame) {
  await tab.locator("#first").click();
  await expect
    .poll(() => tab.evaluate("window.events"))
    .toEqual(["mousedown first", "click first"]);
}

// Playwright tells of a tab once its address answers.
it.runIf(attaching)(
  "leaves a tab that loads while clicks are passed on as it lets go taking clicks",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(BUSY_ON_CLICK);
    await holding(browser);
    const loads = await tabThatLoadsLater(browser);
    for (const id of ["#first", "#second", "#first", "#second"])
      await browser.click(browser.page.locator(id));
    await expect
      .poll(() => browser.told.filter(({ kind }) => kind === "inputHeld"))
      .toHaveLength(4);

    const firstClick = browser.page.waitForEvent("console");
    const letGo = browser.letGo();
    await firstClick;
    const tab = await loads();
    await letGo;

    await clicksReachTab(tab);
  }
);

// Playwright's own part of a document takes the click while it picks, and
// goes on doing so once the connection is gone. Another page that is busy
// keeps it from ending before the tab loads.
it.runIf(attaching)(
  "leaves a page, and a tab that loads as it lets go, taking clicks when it lets go while it picks",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(NOTING);
    await reporting(browser);
    await holding(browser);
    const loads = await tabThatLoadsLater(browser);
    const busy = await busyPage(browser, 2_000);
    await browser.ask({ kind: "pick", on: true });
    await browser.toldOf("picking", ({ on }) => on);
    await busy();

    const letGo = browser.letGo();
    const tab = await loads();
    await letGo;

    await clicksReachTab(tab);
    await clicksReach(browser, browser.page.mainFrame());
  }
);

// Letting go opens the gate for good (`stopGateAndWatch`), here after the
// person let go and before the next task, in which the gate acts on a press
// no click followed: what it held then, nothing would pass on.
it("holds nothing for a press no click followed once its gate was opened for good: the page takes clicks again", async () => {
  const browser = await onStockPlaywright(
    `<button id="open">Open</button>${NOTING}<script>
      document.getElementById("open").addEventListener("mousedown", (event) =>
        event.currentTarget.remove()
      );
    </script>`
  );
  await holding(browser);
  const box = (await browser.page.locator("#open").boundingBox())!;
  const { mouse } = browser.page;
  await mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await mouse.down();
  await browser.page.evaluate(() => {
    const gate = (
      window as unknown as {
        __aymeRecorderGate: {
          set: (on: boolean) => boolean;
          letThrough: (upTo: number) => void;
        };
      }
    ).__aymeRecorderGate;
    window.addEventListener(
      "mouseup",
      () => {
        gate.set(false);
        gate.letThrough(Infinity);
      },
      { once: true }
    );
  });
  await mouse.up();

  await clicksReach(browser, browser.page.mainFrame());
});

// The click on the frame gives it the focus, so a key held in the page before
// it is passed on to the frame, whose gate holds it as a key of the person's.
it.runIf(attaching)(
  "lets go of a page and its frame that both take clicks again after a key held in the page and a click held in the frame",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(WITH_FRAME);
    const [page, frame] = await pageAndFrame(browser);
    await holding(browser);
    const held = () =>
      browser.told.filter(({ kind }) => kind === "inputHeld").length;
    await browser.click(page.locator("#third"));
    await expect.poll(held).toBe(1);
    await browser.page.keyboard.press("Escape");
    await expect.poll(held).toBe(2);
    await browser.click(frame.locator("#third"));
    await expect.poll(held).toBe(3);

    await browser.letGo();

    for (const document of [page, frame]) await clicksReach(browser, document);
  }
);

/** One that takes itself out as the real one does. */
const TOOLBAR = {
  script: `(() => {
    const host = document.createElement("ayme-recorder-toolbar");
    host.addEventListener("ayme-recorder-toolbar:remove", () => host.remove());
    const place = () => document.documentElement?.append(host);
    place();
    if (!host.isConnected) new MutationObserver((_, seen) => {
      seen.disconnect();
      place();
    }).observe(document, { childList: true });
  })()`,
  answer: async () => {},
};

// The document starts with the recorder's scripts, as the first ones were
// taken out before the click was passed on.
it.runIf(attaching)(
  "takes its toolbar out of a page that a click passed on as it lets go loaded",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(
      `${BUTTONS}<a id="next" href="?next">Next</a>`,
      {
        toolbar: TOOLBAR,
      }
    );
    const toolbar = browser.page.locator("ayme-recorder-toolbar");
    await expect.poll(() => toolbar.count()).toBe(1);
    await holding(browser);
    for (const id of ["#first", "#second", "#next"])
      await browser.click(browser.page.locator(id));
    await expect
      .poll(() => browser.told.filter(({ kind }) => kind === "inputHeld"))
      .toHaveLength(3);

    await browser.letGo();

    await browser.page.waitForURL("**/?next");
    expect(await toolbar.count()).toBe(0);
  }
);

// Another page that is busy keeps it from ending before the document loads.
it.runIf(attaching)(
  "takes its toolbar out of a page that goes elsewhere as it lets go",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(BUTTONS, { toolbar: TOOLBAR });
    const toolbar = browser.page.locator("ayme-recorder-toolbar");
    await expect.poll(() => toolbar.count()).toBe(1);
    const busy = await busyPage(browser, 2_000);
    await busy();

    const letGo = browser.letGo();
    await expect.poll(() => toolbar.count()).toBe(0);
    await browser.page.goto(`${browser.url}?next`);
    await letGo;

    expect(await toolbar.count()).toBe(0);
  }
);

/** Each resolves with the document that loaded. */
async function goesElsewhere(page: Page): Promise<Frame> {
  await page.goto(`${page.url()}?next`);
  return page.mainFrame();
}
async function getsAFrame(page: Page): Promise<Frame> {
  const loaded = page.waitForEvent("framenavigated");
  await page.evaluate(() => {
    const frame = document.createElement("iframe");
    frame.src = "?frame";
    document.body.append(frame);
  });
  return loaded;
}

// The clicks of another page, passed on one after another, keep it from
// ending once this page was put back.
it.runIf(attaching).each([
  ["a page that goes elsewhere", "page", goesElsewhere],
  ["a tab that loads meanwhile and goes elsewhere", "tab", goesElsewhere],
  ["a tab that loads meanwhile and gets a frame", "tab", getsAFrame],
] as const)(
  "leaves %s once it was put back taking clicks, without its toolbar",
  { meta: { compatProjects: ["attach"] } },
  async (_, which, changes) => {
    const browser = await onStockPlaywright(BUSY_ON_CLICK, {
      toolbar: TOOLBAR,
    });
    const other = await browser.page.context().newPage();
    // An address opened while the recorder still joins the tab can start with
    // two of its toolbars, of which one stays: a known limit, not this test's.
    await browser.toldOf("pageOpened", ({ page }) => page === "page_2");
    await other.goto(browser.url);
    await browser.page.bringToFront();
    await holding(browser);
    const loads =
      which === "tab" ? await tabThatLoadsLater(browser) : async () => other;
    for (const id of ["#first", "#second", "#first", "#second", "#first"])
      await browser.click(browser.page.locator(id));
    await expect
      .poll(() => browser.told.filter(({ kind }) => kind === "inputHeld"))
      .toHaveLength(5);

    const firstClick = browser.page.waitForEvent("console");
    const letGo = browser.letGo();
    await firstClick;
    const page = await loads();
    const toolbar = page.locator("ayme-recorder-toolbar");
    await expect.poll(() => toolbar.count()).toBe(0);
    const document = await changes(page);
    await letGo;

    expect(await toolbar.count()).toBe(0);
    await page.bringToFront();
    await clicksReachTab(document);
  }
);

// Picking is switched on only once every page left its inputs to it, which
// one that is busy does late.
it.runIf(attaching)(
  "leaves the pages taking clicks when picking was asked for while one is busy, and it lets go before that one answers",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(NOTING);
    await reporting(browser);
    await holding(browser);
    const busy = await busyPage(browser, 1_000);
    await busy();
    await browser.ask({ kind: "pick", on: true });

    await browser.letGo();

    await clicksReach(browser, browser.page.mainFrame());
  }
);

// Both clicks of a double click are still held when it lets go, as after
// the engine gave up on them: the first, passed on as it lets go, opens the
// dialog, which then holds the calls already sent to the page, and the
// second is never sent.
it.runIf(attaching)(
  "drops a click held behind a dialog that opens as it lets go, so that the page takes clicks again once the dialog is answered",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(`${DIALOGS}${NOTING}`, {
      fullBuild: true,
    });
    const dialogs = dialogsOf(browser.page);
    await heldDoubleClickOn(browser, "#delete");

    await letGoBehind(browser, dialogs.next);
  }
);

// Another page that is busy keeps it from ending before the person answers.
it.runIf(attaching)(
  "drops a click held behind a dialog that opens as it lets go also when the dialog is answered before it is done, so that the page takes clicks again",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(`${DIALOGS}${NOTING}`, {
      fullBuild: true,
    });
    const dialogs = dialogsOf(browser.page);
    const busy = await busyPage(browser, 3_000);
    await heldDoubleClickOn(browser, "#delete");
    await busy();

    const letGo = browser.letGo();
    await (await dialogs.next()).dismiss();
    await letGo;

    expect(
      (await browser.page.evaluate<string[]>("window.events")).filter((event) =>
        event.startsWith("click")
      )
    ).toEqual(["click delete"]);
    await clicksReach(browser, browser.page.mainFrame());
  }
);

// As the engine passes on a held click whose read failed: the page's own
// dialog keeps the click from reaching it.
it.runIf(attaching)(
  "drops a held click still being passed on when it lets go of a page whose dialog is open, so that the page takes clicks again once the dialog is answered",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(NOTING, { fullBuild: true });
    const dialogs = dialogsOf(browser.page);
    await holding(browser);
    await browser.click(browser.page.locator("#third"));
    const { input } = await browser.toldOf("inputHeld");
    await browser.page.evaluate(() => setTimeout(() => confirm("Leave?")));
    const dialog = await dialogs.next();
    await browser.ask({
      kind: "takeSnapshot",
      snapshot: "snapshot_1",
      page: "page_1",
    });
    await browser.toldOf("requestFailed");
    await browser.ask({ kind: "passOn", input });

    await letGoBehind(browser, dialog);
  }
);

// Such a document has had no call of Playwright's yet, whose first call
// there waits for an answer from the page before it is sent.
it.runIf(attaching)(
  "lets go at once of a page whose dialog opened as its document loaded, which takes clicks again once the dialog is answered",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(CONFIRMS_AS_IT_LOADS, {
      fullBuild: true,
    });
    const dialogs = dialogsOf(browser.page);
    await holding(browser);

    await letGoBehind(
      browser,
      await toDialogAsItLoads(browser, dialogs, "?dialog")
    );
  }
);

it.runIf(attaching)(
  "lets go at once of a page whose same-origin frame opened a dialog as it loaded, and both take clicks again once the dialog is answered",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(CONFIRMS_AS_IT_LOADS, {
      fullBuild: true,
    });
    const dialogs = dialogsOf(browser.page);
    await holding(browser);

    await letGoBehind(
      browser,
      await toDialogAsItLoads(browser, dialogs, "?framed"),
      () => browser.page.frames()
    );
  }
);

it.runIf(attaching)(
  "lets go of a same-origin frame behind a dialog on a page that replaced Array.from and window.frames, and both take clicks again once the dialog is answered",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(CONFIRMS_AS_IT_LOADS, {
      fullBuild: true,
    });
    const dialogs = dialogsOf(browser.page);
    await holding(browser);

    await letGoBehind(
      browser,
      await toDialogAsItLoads(browser, dialogs, "?masked"),
      () => browser.page.frames()
    );
  }
);

/** Every document of the page, with a frame at `inner`, picks the element of
 * Assert visibility when the page opens a dialog by itself. */
async function pickingBehindADialog(inner = "?inner") {
  const browser = await onStockPlaywright(
    `${NOTING}
    <script>
      if (location.search !== "?inner")
        document.write('<iframe src="${inner}"></iframe>');
    </script>`,
    { fullBuild: true }
  );
  const dialogs = dialogsOf(browser.page);
  await browser.page.frameLocator("iframe").locator("#first").waitFor();
  await holding(browser);
  await browser.ask({ kind: "pick", on: true });
  await browser.toldOf("picking", ({ on }) => on);
  // An answer to this ask comes after the one to the document's own.
  for (const frame of browser.page.frames())
    expect(
      await frame.evaluate("__pw_recorderState().then(({ mode }) => mode)")
    ).toBe("assertingVisibility");
  await browser.page.evaluate(() => setTimeout(() => confirm("Leave?")));
  const dialog = await dialogs.next();
  await browser.ask({
    kind: "takeSnapshot",
    snapshot: "snapshot_1",
    page: "page_1",
  });
  await browser.toldOf("requestFailed");
  return { browser, dialog };
}

// Playwright's recorder in a document keeps the last mode it heard of, and
// behind the dialog it hears of no other before the connection closes.
it.runIf(attaching).each([
  ["the page", (page: Page) => [page.mainFrame()]],
  ["its same-origin frame", (page: Page) => page.frames().slice(1)],
])(
  "ends picking in %s behind a dialog when it lets go, so that it takes clicks again once the dialog is answered",
  { meta: { compatProjects: ["attach"] } },
  async (_, frames) => {
    const { browser, dialog } = await pickingBehindADialog();

    await letGoBehind(browser, dialog, () => frames(browser.page));
  }
);

it.runIf(attaching)(
  "ends picking left behind a dialog when it lets go, so that the page and its same-origin frame take clicks again once the dialog is answered",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const { browser, dialog } = await pickingBehindADialog();
    // As Finish does.
    await browser.ask({ kind: "pick", on: false });

    await letGoBehind(browser, dialog, () => browser.page.frames());
  }
);

// Chromium runs a frame of the page's own site in the page's process, which
// the dialog stops, and one of another site in a process of its own.
it.runIf(attaching).each([
  ["another origin of its site", "127.0.0.1"],
  ["another site", "localhost"],
])(
  "ends picking in a page's frame from %s behind a dialog when it lets go, so that it takes clicks again once the dialog is answered",
  { meta: { compatProjects: ["attach"] } },
  async (_, host) => {
    const inner = (await serve(NOTING)).replace("127.0.0.1", host);
    const { browser, dialog } = await pickingBehindADialog(inner);

    await letGoBehind(browser, dialog, () => browser.page.frames());
  }
);

// The page cannot open the gate of a frame of another origin itself.
it.runIf(attaching)(
  "drops a click held in a frame of another origin behind a dialog when it lets go, so that the frame takes clicks again once the dialog is answered",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const inner = await serve(NOTING);
    const browser = await onStockPlaywright(
      `${NOTING}<iframe src="${inner}"></iframe>`,
      { fullBuild: true }
    );
    const dialogs = dialogsOf(browser.page);
    await holding(browser);
    await browser.click(browser.page.frameLocator("iframe").locator("#third"));
    await browser.toldOf("inputHeld");
    await browser.page.evaluate(() => setTimeout(() => confirm("Leave?")));
    const dialog = await dialogs.next();
    await browser.ask({
      kind: "takeSnapshot",
      snapshot: "snapshot_1",
      page: "page_1",
    });
    await browser.toldOf("requestFailed");

    await letGoBehind(browser, dialog, () => browser.page.frames());
  }
);

it.runIf(attaching)(
  "reports a click another automation client gives in the browser, held back and passed on like a person's",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(BUTTONS);
    await reporting(browser);
    await browser.ask({ kind: "holdInputs", on: true });
    await browser.toldOf("inputsHeld");

    // The browser's own client clicks through its Playwright API.
    await browser.page.locator("#second").click();

    const { input } = await browser.toldOf("inputHeld");
    await browser.ask({ kind: "passOn", input });
    const { report } = await browser.toldOf("interactionReported");
    expect(report).toMatchObject({
      type: "click",
      selector: expect.stringContaining("Second"),
      target: { tree: expect.stringContaining(`button "Second"`) },
    });
  }
);

it.runIf(attaching)(
  "names a click's target by a ref of the recorder's own connection, not of another client's",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(BUTTONS);
    // The other client reads the page, the page changes, and it reads it
    // again: its refs are numbered on its own connection.
    await browser.page.ariaSnapshot({ mode: "ai" });
    await browser.page.evaluate(() =>
      document.body.insertAdjacentHTML(
        "afterbegin",
        `<button id="zero">Zero</button>`
      )
    );
    const theirs = await browser.page.ariaSnapshot({ mode: "ai" });
    const theirRef = /button "Zero" \[ref=(\w+)\]/.exec(theirs)![1]!;
    await reporting(browser);

    await browser.click(browser.page.locator("#zero"));

    const { report } = await browser.toldOf("interactionReported");
    const ours = report.target!.ref;
    expect(report.target!.tree).toMatch(
      new RegExp(`button "Zero"[^\\n]*\\[ref=${ours}\\]`)
    );
    // The same element has another ref on the other connection, and the
    // recorder's ref names another element there.
    expect(ours).not.toBe(theirRef);
    expect(
      await browser.page
        .locator(`aria-ref=${ours}`)
        .evaluate((element) => element.id)
        .catch(() => "none")
    ).not.toBe("zero");
  }
);

it.runIf(attaching)(
  "does not attach to a browser with more than one page open, and leaves its pages as they are",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const debugPort = await freePort();
    const running = await projectChromium.launchPersistentContext("", {
      headless: true,
      args: [`--remote-debugging-port=${debugPort}`],
    });
    ends.push(() => running.close());
    await running.newPage();
    const runtime = ManagedRuntime.make(
      stockBrowser({ projectDir, cdpEndpoint: `http://127.0.0.1:${debugPort}` })
    );
    ends.push(() => runtime.dispose());

    const failure = await runtime
      .runPromise(RecordedBrowser)
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({
      reason: "browser-unavailable",
      message: expect.stringContaining(
        "The browser at this address has 2 pages open"
      ),
    });
    expect(running.pages()).toHaveLength(2);
  }
);

it.runIf(attaching)(
  "attaches to a browser whose one page sits beside an empty context, as a browser a Playwright test started has",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const debugPort = await freePort();
    // A launched browser keeps a default context with no page; the test's
    // page is in a context of its own.
    const running = await projectChromium.launch({
      headless: true,
      args: [`--remote-debugging-port=${debugPort}`],
    });
    ends.push(() => running.close());
    const page = await (await running.newContext()).newPage();
    await page.setContent("<button>Only</button>");
    const runtime = ManagedRuntime.make(
      stockBrowser({ projectDir, cdpEndpoint: `http://127.0.0.1:${debugPort}` })
    );
    ends.push(() => runtime.dispose());

    const browser = await runtime.runPromise(RecordedBrowser);
    const told = await runtime.runPromise(Queue.clear(browser.signals));

    expect(told).toContainEqual(
      expect.objectContaining({ kind: "pageOpened" })
    );
  }
);

it.runIf(attaching)(
  "does not attach to a browser with no page open, and says what it found",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const debugPort = await freePort();
    const running = await projectChromium.launch({
      headless: true,
      args: [`--remote-debugging-port=${debugPort}`],
    });
    ends.push(() => running.close());
    const runtime = ManagedRuntime.make(
      stockBrowser({ projectDir, cdpEndpoint: `http://127.0.0.1:${debugPort}` })
    );
    ends.push(() => runtime.dispose());

    const failure = await runtime
      .runPromise(RecordedBrowser)
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({
      reason: "browser-unavailable",
      message: expect.stringContaining(
        "The browser at this address has no page open"
      ),
    });
  }
);

it("reports files chosen in a file input as an upload, with their names", async () => {
  const browser = await onStockPlaywright(
    `<label>Photos <input id="photos" type="file" multiple /></label>`
  );
  await reporting(browser);

  // Chosen by another client of the browser, as a person's choice would be.
  await browser.page.locator("#photos").setInputFiles([
    { name: "one.png", mimeType: "image/png", buffer: Buffer.from("1") },
    { name: "two.png", mimeType: "image/png", buffer: Buffer.from("2") },
  ]);

  const { report } = await browser.toldOf("interactionReported");
  expect(report).toMatchObject({
    type: "setInputFiles",
    selector: expect.stringContaining("Photos"),
    values: { files: ["one.png", "two.png"] },
  });
  expect(report.values).not.toHaveProperty("text");
});

it("keeps the first name, and lists the names as incomplete, when the file input of an upload cannot be read any more", async () => {
  // The page takes the input away as soon as files are chosen in it.
  const browser = await onStockPlaywright(
    `<label>Photos <input id="photos" type="file" multiple oninput="this.remove()" /></label>`
  );
  await reporting(browser);

  await browser.page.locator("#photos").setInputFiles([
    { name: "one.png", mimeType: "image/png", buffer: Buffer.from("1") },
    { name: "two.png", mimeType: "image/png", buffer: Buffer.from("2") },
  ]);

  const { report } = await browser.toldOf("interactionReported");
  expect(report).toMatchObject({
    type: "setInputFiles",
    values: { files: ["one.png"] },
    incomplete: ["files"],
  });
  // The page took the input away from under the read, which is no error
  // of the recorder's own.
  expect(report).not.toHaveProperty("detail");
});

// Assert visibility (ticket #1278): Playwright's own picking mode, switched
// and heard through private parts of Playwright.

const CLICKABLE = `
  <h1>Orders</h1>
  <button id="first" onclick="window.clicks = (window.clicks ?? 0) + 1">First</button>
  <div id="card" style="cursor: pointer" onclick="window.clicks = (window.clicks ?? 0) + 1">
    <span>Open the card</span>
    <p>Details</p>
  </div>
  <p>Plain text</p>
  <a href="#more">More</a>`;

it("switches Playwright's recorder into its picking mode and out of it, and tells of each change of its mode", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await reporting(browser);

  await browser.ask({ kind: "pick", on: true });
  await browser.toldOf("picking", ({ on }) => on);

  await browser.ask({ kind: "pick", on: false });
  await browser.toldOf("picking", ({ on }) => !on);
  expect(
    browser.told
      .filter((signal) => signal.kind === "picking")
      .map((signal) => signal.on)
  ).toEqual([true, false]);
});

it("reports the element a person picks as an assertion, leaves picking by itself, and the click reaches neither the page nor the gate", async () => {
  const browser = await onStockPlaywright(CLICKABLE);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  await browser.ask({ kind: "pick", on: true });
  await browser.toldOf("picking", ({ on }) => on);

  await browser.click(browser.page.locator("#first"));

  const { report } = await browser.toldOf("interactionReported");
  expect(report).toMatchObject({
    type: "assertVisible",
    selector: expect.stringContaining("First"),
  });
  await browser.toldOf("picking", ({ on }) => !on);
  expect(browser.told.map(({ kind }) => kind)).not.toContain("inputHeld");
  expect(await browser.page.evaluate("window.clicks ?? 0")).toBe(0);
});

it("gives the element a person picks for an assertion the ref the adapter's own snapshot gives it, in a frame too, or its nearest listed ancestor's", async () => {
  const browser = await onStockPlaywright(`
    <button id="first">First</button>
    <div role="group" aria-label="Card"><i id="star" style="display:inline-block;width:24px;height:24px;background:gold"></i></div>
    <iframe srcdoc="<button>In frame</button>"></iframe>`);
  const inFrame = browser.page.frameLocator("iframe").getByRole("button");
  await inFrame.waitFor();
  await reporting(browser);
  await browser.ask({ kind: "takeSnapshot", snapshot: "s1", page: "page_1" });
  const { snapshot } = await browser.toldOf("snapshotTaken");
  const refOf = (line: string) =>
    new RegExp(`${line} \\[ref=(\\w+)\\]`).exec(snapshot.tree)?.[1];
  const picks = [
    [browser.page.locator("#first"), refOf(`button "First"`)],
    [inFrame, refOf(`button "In frame"`)],
    [browser.page.locator("#star"), refOf(`group "Card"`)],
  ] as const;
  expect(picks.map(([, ref]) => ref)).toEqual([
    expect.stringMatching(/^e\d+$/),
    expect.stringMatching(/^f1e\d+$/),
    expect.stringMatching(/^e\d+$/),
  ]);

  // Each pick's own signals: an earlier pick's would let a click go out
  // before picking is on, or hide that picking never ended (#1808).
  const pickingTold = (on: boolean) =>
    browser.told.filter(
      (signal) => signal.kind === "picking" && signal.on === on
    ).length;
  for (const [index, [element, ref]] of picks.entries()) {
    await browser.ask({ kind: "pick", on: true });
    await expect.poll(() => pickingTold(true)).toBe(index + 1);
    await browser.click(element);
    await expect
      .poll(
        () =>
          browser.told.filter((signal) => signal.kind === "interactionReported")
            .length
      )
      .toBe(index + 1);
    const reported = browser.told.filter(
      (signal) => signal.kind === "interactionReported"
    )[index]!;
    expect(reported.report).toMatchObject({
      type: "assertVisible",
      snapshotTarget: ref,
    });
    await expect.poll(() => pickingTold(false)).toBe(index + 1);
  }
});

it("gives the element a person picks for an assertion its own ref, when a card the hover opened has another element its selector matches by then", async () => {
  // As on github.com: hovering a pull request's link opens a card whose
  // link holds the same title, and more.
  const browser = await onStockPlaywright(`
    <a href="#" id="pr">chore: release main</a>
    <div id="card"></div>
    <script>
      // Playwright's picking takes "mouseenter"; "mouseover" reaches
      // the page, as GitHub's cards open by it.
      document.getElementById("pr").addEventListener("mouseover", () =>
        setTimeout(() => {
          document.getElementById("card").innerHTML =
            '<a href="#"><h4>chore: release main</h4> #1168</a>';
        }, 50)
      );
    </script>`);
  await reporting(browser);
  await browser.ask({ kind: "takeSnapshot", snapshot: "s1", page: "page_1" });
  const { snapshot } = await browser.toldOf("snapshotTaken");
  const ref = /link "chore: release main" \[ref=(\w+)\]/.exec(
    snapshot.tree
  )?.[1];
  expect(ref).toMatch(/^e\d+$/);
  await browser.ask({ kind: "pick", on: true });
  await browser.toldOf("picking", ({ on }) => on);

  // Hovered, the card opens; then picked.
  const pr = browser.page.locator("#pr");
  const box = (await pr.boundingBox())!;
  await browser.page.mouse.move(box.x + 5, box.y + box.height / 2);
  await browser.page.locator("#card a").waitFor();
  await browser.click(pr);

  const { report } = await browser.toldOf("interactionReported");
  expect(report.type).toBe("assertVisible");
  // Its selector matches the card's link too by now.
  expect(await browser.page.locator(report.selector!).count()).toBe(2);
  expect(report.snapshotTarget).toBe(ref);
  // Playwright's own words for the selector, for a step with no element.
  expect(report.locator).toBe(
    "getByRole('link', { name: 'chore: release main' })"
  );
});

it("records no element for a pick whose selector matches several elements when no picked element was kept: never the first of them", async () => {
  const browser = await onStockPlaywright(`
    <a href="#" id="pr">chore: release main</a>
    <div id="card"></div>
    <script>
      document.getElementById("pr").addEventListener("mouseover", () => {
        setTimeout(() => {
          document.getElementById("card").innerHTML =
            '<a href="#">chore: release main #1</a><a href="#">chore: release main #2</a>';
        }, 50);
        // Added once picking is on, so it runs right after the recorder's
        // own listener: the element kept at the picking click is gone.
        window.addEventListener(
          "click",
          () => delete window.__aymeRecorderPicked,
          { capture: true, once: true }
        );
      });
    </script>`);
  await reporting(browser);
  await browser.ask({ kind: "pick", on: true });
  await browser.toldOf("picking", ({ on }) => on);
  const pr = browser.page.locator("#pr");
  const box = (await pr.boundingBox())!;
  await browser.page.mouse.move(box.x + 5, box.y + box.height / 2);
  await browser.page.locator("#card a").first().waitFor();

  await browser.click(pr);

  const { report } = await browser.toldOf("interactionReported");
  expect(report.type).toBe("assertVisible");
  expect(await browser.page.locator(report.selector!).count()).toBe(3);
  expect(report.snapshotTarget).toBeUndefined();
});

it("leaves the gate holding clicks again once picking is over", async () => {
  const browser = await onStockPlaywright(CLICKABLE);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  await browser.ask({ kind: "pick", on: true });
  await browser.toldOf("picking", ({ on }) => on);
  await browser.click(browser.page.locator("#first"));
  await browser.toldOf("picking", ({ on }) => !on);
  await browser.ask({ kind: "pick", on: false });

  await browser.click(browser.page.locator("#first"));

  await browser.toldOf("inputHeld");
});

it("marks the same elements as clickable in a snapshot before, during and after an assertion", async () => {
  const browser = await onStockPlaywright(CLICKABLE);
  await reporting(browser);
  /** The lines of a snapshot that mark an element as clickable, without
   * refs, which are each snapshot's own. */
  const clickable = async (snapshot: string) => {
    await browser.ask({ kind: "takeSnapshot", snapshot, page: "page_1" });
    const { snapshot: taken } = await browser.toldOf(
      "snapshotTaken",
      (told) => told.snapshot.id === snapshot
    );
    return taken.tree
      .split("\n")
      .filter((line) => line.includes("[cursor=pointer]"))
      .map((line) => line.replaceAll(/ \[(ref=\w+|active)\]/g, ""));
  };
  const before = await clickable("before");
  // The card and the link, and nothing in the card.
  expect(before).toEqual([
    expect.stringMatching(/^ {2}- generic /),
    expect.stringContaining(`link "More"`),
  ]);

  await browser.ask({ kind: "pick", on: true });
  await browser.toldOf("picking", ({ on }) => on);
  expect(await clickable("during")).toEqual(before);

  await browser.click(browser.page.locator("#first"));
  await browser.toldOf("picking", ({ on }) => !on);
  expect(await clickable("after")).toEqual(before);
});

/** The outline drawn over the element picking would pick, in the page's
 * coordinates; null when none is. */
const outlined = (page: Page) =>
  page.evaluate(() => {
    const host = document.querySelector("ayme-recorder-picking");
    if (!host) return null;
    const { x, y, width, height } = host.getBoundingClientRect();
    return { x, y, width, height };
  });
const boxOf = async (element: Locator) => {
  const { x, y, width, height } = (await element.boundingBox())!;
  return {
    x: expect.closeTo(x, 0),
    y: expect.closeTo(y, 0),
    width: expect.closeTo(width, 0),
    height: expect.closeTo(height, 0),
  };
};

it("outlines the element under the mouse while picking, apart from the page's structure and its clickable marks, until the element is picked or picking is left", async () => {
  const browser = await onStockPlaywright(CLICKABLE);
  await reporting(browser);
  const tree = async (snapshot: string) => {
    await browser.ask({ kind: "takeSnapshot", snapshot, page: "page_1" });
    const { snapshot: taken } = await browser.toldOf(
      "snapshotTaken",
      (told) => told.snapshot.id === snapshot
    );
    return taken.tree;
  };
  const mouseOver = async (element: Locator) => {
    const { x, y, width, height } = (await element.boundingBox())!;
    await browser.page.mouse.move(x + width / 2, y + height / 2);
  };
  const before = await tree("before");
  const first = browser.page.locator("#first");
  const inCard = browser.page.getByText("Open the card");
  await browser.ask({ kind: "pick", on: true });
  await browser.toldOf("picking", ({ on }) => on);

  await mouseOver(first);
  await expect.poll(() => outlined(browser.page)).toEqual(await boxOf(first));
  expect(await tree("during")).toBe(before);
  await mouseOver(inCard);
  await expect.poll(() => outlined(browser.page)).toEqual(await boxOf(inCard));

  await browser.click(first);
  await browser.toldOf("picking", ({ on }) => !on);
  await expect.poll(() => outlined(browser.page)).toBeNull();

  await browser.ask({ kind: "pick", on: true });
  await browser.toldOf("picking", ({ on }) => on);
  await mouseOver(first);
  await expect.poll(() => outlined(browser.page)).not.toBeNull();
  await browser.ask({ kind: "pick", on: false });
  await expect.poll(() => outlined(browser.page)).toBeNull();
});

it("outlines the element under the mouse in a frame that loads a new document while picking, until an element is picked anywhere, and in none that loads one after", async () => {
  const browser = await onStockPlaywright(
    `<button id="first">First</button><iframe style="height: 80px" srcdoc="<p>Old</p>"></iframe>`
  );
  await reporting(browser);
  const frame = browser.page.frames()[1]!;
  /** Has the frame load a new document with one button in it. */
  const load = async (name: string) => {
    await browser.page.evaluate((button) => {
      document.querySelector("iframe")!.srcdoc = button;
    }, `<button>${name}</button>`);
    await browser.page
      .frameLocator("iframe")
      .getByRole("button", { name })
      .waitFor();
  };
  const outlinedInFrame = () =>
    frame.evaluate(() => {
      const host = document.querySelector("ayme-recorder-picking");
      if (!host) return null;
      const { width, height } = host.getBoundingClientRect();
      return { width, height };
    });
  const mouseOver = async (name: string) => {
    const button = browser.page
      .frameLocator("iframe")
      .getByRole("button", { name });
    const { x, y, width, height } = (await button.boundingBox())!;
    await browser.page.mouse.move(x + width / 2, y + height / 2);
    return {
      width: expect.closeTo(width, 0),
      height: expect.closeTo(height, 0),
    };
  };
  await browser.ask({ kind: "pick", on: true });
  await browser.toldOf("picking", ({ on }) => on);

  await load("New");
  const box = await mouseOver("New");
  await expect.poll(outlinedInFrame).toEqual(box);

  // The element is picked in the page: the frame's outline goes too.
  await browser.click(browser.page.locator("#first"));
  await browser.toldOf("picking", ({ on }) => !on);
  expect(await outlinedInFrame()).toBeNull();
  await load("After");
  await mouseOver("After");
  await browser.page.waitForTimeout(300);
  expect(await outlinedInFrame()).toBeNull();
});

it("leaves the click to Playwright's picking in a document that loads while it picks, as in one open when it began", async () => {
  const browser = await onStockPlaywright(
    `<button id="b" onclick="window.clicks = (window.clicks ?? 0) + 1">Button</button>`
  );
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  await browser.ask({ kind: "pick", on: true });
  await browser.toldOf("picking", ({ on }) => on);
  // The page goes on to a new document of its own while Playwright picks.
  await browser.page.evaluate(() => (location.href = "?again"));
  await browser.toldOf("pageNavigated", ({ url }) => url.endsWith("?again"));
  await browser.page.locator("#b").waitFor();

  await browser.click(browser.page.locator("#b"));

  // Playwright reports the page's going on as well, before.
  const { report } = await browser.toldOf(
    "interactionReported",
    ({ report }) => report.type === "assertVisible"
  );
  expect(report.selector).toContain("Button");
  await browser.toldOf("picking", ({ on }) => !on);
  expect(browser.told.map(({ kind }) => kind)).not.toContain("inputHeld");
  expect(await browser.page.evaluate("window.clicks ?? 0")).toBe(0);
});

it("leaves the click to Playwright's picking in a frame whose document loads while it picks", async () => {
  const browser = await onStockPlaywright(
    `<iframe srcdoc="<p>Before</p>"></iframe>`
  );
  const frame = browser.page.frameLocator("iframe");
  await frame.getByText("Before").waitFor();
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  await browser.ask({ kind: "pick", on: true });
  await browser.toldOf("picking", ({ on }) => on);
  // The frame goes on to a new document while Playwright picks.
  await browser.page.evaluate(() => {
    document.querySelector("iframe")!.srcdoc =
      "<button id='b' onclick='window.clicks = (window.clicks ?? 0) + 1'>Inside</button>";
  });
  await frame.locator("#b").waitFor();

  await browser.click(frame.locator("#b"));

  const { report } = await browser.toldOf(
    "interactionReported",
    ({ report }) => report.type === "assertVisible"
  );
  expect(report.selector).toContain("Inside");
  expect(browser.told.map(({ kind }) => kind)).not.toContain("inputHeld");
  expect(
    await frame
      .locator("#b")
      .evaluate(() => (window as unknown as { clicks?: number }).clicks ?? 0)
  ).toBe(0);
});

it.runIf(!attaching)(
  "starts a document's gate leaving the click to picking whichever runs first, the gate's script or the start of picking",
  { meta: { compatProjects: ["launch"] } },
  async () => {
    const running = await projectChromium.launch({ headless: true });
    ends.push(() => running.close());
    /** A page whose scripts run the other way round from the adapter's:
     * the starts first, then the gate. How many clicks it held: the gate
     * tells of the press too, before the click. */
    const reversed = async (picking: boolean) => {
      const page = await running.newPage();
      const held = { count: 0 };
      await page.exposeBinding("held", (_source, told: { kind: string }) => {
        if (told.kind === "click") held.count += 1;
      });
      const run = (fn: { toString(): string }, arg: unknown) =>
        page.addInitScript({
          content: `(${fn.toString()})(${JSON.stringify(arg)})`,
        });
      await run(startGate, { on: true, change: 1 });
      if (picking) await run(startPickingIn, { on: true, change: 1 });
      await run(installGate, "held");
      // A document of its own, which the scripts start.
      await page.goto("data:text/html,<button>Pick me</button>");
      const box = (await page.getByRole("button").boundingBox())!;
      await page.mouse.click(box.x + 5, box.y + 5);
      return held;
    };

    // Not picking, the gate holds the click.
    const holding = await reversed(false);
    await expect.poll(() => holding.count).toBe(1);
    // Picking, it leaves the click to Playwright, though it started last.
    const picking = await reversed(true);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(picking.count).toBe(0);
  }
);

// The hover highlight (ticket #1278): the recorder's own highlight, drawn
// on the element a ref of the adapter's own latest snapshot names.

const PLACES = `
  <h1>Orders</h1>
  <button id="main">Main</button>
  <iframe style="margin-left: 40px; height: 80px" srcdoc="<button>In frame</button>"></iframe>
  <shadow-place></shadow-place>
  <script>
    customElements.define("shadow-place", class extends HTMLElement {
      constructor() {
        super();
        this.attachShadow({ mode: "open" }).innerHTML =
          "<button style='margin-left: 80px'>In shadow</button>";
      }
    });
  </script>`;

const drawnCount = (page: Page) =>
  page.evaluate(
    () => document.querySelectorAll("ayme-recorder-highlight").length
  );

/** Every highlight the page draws, in the page's coordinates. */
const drawnBoxes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("ayme-recorder-highlight")].map((host) => {
      const { x, y, width, height } = host.getBoundingClientRect();
      return { x, y, width, height };
    })
  );

const drawn = (page: Page) =>
  page.evaluate(() => {
    const host = document.querySelector("ayme-recorder-highlight");
    if (!host) return null;
    const { x, y, width, height } = host.getBoundingClientRect();
    return { x, y, width, height };
  });

/** Takes a snapshot, and gives the ref it names a button by. */
async function refOf(browser: Harness, snapshot: string, name: string) {
  await browser.ask({ kind: "takeSnapshot", snapshot, page: "page_1" });
  const { snapshot: taken } = await browser.toldOf(
    "snapshotTaken",
    (told) => told.snapshot.id === snapshot
  );
  const ref = new RegExp(`button "${name}" \\[ref=(\\w+)\\]`).exec(
    taken.tree
  )?.[1];
  if (!ref) throw new Error(`No button "${name}" in:\n${taken.tree}`);
  return { ref, tree: taken.tree };
}

it("draws the highlight on the element a ref names, in the page, in a same-origin frame and in an open shadow root, and clears it", async () => {
  const browser = await onStockPlaywright(PLACES);
  const inFrame = browser.page.frameLocator("iframe").getByRole("button");
  await inFrame.waitFor();
  const elements: [string, Locator][] = [
    ["Main", browser.page.locator("#main")],
    ["In frame", inFrame],
    ["In shadow", browser.page.getByRole("button", { name: "In shadow" })],
  ];

  for (const [index, [name, element]] of elements.entries()) {
    const { ref } = await refOf(browser, `snapshot_${index + 1}`, name);
    await browser.ask({
      kind: "highlight",
      highlight: index + 1,
      target: { page: "page_1", find: { by: "ref", ref } },
    });

    const { found } = await browser.toldOf(
      "highlighted",
      (told) => told.highlight === index + 1
    );
    expect(found).toBe(true);
    const box = (await element.boundingBox())!;
    await expect
      .poll(() => drawn(browser.page))
      .toEqual({
        x: expect.closeTo(box.x, 0),
        y: expect.closeTo(box.y, 0),
        width: expect.closeTo(box.width, 0),
        height: expect.closeTo(box.height, 0),
      });
  }

  await browser.ask({ kind: "highlight", highlight: 4, target: null });
  await expect.poll(() => drawn(browser.page)).toBeNull();
});

it("draws the highlight on every element a selector names on the page as it is now, and nothing when none does", async () => {
  const browser = await onStockPlaywright(
    `<h1>Orders</h1><button id="main">Main</button><button>Twin</button><button>Twin</button>`
  );
  const lookups = [
    ["#main", 1],
    // Look-alikes: each one lights up.
    ['internal:role=button[name="Twin"s]', 2],
    ["#nowhere", 0],
  ] as const;

  for (const [index, [selector, count]] of lookups.entries()) {
    await browser.ask({
      kind: "highlight",
      highlight: index + 1,
      target: { page: "page_1", find: { by: "selector", selector } },
    });
    const { found } = await browser.toldOf(
      "highlighted",
      (told) => told.highlight === index + 1
    );
    expect([selector, found]).toEqual([selector, count > 0]);
    await expect.poll(() => drawnCount(browser.page)).toBe(count);
  }
});

it("draws the highlight on every element a selector names in each frame its frame part matches", async () => {
  const browser = await onStockPlaywright(
    `<iframe srcdoc="<button>Pay</button>"></iframe><iframe srcdoc="<button>Pay</button><button>Pay</button>"></iframe>`
  );
  for (const frame of [0, 1])
    await browser.page
      .frameLocator(`iframe >> nth=${frame}`)
      .getByText("Pay")
      .first()
      .waitFor();

  await browser.ask({
    kind: "highlight",
    highlight: 1,
    target: {
      page: "page_1",
      find: {
        by: "selector",
        selector:
          'iframe >> internal:control=enter-frame >> internal:role=button[name="Pay"s]',
      },
    },
  });

  const { found } = await browser.toldOf("highlighted");
  expect(found).toBe(true);
  await expect.poll(() => drawnCount(browser.page)).toBe(3);
});

/** A frame inside a frame, each moved away from its parent's corner, with
 * a look-alike in each, and one more in a frame of a closed shadow root. */
const OFFSET_FRAMES = `
  <h1>Orders</h1>
  <iframe id="outer" style="margin: 30px 0 0 60px; width: 400px; height: 200px"></iframe>
  <closed-place></closed-place>
  <script>
    document.getElementById("outer").srcdoc =
      '<button>Pay</button><iframe id="inner" style="margin-left: 50px; height: 80px"></iframe>' +
      '<script>document.getElementById("inner").srcdoc = "<button>Pay</button><button>Deep</button>";<\\/script>';
    customElements.define("closed-place", class extends HTMLElement {
      constructor() {
        super();
        this.attachShadow({ mode: "closed" }).innerHTML =
          '<iframe srcdoc="<button>Pay</button>"></iframe>';
      }
    });
  </script>`;

// From Playwright 1.63 the recorder may start the selector of a target in
// a frame inside a frame with "any frame" (`shortensFramePaths` below), and
// 1.62 enters each frame: a step of a Visit already left is looked up by
// it. The adapter finds the frames itself, as Playwright's "any frame"
// does, so that each is moved by its own place in the page.
it("draws the highlight in its place in the page on every element a selector names in a frame inside a frame, entering each frame or starting in any frame, and in each frame it matches in, but in none a closed shadow root keeps from selectors", async () => {
  const browser = await onStockPlaywright(OFFSET_FRAMES);
  const outer = browser.page.frameLocator("#outer");
  const inner = outer.frameLocator("#inner");
  await inner.getByRole("button", { name: "Deep" }).waitFor();
  // The look-alike in the closed shadow root's frame is on the page too.
  await expect
    .poll(async () => {
      const counts = await Promise.all(
        browser.page
          .frames()
          .map((frame) => frame.getByRole("button", { name: "Pay" }).count())
      );
      return counts.reduce((sum, count) => sum + count, 0);
    })
    .toBe(3);
  const deep = await boxOf(inner.getByRole("button", { name: "Deep" }));
  const pays = await Promise.all(
    [outer, inner].map((frame) =>
      boxOf(frame.getByRole("button", { name: "Pay" }))
    )
  );
  const lookups = [
    [
      `#outer >> internal:control=enter-frame >> #inner >> internal:control=enter-frame >> internal:role=button[name="Deep"s]`,
      [deep],
    ],
    [
      `internal:control=any-frame >> internal:role=button[name="Deep"s]`,
      [deep],
    ],
    [
      `internal:control=any-frame >> iframe >> internal:control=enter-frame >> internal:role=button[name="Deep"s]`,
      [deep],
    ],
    // Two frames have a look-alike: each lights up.
    [`internal:control=any-frame >> internal:role=button[name="Pay"s]`, pays],
  ] as const;

  for (const [index, [selector, boxes]] of lookups.entries()) {
    await browser.ask({
      kind: "highlight",
      highlight: index + 1,
      target: { page: "page_1", find: { by: "selector", selector } },
    });
    const { found } = await browser.toldOf(
      "highlighted",
      (told) => told.highlight === index + 1
    );
    expect([selector, found]).toEqual([selector, true]);
    await expect
      .poll(async () => {
        const drawn = await drawnBoxes(browser.page);
        return [selector, drawn.length, drawn];
      })
      .toEqual([selector, boxes.length, expect.arrayContaining([...boxes])]);
  }
});

it("reads the boxes of every element a selector names in one call per frame, not one per element", async () => {
  // Two frames of ten look-alikes each: one selector names all twenty.
  const buttons = Array.from(
    { length: 10 },
    (_, at) => `<button>Twin ${at}</button>`
  ).join("");
  const browser = await onStockPlaywright(
    `<iframe srcdoc="${buttons}"></iframe><iframe srcdoc="${buttons}"></iframe>`
  );
  await browser.page
    .frameLocator("iframe")
    .last()
    .getByText("Twin 9")
    .waitFor();
  await browser.ask({ kind: "startTrace" });
  await browser.toldOf("traceStarted");

  await browser.ask({
    kind: "highlight",
    highlight: 1,
    target: {
      page: "page_1",
      find: {
        by: "selector",
        selector:
          "iframe >> internal:control=enter-frame >> internal:role=button",
      },
    },
  });
  await browser.toldOf("highlighted");
  await browser.ask({ kind: "stopTrace", keep: true });
  const { trace } = await browser.toldOf("traceStopped");

  // Each call is an action of the trace, under the locator it ran on: the
  // boxes are read once in each frame, and no box is read element by
  // element.
  const actions = await stockToolActions(trace.file);
  expect(actions.match(/Bounding box/g) ?? []).toEqual([]);
  expect(
    actions.match(/Evaluate[^\n]*\n\s+getByRole\('button'\)/g)?.length
  ).toBe(2);
  await expect.poll(() => drawnCount(browser.page)).toBe(20);
});

/** A to-do list with look-alikes, text with no role, an icon a style
 * draws, and a frame. */
const LABELLED = `
  <style>.destroy::after { content: "×"; }</style>
  <h1>todos</h1>
  <ul>
    <li><input type="checkbox" aria-label="Toggle Todo"><label>Buy milk today</label><button class="destroy"></button></li>
    <li><input type="checkbox" aria-label="Toggle Todo"><label>buy milk</label><button class="destroy"></button></li>
    <li><input type="checkbox" aria-label="Toggle Todo"><label>feed the cat</label><button class="destroy"></button></li>
    <li><input type="checkbox" aria-label="Toggle Todo"><label>buy milk</label><button class="destroy"></button></li>
  </ul>
  <span><strong>4</strong> items left</span>
  <p>Saved</p>
  <p>Not saved</p>
  <ol>
    <li><button aria-label="Docs"></button></li>
    <li>Docs</li>
    <li><button>Help</button></li>
    <li>Help</li>
  </ol>
  <button>Twin</button>
  <iframe srcdoc="<button>Pay</button><button>Twin</button>"></iframe>`;

/** Each label of the page's own snapshot, and every one whose selector
 * the highlight finds other than the element its ref names: nothing, more
 * than it, or another. */
async function labelsFound(browser: Harness) {
  await browser.ask({ kind: "takeSnapshot", snapshot: "s1", page: "page_1" });
  const { snapshot } = await browser.toldOf("snapshotTaken");
  const tree = StructuralTree.fromAriaSnapshotYaml(
    snapshot.tree,
    new SyntheticAriaRefFactory()
  );

  let highlight = 0;
  /** What the highlight of a lookup draws: each box. */
  const drawnFor = async (find: ElementLookup) => {
    highlight += 1;
    await browser.ask({
      kind: "highlight",
      highlight,
      target: { page: "page_1", find },
    });
    const { found } = await browser.toldOf(
      "highlighted",
      (told) => told.highlight === highlight
    );
    return found ? await drawnBoxes(browser.page) : [];
  };
  const named = tree.getAllNodes().flatMap((node) => {
    const label = labelOf(tree, node);
    return label && !isSyntheticRef(node.ref) ? [{ node, label }] : [];
  });
  const key = (boxes: readonly unknown[]) => JSON.stringify(boxes);
  // Each element by its ref, and whose label each box is.
  const owns: unknown[][] = [];
  const atBox = new Map<string, string>();
  for (const { node, label } of named) {
    const own = await drawnFor({ by: "ref", ref: snapshotRef(node.ref) });
    owns.push(own);
    atBox.set(key(own), label.label);
  }
  const missed: unknown[] = [];
  for (const [at, { label }] of named.entries()) {
    const own = owns[at]!;
    const found = await drawnFor({ by: "selector", selector: label.selector });
    if (own.length !== 1 || key(found) !== key(own))
      missed.push({
        label: label.label,
        // What its selector lights up, by the label of the element there.
        finds: found.map((box) => atBox.get(key([box])) ?? box),
        ...(own.length === 1 ? {} : { byItsRef: own }),
      });
  }
  return { labels: named.map(({ label }) => label.label), missed };
}

it("finds by the selector of each element's label, built from the page's own snapshot, that element alone, in a frame too", async () => {
  const browser = await onStockPlaywright(LABELLED);
  await browser.page.frameLocator("iframe").getByText("Pay").waitFor();

  const { labels, missed } = await labelsFound(browser);

  expect(missed).toEqual([]);
  expect(labels).toEqual(
    expect.arrayContaining([
      'heading "todos"',
      // Its text is part of "Buy milk today" too, as Playwright matches it.
      'listitem "buy milk" (2nd of 3)',
      'listitem "Buy milk today"',
      'listitem "feed the cat"',
      'listitem "feed the cat" › checkbox "Toggle Todo"',
      'checkbox "Toggle Todo" (4th of 4)',
      '"items left"',
      'paragraph "Saved"',
      'paragraph "Not saved"',
      // An icon-only button's aria-label is no text, a button's own text
      // is: the snapshot writes both as a name, so neither item is named by
      // a text that may be one.
      'button "Docs"',
      'button "Help"',
      // One in the page and one in the frame: each selector matches in its
      // own document only.
      'button "Twin"',
      'button "Pay"',
    ])
  );
});

/** Items that hold text the page's snapshot leaves out, as hidden, and
 * Playwright's text matching reads: one named by its text alone, ones
 * among look-alikes, and one an item's hidden text makes a look-alike. */
const HIDDEN_TEXT = `
  <ul>
    <li>Buy milk</li>
    <li>Buy <span hidden>oat </span>milk</li>
  </ul>
  <ol>
    <li><input type="checkbox" aria-label="Toggle Todo">Feed the cat</li>
    <li><input type="checkbox" aria-label="Toggle Todo">Eggs<span hidden> feed the cat</span></li>
    <li><input type="checkbox" aria-label="Toggle Todo">Feed the cat</li>
  </ol>
  <p>Only <span style="display: none">one </span>item</p>`;

// A known limit, which the Recorder guide tells as a highlight that can
// land on a look-alike. Once a label here finds its element, the limit is
// gone: expect no misses.
it("finds by the selector of a label nothing, or a look-alike, when hidden text is in the element or in a look-alike", async () => {
  const browser = await onStockPlaywright(HIDDEN_TEXT);

  const { missed } = await labelsFound(browser);

  expect(missed).toEqual([
    // Playwright reads "Buy oat milk".
    { label: 'listitem "Buy milk" (2nd of 2)', finds: [] },
    // Playwright reads the Eggs item as one with "feed the cat" in it.
    {
      label: 'listitem "Feed the cat" (2nd of 2)',
      finds: ['listitem "Eggs"'],
    },
    { label: 'paragraph "Only item"', finds: [] },
  ]);
});

it("draws nothing for a highlight that a clear replaced while the element was still looked up", async () => {
  const browser = await onStockPlaywright(PLACES);
  const { ref } = await refOf(browser, "snapshot_1", "Main");

  // The clear is asked while the element of the first is looked up.
  await Promise.all([
    browser.ask({
      kind: "highlight",
      highlight: 1,
      target: { page: "page_1", find: { by: "ref", ref } },
    }),
    browser.ask({ kind: "highlight", highlight: 2, target: null }),
  ]);

  const { found } = await browser.toldOf("highlighted");
  expect(found).toBe(false);
  expect(await drawn(browser.page)).toBeNull();
});

it("draws nothing, and says so, for an element the page no longer has", async () => {
  const browser = await onStockPlaywright(PLACES);
  const { ref } = await refOf(browser, "snapshot_1", "Main");
  await browser.page.evaluate(() => document.querySelector("#main")!.remove());

  await browser.ask({
    kind: "highlight",
    highlight: 1,
    target: { page: "page_1", find: { by: "ref", ref } },
  });

  const { found } = await browser.toldOf("highlighted");
  expect(found).toBe(false);
  expect(await drawn(browser.page)).toBeNull();
});

it("keeps the highlight out of the page's structure and out of the call ids of the trace's snapshots", async () => {
  const browser = await onStockPlaywright(PLACES);
  await browser.ask({ kind: "startTrace" });
  await browser.toldOf("traceStarted");
  await browser.page.evaluate(() => {
    document.querySelector("h1")!.textContent = "One";
  });
  const { ref, tree } = await refOf(browser, "snapshot_1", "Main");
  await browser.ask({
    kind: "highlight",
    highlight: 1,
    target: { page: "page_1", find: { by: "ref", ref } },
  });
  await browser.toldOf("highlighted");
  await expect.poll(() => drawn(browser.page)).not.toBeNull();

  const { tree: highlightedTree } = await refOf(browser, "snapshot_2", "Main");
  await browser.page.evaluate(() => {
    document.querySelector("h1")!.textContent = "Two";
  });
  await refOf(browser, "snapshot_3", "Main");
  await browser.ask({ kind: "stopTrace", keep: true });
  const { trace } = await browser.toldOf("traceStopped");

  expect(highlightedTree).toBe(tree);
  const title = "document.querySelector('h1').textContent";
  expect(
    await stockToolEvaluates(
      trace.file,
      trace.callIds[snapshotId("snapshot_1")]!,
      title
    )
  ).toBe("One");
  expect(
    await stockToolEvaluates(
      trace.file,
      trace.callIds[snapshotId("snapshot_3")]!,
      title
    )
  ).toBe("Two");
});

it.runIf(attaching)(
  "leaves no highlight behind when it lets go of a browser it attached to",
  { meta: { compatProjects: ["attach"] } },
  async () => {
    const browser = await onStockPlaywright(PLACES);
    const { ref } = await refOf(browser, "snapshot_1", "Main");
    await browser.ask({
      kind: "highlight",
      highlight: 1,
      target: { page: "page_1", find: { by: "ref", ref } },
    });
    await browser.toldOf("highlighted");
    await expect.poll(() => drawn(browser.page)).not.toBeNull();

    await browser.letGo();

    expect(await drawn(browser.page)).toBeNull();
  }
);

it("names a click on an element its snapshot does not list by the nearest ancestor it does, with the element's own selector", async () => {
  // A decoration with no role, in a group that has one.
  const browser = await onStockPlaywright(
    `<div role="group" aria-label="Card"><i id="star" style="display:inline-block;width:24px;height:24px;background:gold"></i></div>`
  );
  await reporting(browser);

  await browser.click(browser.page.locator("#star"));

  const { report } = await browser.toldOf("interactionReported");
  expect(report.target).toMatchObject({ ref: null });
  const [nearest] = report.target!.ancestors ?? [];
  // The ancestor's ref is the group's in the report's own snapshot.
  expect(report.target!.tree).toMatch(
    new RegExp(`group "Card"[^\\n]*\\[ref=${nearest}\\]`)
  );
  // The selector is the element's own.
  expect(
    await browser.page
      .locator(report.selector!)
      .evaluate((element) => element.id)
  ).toBe("star");
});

// Playwright's report gives the ref of the element under the pointer, while
// its selector names the link or the button around it.
it("names a click on an element inside a link by the link, as Playwright's selector does, whether its snapshot lists the element clicked or not", async () => {
  // As on github.com: a label that is a box of its own, which the snapshot
  // lists, and one that is not.
  const browser = await onStockPlaywright(
    `<a href="#a" onclick="event.preventDefault()"><span id="listed" style="display:inline-block">Pull requests</span> <span>12</span></a>
     <a href="#b" onclick="event.preventDefault()"><span id="plain">ayme</span></a>`
  );
  await reporting(browser);

  for (const [inner, link, selected] of [
    // Its name as Playwright's selector writes it, for the report of it.
    ["#listed", 'link "Pull requests 12"', 'name="Pull requests"'],
    ["#plain", 'link "ayme"', 'name="ayme"'],
  ] as const) {
    await browser.click(browser.page.locator(inner));
    const { report } = await browser.toldOf(
      "interactionReported",
      (signal) => signal.report.selector?.includes(selected) === true
    );
    const named = report.target!.ref ?? report.target!.ancestors?.[0];
    expect(report.target!.tree).toMatch(
      new RegExp(`${link}[^\\n]*\\[ref=${named}\\]`)
    );
  }
});

// The page's note of a click names the element it acted on however soon the
// page changes, in a page an attached recorder found open too.
it(`names a click inside a link by the link ${holdsClickReports ? "from the page's note of the click, when the click removes the link" : "through its selector: Playwright reports the click before the page's note of it"} (Playwright ${underTest.version})`, async () => {
  const browser = await onStockPlaywright(REMOVED_LINK);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  await browser.click(browser.page.locator("#inner"));
  const { input } = await browser.toldOf("inputHeld");
  await browser.ask({ kind: "passOn", input });

  const { report } = await browser.toldOf("interactionReported");
  expect(namedLine(report)).toMatch(/link "Pull requests"/);
});

// Playwright holds a left click's report back to see whether a double click
// follows (1.63 and later), and then reports the double click once, by its
// second click. The second click is sent on while the first one's report may
// still be held back. 1.62 reports the first click, and revises that report
// with the second.
it(`reports click count 2 for a double click even when Playwright sends the second click as a revision (Playwright ${underTest.version})`, async () => {
  const browser = await onStockPlaywright(linkRemovedOn("event.detail === 2"));
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  const inner = browser.page.locator("#inner");
  await browser.click(inner);
  await browser.click(inner, "left", 2);
  await expect
    .poll(() => browser.told.filter(({ kind }) => kind === "inputHeld"))
    .toHaveLength(2);
  const [first, second] = browser.told.filter(
    (told) => told.kind === "inputHeld"
  ) as Extract<BrowserSignal, { kind: "inputHeld" }>[];
  await browser.ask({ kind: "passOn", input: first!.input });
  await browser.toldOf("inputPassedOn", (told) => told.input === first!.input);
  if (!holdsClickReports) {
    const { report } = await browser.toldOf(
      "interactionReported",
      (told) => told.report.values["clickCount"] === 1
    );
    expect(namedLine(report)).toMatch(/link "Pull requests"/);
  }
  await browser.ask({ kind: "passOn", input: second!.input });

  const { report } = await browser.toldOf(
    "interactionReported",
    (told) => told.report.values["clickCount"] === 2
  );
  expect(report.heldClick).toMatchObject({ count: 2 });
  if (holdsClickReports)
    expect(namedLine(report)).toMatch(/link "Pull requests"/);
});

// Playwright reports a right-click and a middle click before the page's
// note of it is told. A note of an earlier input can name the same element
// under the pointer: the note of the click before it, made when the element
// was inside another button, or the note of the right-click's own release,
// which reaches the page before the click is sent on.
it("names a click on an element the page moved into another button by the button it is in now, never by an earlier input's note", async () => {
  for (const { button, page, before, after } of [
    // Each button keeps its name, and its ref, when the star moves: the
    // note of the click before names button A.
    {
      button: "middle",
      page: `<button id="a" aria-label="Alpha"><span id="child" style="display:inline-block">Star</span></button>
             <button id="b" aria-label="Beta"></button>`,
      before: /button "Alpha"/,
      after: /button "Beta"/,
    },
    // Named by their text, both buttons are renamed when the star moves:
    // a note made before names refs the report's picture no longer lists.
    {
      button: "right",
      page: `<button id="a">Alpha <span id="child" style="display:inline-block">Star</span></button>
             <button id="b" oncontextmenu="event.preventDefault()">Beta</button>`,
      before: /button "Alpha Star"/,
      after: /button "Beta Star"/,
    },
  ] as const) {
    const browser = await onStockPlaywright(page);
    await reporting(browser);
    await browser.ask({ kind: "holdInputs", on: true });
    await browser.toldOf("inputsHeld");
    /** Sends the `count`th held click on, and gives the line of its
     * report's picture that names its target. */
    const named = async (count: number) => {
      await expect
        .poll(() => browser.told.filter(({ kind }) => kind === "inputHeld"))
        .toHaveLength(count);
      const { input } = browser.told.filter(
        (told) => told.kind === "inputHeld"
      )[count - 1] as Extract<BrowserSignal, { kind: "inputHeld" }>;
      await browser.ask({ kind: "passOn", input });
      await expect
        .poll(() =>
          browser.told.filter(({ kind }) => kind === "interactionReported")
        )
        .toHaveLength(count);
      const { report } = browser.told.filter(
        (told) => told.kind === "interactionReported"
      )[count - 1] as Extract<BrowserSignal, { kind: "interactionReported" }>;
      return namedLine(report);
    };

    await browser.click(browser.page.locator("#child"));
    expect(await named(1)).toMatch(before);

    await browser.page.evaluate(() =>
      document.querySelector("#b")!.append(document.querySelector("#child")!)
    );
    await browser.click(browser.page.locator("#child"), button);
    expect(await named(2)).toMatch(after);
  }
});

// Playwright holds a left click back to see whether a double click follows
// (1.63 and later; 1.62 holds nothing back), and reports it when its
// recorder is switched off. The click's report can still be on its way from
// the page then, most of all on a browser reached over a WebSocket, as an
// attached one: the adapter lets it arrive first.
it("reports a click made just before Playwright's recorder is switched off before the switch-off is answered", async () => {
  const browser = await onStockPlaywright(BUTTONS);
  await reporting(browser);

  await browser.click(browser.page.locator("#second"));
  await browser.ask({ kind: "reportInteractions", on: false });
  await browser.toldOf("reportingInteractions", (signal) => !signal.on);

  const reported = browser.told.findIndex(
    (signal) => signal.kind === "interactionReported"
  );
  const answered = browser.told.findIndex(
    (signal) => signal.kind === "reportingInteractions" && !signal.on
  );
  expect(reported).toBeGreaterThanOrEqual(0);
  expect(reported).toBeLessThan(answered);
});

it("reports typing once, and revises that report with each key typed into the same field", async () => {
  const browser = await onStockPlaywright(
    `<label>Item <input id="item" /></label>`
  );
  await reporting(browser);
  await browser.page.locator("#item").focus();

  // Keys given over the test's own connection, as a person's are.
  await browser.page.keyboard.type("abc");

  await browser.toldOf(
    "interactionRevised",
    (signal) => signal.report.values["text"] === "abc"
  );
  const typing = browser.told.filter(
    (signal) =>
      signal.kind === "interactionReported" ||
      signal.kind === "interactionRevised"
  );
  expect(
    typing.map((signal) => [
      signal.kind,
      "report" in signal ? signal.report.type : null,
      "report" in signal ? signal.report.values["text"] : null,
    ])
  ).toEqual([
    ["interactionReported", "fill", "a"],
    ["interactionRevised", "fill", "ab"],
    ["interactionRevised", "fill", "abc"],
  ]);
});

it("holds a click behind an input that still waits to be passed on, also once the pages no longer hold inputs back: input reaches the page in the order it was given", async () => {
  const browser = await onStockPlaywright(`${BUTTONS}
    <script>
      window.clicks = [];
      document.addEventListener("click", (event) =>
        window.clicks.push(event.target.id));
    </script>`);
  const clicks = () => browser.page.evaluate("window.clicks");
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  await browser.click(browser.page.locator("#first"));
  const first = await browser.toldOf("inputHeld");

  // The pages stop holding inputs back while the first click still waits.
  await browser.ask({ kind: "holdInputs", on: false });
  await browser.toldOf("inputsHeld", (signal) => !signal.on);
  await browser.click(browser.page.locator("#second"));

  // The second click is held behind the first: neither has reached the page.
  const second = await browser.toldOf(
    "inputHeld",
    (signal) => signal.input !== first.input
  );
  expect(await clicks()).toEqual([]);
  await browser.ask({ kind: "passOn", input: first.input });
  await browser.toldOf("inputPassedOn", ({ input }) => input === first.input);
  await browser.ask({ kind: "passOn", input: second.input });
  await browser.toldOf("inputPassedOn", ({ input }) => input === second.input);
  await expect.poll(clicks).toEqual(["first", "second"]);

  // Nothing waits any more: the next click is the page's own.
  await browser.click(browser.page.locator("#third"));
  await expect.poll(clicks).toEqual(["first", "second", "third"]);
  expect(
    browser.told.filter((signal) => signal.kind === "inputHeld")
  ).toHaveLength(2);
});

// Issue #1533: a list that comes up under the pointer on the press makes the
// browser give the click to the element holding the select and its list.
// Sent on again, it would reach the list. It is no click on the select
// either (#1552): its press is told of instead.
it("lets a click the browser gave to an element above the one pressed, as when a list came up under the pointer, reach the page untouched and tells of its press; behind an input that still waits, it swallows it", async () => {
  const browser = await onStockPlaywright(`
    <button id="other">Other</button>
    <h1>Cities</h1>
    <div id="picker" role="group" aria-label="City picker">
      <button id="city" style="display:block;width:200px;height:40px">Lisbon</button>
      <ul id="cities" hidden style="position:absolute;margin:0;padding:0;list-style:none;width:200px;background:#fff">
        <li id="porto" style="height:40px">Porto</li>
        <li style="height:40px">${linkRemovedOn("true", "Faro", "faro")}</li>
      </ul>
    </div>
    <script>
      window.clicks = [];
      document.addEventListener("click", (event) =>
        window.clicks.push(event.target.id || event.target.nodeName));
      const city = document.getElementById("city");
      const cities = document.getElementById("cities");
      city.addEventListener("mousedown", () => {
        const { left, top } = city.getBoundingClientRect();
        cities.style.left = left + scrollX + "px";
        cities.style.top = top + scrollY + "px";
        cities.hidden = false;
      });
      // Only Porto closes the list: Faro's link is named through its
      // selector on 1.62, which a hidden list leaves nothing to find.
      document
        .getElementById("porto")
        .addEventListener("click", () => (cities.hidden = true));
    </script>`);
  const clicks = () => browser.page.evaluate("window.clicks");
  const listUp = () => browser.page.locator("#cities").isVisible();
  const heldSoFar = () =>
    browser.told.filter((signal) => signal.kind === "inputHeld");
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  const pressedCity = {
    elements: [
      { role: "button", name: "Lisbon" },
      { role: "group", name: "City picker" },
    ],
    modifiers: 0,
  };

  // Behind a click that still waits, it is swallowed: sent on, it would
  // reach the list, and it would overtake that click. Its press is told of.
  await browser.click(browser.page.locator("#other"));
  const other = await browser.toldOf("inputHeld");
  await browser.click(browser.page.locator("#city"));
  await expect.poll(() => heldSoFar().length).toBe(2);
  expect(heldSoFar()[1]!.held).toEqual({
    kind: "click",
    count: 1,
    reachedAt: expect.any(Number),
    pressedAt: expect.any(Number),
    pressed: pressedCity,
  });
  expect(await clicks()).toEqual([]);
  await browser.ask({ kind: "passOn", input: other.input });
  await browser.toldOf("inputPassedOn", ({ input }) => input === other.input);
  await expect.poll(clicks).toEqual(["other"]);
  expect(await listUp()).toBe(true);
  // Porto, a click of its own, closes the list.
  await browser.click(browser.page.locator("#porto"));
  await expect.poll(() => heldSoFar().length).toBe(3);
  const porto = heldSoFar()[2]!;
  await browser.ask({ kind: "passOn", input: porto.input });
  await browser.toldOf("inputPassedOn", ({ input }) => input === porto.input);
  await expect.poll(clicks).toEqual(["other", "porto"]);
  expect(await listUp()).toBe(false);

  // With nothing waiting, it reaches the page as it came: the group that
  // holds the select and its list gets it, and the list stays up.
  await browser.click(browser.page.locator("#city"));
  await expect.poll(() => heldSoFar().length).toBe(4);
  const untouched = heldSoFar()[3]!;
  expect(untouched.held).toEqual({
    kind: "click",
    count: 1,
    reachedAt: expect.any(Number),
    pressedAt: expect.any(Number),
    pressed: pressedCity,
  });
  expect(await clicks()).toEqual(["other", "porto", "picker"]);
  expect(await listUp()).toBe(true);

  // A pick sent on right away, while Playwright still holds the report of
  // the click on the group, half a second for a double click (1.63 and
  // later): that report is dropped, and the pick's names the link the pick
  // removed, which only the pick's own note names (`linkRemovedOn`).
  const reports = () =>
    browser.told.filter((signal) => signal.kind === "interactionReported");
  await browser.click(browser.page.locator("#faro"));
  await expect.poll(() => heldSoFar().length).toBe(5);
  const pick = heldSoFar()[4]!;
  await browser.ask({ kind: "passOn", input: pick.input });
  await browser.toldOf("inputPassedOn", ({ input }) => input === pick.input);
  await browser.ask({ kind: "reportInteractions", on: false });
  await browser.toldOf("reportingInteractions", ({ on }) => !on);
  expect(reports().map(({ report }) => namedLine(report))).toEqual([
    expect.stringContaining('button "Other"'),
    expect.stringContaining("Porto"),
    expect.stringContaining('link "Faro"'),
  ]);
  expect(await clicks()).toEqual(["other", "porto", "picker", "faro"]);
});

const PICKER_IN_FRAME = `
    <button>Top</button>
    <iframe id="picker" title="Picker" style="width:300px;height:160px"></iframe>
    <template id="picker-page">
      <div role="group" aria-label="City picker">
        <button id="city" style="display:block;width:200px;height:40px;padding:0 0 0 100px;text-align:left"><span id="name">Lisbon</span></button>
      </div>
    </template>
    <script>
      document.getElementById("picker").srcdoc =
        document.getElementById("picker-page").innerHTML;
    </script>`;

// Each document holds its own inputs: one that reached a frame untouched
// can reach it ahead of a click the page still holds, and Playwright then
// reports it first. The adapter names the click its report is of.
it("names the click a report is of when one that reached a frame untouched overtakes a click the page still holds", async () => {
  const browser = await onStockPlaywright(PICKER_IN_FRAME);
  const frame = browser.page.frameLocator("#picker");
  const city = frame.getByRole("button", { name: "Lisbon" });
  await city.waitFor();
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  await browser.click(browser.page.getByRole("button", { name: "Top" }));
  const top = await browser.toldOf("inputHeld");
  // Pressed on the button's padding and released on its label: the button,
  // the element pressed, gets the click, while the label is under the
  // pointer.
  const { mouse } = browser.page;
  const button = (await city.boundingBox())!;
  const label = (await frame.locator("#name").boundingBox())!;
  await mouse.move(button.x + 20, button.y + button.height / 2);
  await mouse.down();
  await mouse.move(label.x + 10, label.y + label.height / 2, { steps: 3 });
  await mouse.up();
  const untouched = await browser.toldOf(
    "inputHeld",
    ({ held }) => held?.kind === "click" && held.reachedAt !== undefined
  );
  const first = await browser.toldOf("interactionReported");
  expect(first.of).toBe(untouched.input);
  expect(namedLine(first.report)).toContain('button "Lisbon"');

  await browser.ask({ kind: "passOn", input: top.input });
  const second = await browser.toldOf(
    "interactionReported",
    (signal) => signal !== first
  );
  expect(second.of).toBeUndefined();
  expect(second.report.selector).toContain("Top");
});

it("holds as a press exactly the keys Playwright reports as a press: a letter typed in a field is typing; Enter, an arrow key, Control with a letter and Tab are presses", async () => {
  const browser = await onStockPlaywright(
    `<label>Item <input id="item" /></label>`
  );
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  await browser.page.locator("#item").focus();

  // Tab last: it takes the focus out of the field.
  const keys = ["a", "Enter", "ArrowDown", "Control+a", "Tab"];
  const seen: { key: string; gate: boolean; playwright: boolean }[] = [];
  for (const key of keys) {
    const before = browser.told.length;
    // Given over the test's own connection, as a person's keys are. A page
    // that holds inputs holds every key, saying whether it is a press.
    await browser.page.keyboard.press(key);
    const { input, held } = await browser.toldOf(
      "inputHeld",
      (signal) => browser.told.indexOf(signal) >= before
    );
    await browser.ask({ kind: "passOn", input });
    await browser.toldOf("inputPassedOn", (signal) => signal.input === input);
    // Playwright reports a key at once, holding nothing back.
    await new Promise((resolve) => setTimeout(resolve, 300));
    const pressed = browser.told
      .slice(before)
      .some(
        (signal) =>
          signal.kind === "interactionReported" &&
          signal.report.type === "press"
      );
    seen.push({ key, gate: held?.kind === "press", playwright: pressed });
  }

  expect(seen).toEqual([
    { key: "a", gate: false, playwright: false },
    { key: "Enter", gate: true, playwright: true },
    { key: "ArrowDown", gate: true, playwright: true },
    { key: "Control+a", gate: true, playwright: true },
    { key: "Tab", gate: true, playwright: true },
  ]);
});

/** A page with a button, a frame with one, and a frame inside it with one. */
const FRAMES_IN_FRAMES = `
    <button>Top</button>
    <iframe id="outer" title="Outer"></iframe>
    <script>
      document.getElementById("outer").srcdoc =
        '<button>Middle</button><iframe id="inner" title="Inner"></iframe>' +
        '<script>document.getElementById("inner").srcdoc = "<button>Deep</button>";<\\/script>';
    </script>`;

/** Whether the Playwright under test shortens the way to a frame inside a
 * frame: from 1.63 it starts the selector with `internal:control=any-frame`
 * and enters only as many frames as it needs to find the target's frame
 * uniquely (`buildFullSelectorForFrame`); 1.62 enters each frame. */
const shortensFramePaths = (() => {
  const [major = 0, minor = 0] = underTest.version.split(".").map(Number);
  return major > 1 || minor >= 63;
})();

// How deep in frames a target is, as the timeline reads it from the
// selector Playwright reports (`scopesFor` in timeline/domain/target.ts): the
// steps of the selector, split at " >> ", that enter a frame.
it(`reports a click with a selector that enters its frame once, a click in the page with none, and a click in a frame inside a frame ${shortensFramePaths ? "by any frame" : "entering each frame"} (Playwright ${underTest.version})`, async () => {
  const browser = await onStockPlaywright(FRAMES_IN_FRAMES);
  const outer = browser.page.frameLocator("#outer");
  const inner = outer.frameLocator("#inner");
  await inner.getByRole("button", { name: "Deep" }).waitFor();
  await reporting(browser);

  for (const button of [
    browser.page.getByRole("button", { name: "Top" }),
    outer.getByRole("button", { name: "Middle" }),
    inner.getByRole("button", { name: "Deep" }),
  ]) {
    const before = browser.told.length;
    await browser.click(button);
    await browser.toldOf(
      "interactionReported",
      (signal) => browser.told.indexOf(signal) >= before
    );
  }

  const [top, middle, deep] = browser.told.flatMap((signal) =>
    signal.kind === "interactionReported"
      ? [signal.report.selector!.split(" >> ")]
      : []
  );
  const enters = (steps: string[]) =>
    steps.filter((step) => step === "internal:control=enter-frame").length;
  const anyFrame = (steps: string[]) =>
    steps.includes("internal:control=any-frame");
  expect([top, middle, deep].map((steps) => steps!.at(-1))).toEqual([
    expect.stringContaining("Top"),
    expect.stringContaining("Middle"),
    expect.stringContaining("Deep"),
  ]);
  expect([enters(top!), anyFrame(top!)]).toEqual([0, false]);
  expect([enters(middle!), anyFrame(middle!)]).toEqual([1, false]);
  if (shortensFramePaths) {
    expect(deep![0]).toBe("internal:control=any-frame");
    expect(enters(deep!)).toBeLessThan(2);
  } else expect([enters(deep!), anyFrame(deep!)]).toEqual([2, false]);
});

it(`gives a click in a frame inside a frame the target ref of its element, through the adapter and the timeline's rule (Playwright ${underTest.version})`, async () => {
  const browser = await onStockPlaywright(FRAMES_IN_FRAMES);
  const deep = browser.page
    .frameLocator("#outer")
    .frameLocator("#inner")
    .getByRole("button", { name: "Deep" });
  await deep.waitFor();
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  const { page } = await browser.toldOf("pageOpened");

  // As the recorder records a held click: its "before", then the click.
  await browser.click(deep);
  const { input } = await browser.toldOf("inputHeld");
  await browser.ask({ kind: "takeSnapshot", snapshot: "before", page });
  const { snapshot } = await browser.toldOf("snapshotTaken");
  await browser.ask({ kind: "passOn", input });
  const { report } = await browser.toldOf("interactionReported");

  const timeline = new Timeline();
  await timeline.add({
    kind: "visit",
    page,
    url: snapshot.url,
    cause: "initial",
  });
  await timeline.add({ kind: "snapshot", snapshot });
  await timeline.add({
    kind: "interaction",
    interaction: {
      page,
      report,
      before: snapshot.id,
      after: snapshot.id,
      at: 0,
    },
  });

  const [entry] = timeline.visits()[0]!.entries;
  const deepRef = /button "Deep"[^\n]*\[ref=(\w+)\]/.exec(snapshot.tree)?.[1];
  expect(deepRef).toMatch(/^f\d+e\d+$/);
  expect(entry).toMatchObject({
    kind: "interaction",
    interaction: { type: "click", targetRef: deepRef },
  });
});

it("tells that the page is a Settled Page only once it has stopped changing, for the page and the input the wait was asked for", async () => {
  // A click starts six changes, 150 ms apart: each comes within core's
  // quiet window of the one before, and the last well before its deadline.
  const browser = await onStockPlaywright(`
    <button id="load">Load</button>
    <ul id="items"></ul>
    <script>
      document.getElementById("load").addEventListener("click", () => {
        let added = 0;
        const add = () => {
          const item = document.createElement("li");
          item.textContent = "Item " + ++added;
          document.getElementById("items").append(item);
          window.lastChange = Date.now();
          if (added < 6) setTimeout(add, 150);
        };
        add();
      });
    </script>`);
  const items = () => browser.page.locator("#items li").count();

  await browser.click(browser.page.locator("#load"));
  await browser.ask({
    kind: "waitForSettled",
    page: "page_1",
    input: "input_1",
  });

  expect(await browser.toldOf("pageSettled")).toEqual({
    kind: "pageSettled",
    page: "page_1",
    input: "input_1",
  });
  const settled = Date.now();
  expect(await items()).toBe(6);
  expect(await browser.page.evaluate("window.lastChange")).toBeLessThan(
    settled
  );
});

it("counts every key typed into a field as the page's activity: it is a Settled Page only once typing has been quiet", async () => {
  // Typing changes a field's value and nothing of the page's structure.
  const browser = await onStockPlaywright(`<input id="field" />`);
  const field = browser.page.locator("#field");
  await field.focus();

  await browser.ask({
    kind: "waitForSettled",
    page: "page_1",
    input: "input_1",
  });
  // A key every 150 ms, under the quiet a Settled Page needs, for about a
  // second, well within the deadline.
  for (const key of "abcdef") {
    await browser.page.keyboard.type(key);
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  // No moment between two keys was quiet long enough.
  const settledWhileTyping = browser.told.some(
    ({ kind }) => kind === "pageSettled"
  );

  await browser.toldOf("pageSettled");
  expect(await field.inputValue()).toBe("abcdef");
  expect(settledWhileTyping).toBe(false);
});

it("holds every key while a held input waits, and lets keys reach the page again once asked to, unless the page held an input after the last one named", async () => {
  const browser = await onStockPlaywright(
    `<label>Item <input id="item" /></label>`
  );
  const typed = () => browser.page.locator("#item").inputValue();
  const held = () =>
    browser.told.filter((signal) => signal.kind === "inputHeld");
  /** Types one key, and the gate's answer: the input it held, if any. */
  const type = async (key: string) => {
    const before = held().length;
    await browser.page.keyboard.type(key);
    await new Promise((resolve) => setTimeout(resolve, 500));
    return held()[before];
  };
  const passOn = async (input: string) => {
    await browser.ask({ kind: "passOn", input });
    await browser.toldOf("inputPassedOn", (signal) => signal.input === input);
  };
  /** Nothing answers the request: the next key waits a moment for it. */
  const letThrough = async (upTo: string) => {
    await browser.ask({ kind: "letInputsThrough", page: "page_1", upTo });
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  };
  await reporting(browser);
  await browser.page.locator("#item").focus();
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  // From Record on, every key is held, typing included.
  const a = (await type("a"))!;
  const b = (await type("b"))!;
  expect(await typed()).toBe("");
  await passOn(a.input);
  await passOn(b.input);
  await expect.poll(typed).toBe("ab");

  // The page held b after a: letting through up to a still holds keys.
  await letThrough(a.input);
  const c = (await type("c"))!;
  expect(c).toBeDefined();
  expect(await typed()).toBe("ab");
  await passOn(c.input);
  await expect.poll(typed).toBe("abc");

  // Up to the last input the page held: the next key is the page's own.
  await letThrough(c.input);
  expect(await type("d")).toBeUndefined();
  await expect.poll(typed).toBe("abcd");
  expect(held()).toHaveLength(3);
});

/** The page a document left an input to because Playwright would not hear
 * of it, as the adapter tells of it. */
const notRecorded = (browser: Harness) =>
  browser.toldOf("inputsNotRecorded").then(({ page }) => page);
const MARK = `<button id="mark" onclick="this.textContent = 'Marked'">Mark</button>
  <label>Item <input id="item" /></label>`;
const PROTOTYPE_JS = `Object.defineProperty(Array.prototype, "toJSON", { configurable: true, value() { return "[" + this.map((item) => JSON.stringify(item)).join(", ") + "]"; } });`;
const REPLACED = `JSON.stringify = () => '{"tampered":true}';`;

/** A click and typing on the page, and what reached it. */
async function clickAndType(browser: Harness) {
  await browser.click(browser.page.locator("#mark"));
  await expect
    .poll(() => browser.page.locator("#mark").textContent())
    .toBe("Marked");
  await browser.page.locator("#item").focus();
  await browser.page.keyboard.type("ab");
  await expect
    .poll(() => browser.page.locator("#item").inputValue())
    .toBe("ab");
}

async function holding(browser: Harness) {
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
}

it.each([
  [
    "gives arrays a toJSON that writes them as a string, as Prototype.js 1.6 does",
    PROTOTYPE_JS,
  ],
  ["replaced JSON.stringify", REPLACED],
])(
  "leaves a click and typing to a page that %s, and tells that its inputs are not recorded: Playwright's bindings write every call with the page's JSON.stringify",
  async (_, script) => {
    const browser = await onStockPlaywright(
      `<script>${script}</script>${MARK}`
    );
    await holding(browser);

    await clickAndType(browser);

    expect(await notRecorded(browser)).toBe("page_1");
  }
);

it("holds a click on a page whose JSON.parse throws, which Playwright's calls do not use, and tells nothing of it", async () => {
  const browser = await onStockPlaywright(
    `<script>JSON.parse = () => { throw new Error("tampered JSON.parse"); };</script>${MARK}`
  );
  await holding(browser);

  await browser.click(browser.page.locator("#mark"));

  await browser.toldOf("inputHeld");
  expect(
    browser.told.filter((signal) => signal.kind === "inputsNotRecorded")
  ).toEqual([]);
});

it("tells of every input a document leaves to the page, so that a Visit the recording starts later in the same document hears of it too", async () => {
  const browser = await onStockPlaywright(
    `<script>${REPLACED}</script>${MARK}`
  );
  await holding(browser);
  const told = () =>
    browser.told.filter((signal) => signal.kind === "inputsNotRecorded");

  await browser.click(browser.page.locator("#mark"));
  await expect.poll(() => told().length).toBeGreaterThan(0);
  const first = told().length;

  await browser.click(browser.page.locator("#mark"));

  await expect.poll(() => told().length).toBeGreaterThan(first);
});

it("answers Stop for a page that replaced JSON.parse and JSON.stringify after its gate was in", async () => {
  const browser = await onStockPlaywright(MARK);
  await holding(browser);
  await browser.page.evaluate(
    `JSON.parse = () => { throw new Error("tampered JSON.parse"); }; ${REPLACED}`
  );
  await browser.click(browser.page.locator("#mark"));
  await expect
    .poll(() => browser.page.locator("#mark").textContent())
    .toBe("Marked");

  await stopAndContinue(browser, async () => {});
});

it("installs the gate on a page that made console.debug no function, and holds its click", async () => {
  const browser = await onStockPlaywright(
    `<script>console.debug = 1;</script>${MARK}`
  );
  await holding(browser);

  await browser.click(browser.page.locator("#mark"));

  await browser.toldOf("inputHeld");
});

it("tells of a document that changes JSON.stringify after Record, and leaves its click to it", async () => {
  const browser = await onStockPlaywright(MARK);
  await holding(browser);
  await browser.page.evaluate(REPLACED);

  await clickAndType(browser);

  expect(await notRecorded(browser)).toBe("page_1");
});

it("tells of a frame from another site, added after the page loaded, as of its page, and leaves its click to it", async () => {
  const browser = await onStockPlaywright(
    `<script>if (location.pathname === "/child") ${REPLACED}</script>${MARK}`
  );
  await holding(browser);
  const child = `${browser.url.replace("127.0.0.1", "localhost")}child`;
  await browser.page.evaluate((src) => {
    const frame = document.createElement("iframe");
    frame.src = src;
    document.body.append(frame);
  }, child);
  const mark = browser.page.frameLocator("iframe").locator("#mark");
  await mark.waitFor();

  await browser.click(mark);

  await expect.poll(() => mark.textContent()).toBe("Marked");
  expect(await notRecorded(browser)).toBe("page_1");
});

/** Resolves once a signal told from `since` on matches. */
const toldSince = (
  browser: Harness,
  since: number,
  matches: (signal: BrowserSignal) => boolean
) =>
  expect
    .poll(() => browser.told.slice(since).some(matches), { timeout: 10_000 })
    .toBe(true);

/** Stop and Continue, in the order the engine asks for them, each request
 * once the one before is answered: Stop lets inputs through, then switches
 * Playwright's recorder off; Continue switches it on, then holds inputs. */
async function stopAndContinue(browser: Harness, between: () => Promise<void>) {
  const steps: [Written<BrowserRequest>, (signal: BrowserSignal) => boolean][] =
    [
      [
        { kind: "holdInputs", on: false },
        (signal) => signal.kind === "inputsHeld" && !signal.on,
      ],
      [
        { kind: "reportInteractions", on: false },
        (signal) => signal.kind === "reportingInteractions" && !signal.on,
      ],
    ];
  const again: typeof steps = [
    [
      { kind: "reportInteractions", on: true },
      (signal) => signal.kind === "reportingInteractions" && signal.on,
    ],
    [
      { kind: "holdInputs", on: true },
      (signal) => signal.kind === "inputsHeld" && signal.on,
    ],
  ];
  for (const [request, answered] of steps) {
    const since = browser.told.length;
    await browser.ask(request);
    await toldSince(browser, since, answered);
  }
  await between();
  for (const [request, answered] of again) {
    const since = browser.told.length;
    await browser.ask(request);
    await toldSince(browser, since, answered);
  }
}

/** A click on `page`'s #mark, held, read and sent on as the engine asks,
 * and reported by Playwright. */
async function recordClick(browser: Harness, page: Page, id: string) {
  const held = browser.told.filter((signal) => signal.kind === "inputHeld");
  await browser.click(page.locator("#mark"));
  await expect
    .poll(
      () => browser.told.filter((signal) => signal.kind === "inputHeld").length
    )
    .toBe(held.length + 1);
  const { input } = browser.told.filter(
    (signal) => signal.kind === "inputHeld"
  )[held.length] as Extract<BrowserSignal, { kind: "inputHeld" }>;
  await browser.ask({ kind: "takeSnapshot", snapshot: "s1", page: id });
  await browser.toldOf("snapshotTaken");
  await browser.ask({ kind: "passOn", input });
  await expect.poll(() => page.locator("#mark").textContent()).toBe("Marked");
  await browser.toldOf("interactionReported");
}

it("records a click again once a page whose calls were lost can be heard, after Stop and Continue", async () => {
  const browser = await onStockPlaywright(
    `<script>window.realStringify = JSON.stringify; ${REPLACED}</script>${MARK}`
  );
  await holding(browser);

  await stopAndContinue(browser, () =>
    browser.page.evaluate("JSON.stringify = window.realStringify")
  );

  await recordClick(browser, browser.page, "page_1");
});

it("records a click on a page after Stop and Continue while another tab's calls are lost", async () => {
  const browser = await onStockPlaywright(
    `<script>if (location.pathname === "/broken") ${REPLACED}</script>${MARK}`
  );
  const [broken] = await Promise.all([
    browser.page.context().waitForEvent("page"),
    browser.page.evaluate((url) => window.open(url), `${browser.url}broken`),
  ]);
  await broken.locator("#mark").waitFor();
  await holding(browser);

  await stopAndContinue(browser, async () => {});

  await recordClick(browser, browser.page, "page_1");
});

// Issue #1529: a page that acts on the press can take the pressed element
// away, or leave, before the release, so that the browser fires no click
// and Playwright reports nothing. The gate tells of the press itself.
it("tells of a press the page acted on when the page cancelled its pointerdown, which then gives no mouseup", async () => {
  const browser = await onStockPlaywright(`
    <ul role="listbox" aria-label="Cities" style="margin:0;padding:0;list-style:none">
      <li id="paris" role="option" style="height:40px;width:200px">Paris</li>
    </ul>
    <script>
      // Picked on the pointerdown, as some menu libraries do: cancelling it
      // stops the mousedown and the mouseup.
      document.getElementById("paris").addEventListener("pointerdown", (event) => {
        event.preventDefault();
        event.currentTarget.remove();
      });
    </script>`);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  await browser.click(browser.page.locator("#paris"));
  const press = await browser.toldOf("inputHeld");
  expect(press.held).toMatchObject({
    kind: "click",
    pressed: {
      elements: [
        { role: "option", name: "Paris" },
        { role: "listbox", name: "Cities" },
      ],
    },
  });
});

it("tells of a press the page acted on with no click after it, with what it pressed, also when the page left on the press; Playwright reports neither", async () => {
  const browser = await onStockPlaywright(`
    <ul role="listbox" aria-label="Cities" style="margin:0;padding:0;list-style:none">
      <li id="paris" role="option" style="height:40px;width:200px">Paris</li>
    </ul>
    <input id="city" aria-label="City" style="height:40px" />
    <button id="go" style="height:40px">Go</button>
    <script>
      // Picked on the press, as an autocomplete does: the focus stays in
      // the field.
      document.getElementById("paris").addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.currentTarget.remove();
      });
      document.getElementById("go").addEventListener("mousedown", () => {
        if (location.pathname === "/") location.href = "/next";
      });
    </script>`);
  const held = () =>
    browser.told.filter(
      (signal): signal is Extract<BrowserSignal, { kind: "inputHeld" }> =>
        signal.kind === "inputHeld"
    );
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  // A click is held as ever, and its press is told of no further. Once it
  // is through, the page holds nothing: typing reaches it untouched.
  const { page } = await browser.toldOf("pageOpened");
  await browser.click(browser.page.locator("#city"));
  const city = await browser.toldOf("inputHeld");
  expect(city.held).toEqual({ kind: "click", count: 1 });
  await browser.ask({ kind: "passOn", input: city.input });
  await browser.toldOf("inputPassedOn", ({ input }) => input === city.input);
  await browser.ask({ kind: "letInputsThrough", page, upTo: city.input });

  // The option goes on the press: the release reaches the page, no click.
  await browser.click(browser.page.locator("#paris"));
  await expect.poll(() => held().length).toBe(2);
  expect(held()[1]!.held).toEqual({
    kind: "click",
    count: 1,
    reachedAt: expect.any(Number),
    pressedAt: expect.any(Number),
    pressed: {
      elements: [
        { role: "option", name: "Paris" },
        { role: "listbox", name: "Cities" },
      ],
      modifiers: 0,
    },
  });
  // What follows it is held, as after a click that reached the page
  // untouched: a key typed into the field now is no change of the press's.
  expect(await browser.page.evaluate("document.activeElement.id")).toBe("city");
  await browser.page.keyboard.press("a");
  await expect.poll(() => held().length).toBe(3);
  expect(held()[2]!.held).toEqual({ kind: "typing" });
  await browser.ask({ kind: "passOn", input: held()[2]!.input });
  await browser.toldOf(
    "inputPassedOn",
    ({ input }) => input === held()[2]!.input
  );

  // The page leaves on the press, and the release reaches the next page:
  // the press is told of before the page is told to be there.
  const go = await browser.page.locator("#go").boundingBox();
  await browser.page.mouse.move(go!.x + 10, go!.y + 10);
  await browser.page.mouse.down();
  await browser.page.waitForURL(/\/next$/);
  await browser.page.mouse.up();
  const arrived = await browser.toldOf("pageNavigated", ({ url }) =>
    url.endsWith("/next")
  );
  const left = held()[3]!;
  expect(left.held).toMatchObject({
    pressed: { elements: [{ role: "button", name: "Go" }] },
  });
  expect(browser.told.indexOf(left)).toBeLessThan(
    browser.told.indexOf(arrived)
  );

  // Playwright reports the click and the typing alone.
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  expect(held()).toHaveLength(4);
  expect(
    browser.told.flatMap((signal) =>
      signal.kind === "interactionReported" ? [signal.report.type] : []
    )
  ).toEqual(["click", "fill"]);
});

// Issue #1552: the browser gives a click to the nearest element that holds
// both the pressed element and the one released on. A selection from one
// paragraph into the next, and a press moved off its button before the
// release, end in a click on an element the person never pressed, which
// Playwright reports as a click there.
const STRAY = `
  <section id="text">
    <p id="one">The quick brown fox jumps over the lazy dog.</p>
    <p id="two">A second paragraph with other words in it.</p>
  </section>
  <button id="save" style="height:40px">Save</button>
  <script>
    window.sectionClicks = 0;
    document.getElementById("text").addEventListener("click", () => {
      window.sectionClicks += 1;
    });
  </script>`;

/** Selects text from the first paragraph into the second: the click goes
 * to the section. */
async function selectAcross(browser: Harness) {
  const { mouse } = browser.page;
  const one = (await browser.page.locator("#one").boundingBox())!;
  const two = (await browser.page.locator("#two").boundingBox())!;
  await mouse.move(one.x + 2, one.y + one.height / 2);
  await mouse.down();
  await mouse.move(two.x + 60, two.y + two.height / 2, { steps: 5 });
  await mouse.up();
}

/** The first paragraph, as the gate names it when a selection starts in
 * it; the section around it has no role or name to tell it by. */
const FIRST_PARAGRAPH = [
  {
    role: "paragraph",
    name: "",
    text: "The quick brown fox jumps over the lazy dog.",
  },
];

const heldOf = (browser: Harness) =>
  browser.told.filter(
    (signal): signal is Extract<BrowserSignal, { kind: "inputHeld" }> =>
      signal.kind === "inputHeld"
  );

it("tells of a press released on another element than it was made on as a press no click on it followed, lets its click reach the page, and drops Playwright's report of it", async () => {
  const browser = await onStockPlaywright(STRAY);
  const held = () => heldOf(browser);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  // A click on the button is told as a click, so the gate hears the page.
  await browser.click(browser.page.locator("#save"));
  const save = await browser.toldOf("inputHeld");
  expect(save.held).toEqual({ kind: "click", count: 1 });
  await browser.ask({ kind: "passOn", input: save.input });
  await browser.toldOf("inputPassedOn", ({ input }) => input === save.input);

  await selectAcross(browser);

  // Save pressed, moved away below everything and released: the click goes
  // to the html.
  const { mouse } = browser.page;
  const button = (await browser.page.locator("#save").boundingBox())!;
  const bottom = await browser.page.evaluate(() => window.innerHeight - 5);
  await mouse.move(button.x + 10, button.y + 10);
  await mouse.down();
  await mouse.move(button.x + 10, bottom, { steps: 5 });
  await mouse.up();

  await expect.poll(() => held().length).toBe(3);
  expect(held()[1]!.held).toEqual({
    kind: "click",
    count: 1,
    reachedAt: expect.any(Number),
    pressedAt: expect.any(Number),
    pressed: { elements: FIRST_PARAGRAPH, modifiers: 0 },
  });
  expect(held()[2]!.held).toEqual({
    kind: "click",
    count: 1,
    reachedAt: expect.any(Number),
    pressedAt: expect.any(Number),
    pressed: { elements: [{ role: "button", name: "Save" }], modifiers: 0 },
  });
  // The section's own listener heard its click.
  expect(await browser.page.evaluate("window.sectionClicks")).toBe(1);

  // Switched off once every report it held back is in: neither comes.
  await browser.ask({ kind: "reportInteractions", on: false });
  await browser.toldOf("reportingInteractions", ({ on }) => !on);
  expect(held()).toHaveLength(3);
  expect(
    browser.told.flatMap((signal) =>
      signal.kind === "interactionReported" ? [signal.report.selector] : []
    )
  ).toEqual(['internal:role=button[name="Save"i]']);
});

it("swallows the click of a press released on another element while a click it held still waits, and tells of the press all the same", async () => {
  const browser = await onStockPlaywright(STRAY);
  const held = () => heldOf(browser);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  // Held, and not passed on yet.
  await browser.click(browser.page.locator("#save"));
  const save = await browser.toldOf("inputHeld");

  await selectAcross(browser);
  await expect.poll(() => held().length).toBe(2);
  expect(held()[1]!.held).toMatchObject({
    reachedAt: expect.any(Number),
    pressedAt: expect.any(Number),
    pressed: { elements: FIRST_PARAGRAPH },
  });
  // Sent on later, it would reach the paragraph under the pointer, which
  // the browser did not give it to; it would also overtake the held click.
  expect(await browser.page.evaluate("window.sectionClicks")).toBe(0);

  await browser.ask({ kind: "passOn", input: save.input });
  await browser.toldOf("inputPassedOn", ({ input }) => input === save.input);
  await browser.ask({ kind: "reportInteractions", on: false });
  await browser.toldOf("reportingInteractions", ({ on }) => !on);
  expect(await browser.page.evaluate("window.sectionClicks")).toBe(0);
  expect(
    browser.told.flatMap((signal) =>
      signal.kind === "interactionReported" ? [signal.report.selector] : []
    )
  ).toEqual(['internal:role=button[name="Save"i]']);
});

// A page's own listener on the window runs after the gate's and before
// Playwright's recorder, which listens on the document: a click it stops
// there reaches the gate, which tells of its press, and Playwright reports
// nothing of it.
it("takes no later click's report for the report of a click released on another element that Playwright never saw", async () => {
  const browser = await onStockPlaywright(`${STRAY}
    <script>
      window.addEventListener("click", (event) => {
        if (event.target.id === "text") event.stopPropagation();
      }, true);
    </script>`);
  const held = () => heldOf(browser);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  const passOn = async (input: string) => {
    await browser.ask({ kind: "passOn", input });
    await browser.toldOf("inputPassedOn", (signal) => signal.input === input);
  };

  await browser.click(browser.page.locator("#save"));
  await passOn((await browser.toldOf("inputHeld")).input);
  await browser.toldOf("interactionReported");

  await selectAcross(browser);
  await expect.poll(() => held().length).toBe(2);
  expect(held()[1]!.held).toMatchObject({
    pressed: { elements: FIRST_PARAGRAPH },
  });

  await browser.click(browser.page.locator("#save"));
  await expect.poll(() => held().length).toBe(3);
  await passOn(held()[2]!.input);

  await browser.ask({ kind: "reportInteractions", on: false });
  await browser.toldOf("reportingInteractions", ({ on }) => !on);
  expect(
    browser.told.flatMap((signal) =>
      signal.kind === "interactionReported" ? [signal.report.selector] : []
    )
  ).toEqual([
    'internal:role=button[name="Save"i]',
    'internal:role=button[name="Save"i]',
  ]);
});

// Playwright holds a left click's report back for half a second, and a
// click of the same element with a higher count takes its place: then the
// browser numbers a press made right after a click, near it, as a second
// click, though the browser gave its click to an element above the one
// pressed.
it("keeps a click's report that Playwright replaced with the report of a click released on another element right after it", async () => {
  const browser = await onStockPlaywright(
    STRAY.replace(
      '<section id="text">',
      '<section id="text" style="padding:20px">'
    )
  );
  const held = () => heldOf(browser);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  // On the section itself, in its padding.
  const { mouse } = browser.page;
  const section = (await browser.page.locator("#text").boundingBox())!;
  await mouse.click(section.x + 5, section.y + 5);
  const click = await browser.toldOf("inputHeld");
  await browser.ask({ kind: "passOn", input: click.input });
  await browser.toldOf("inputPassedOn", ({ input }) => input === click.input);

  // Pressed near it on the first paragraph, as the second click, and
  // released on the second: the section gets it.
  const one = (await browser.page.locator("#one").boundingBox())!;
  const two = (await browser.page.locator("#two").boundingBox())!;
  await mouse.move(one.x + 2, one.y + 2);
  await mouse.down({ clickCount: 2 });
  await mouse.move(two.x + 60, two.y + two.height / 2, { steps: 2 });
  await mouse.up({ clickCount: 2 });
  await expect.poll(() => held().length).toBe(2);
  expect(await browser.page.evaluate("window.sectionClicks")).toBe(2);

  await browser.ask({ kind: "reportInteractions", on: false });
  await browser.toldOf("reportingInteractions", ({ on }) => !on);
  const reports = browser.told.flatMap((signal) =>
    signal.kind === "interactionReported" ? [signal.report] : []
  );
  expect(reports).toHaveLength(1);
  expect(reports[0]!.selector).toContain("text");
  expect(reports[0]!.values).toMatchObject({ clickCount: 1 });
});

// Issue #1535: the person's second press of a double click can come while
// the first click is sent on. Were the click's press sent then, its release
// would end the person's press: the page would get one click, no second
// and no double click.
it("sends a held click's press on only once the person holds no button down: a second press that comes while the click is on its way makes a double click, as without the gate", async () => {
  const browser = await onStockPlaywright(
    `<button id="open">Open</button>
    <script>
      window.seen = [];
      for (const type of ["click", "dblclick"])
        document.getElementById("open").addEventListener(type, (event) => {
          seen.push(type + " " + event.detail);
        });
    </script>`
  );
  const held = () =>
    browser.told.filter(
      (signal): signal is Extract<BrowserSignal, { kind: "inputHeld" }> =>
        signal.kind === "inputHeld"
    );
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");

  const box = (await browser.page.locator("#open").boundingBox())!;
  const { mouse } = browser.page;
  await mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await mouse.down();
  await mouse.up();
  const first = await browser.toldOf("inputHeld");
  // As on a loaded runner: the second press comes once the gate has opened
  // for the first click, before its press is sent, and ends 40 ms later, as
  // the recorder fixture's double click does. The page holds the gate's
  // answer back until the test has pressed.
  type Paused = {
    __aymeRecorderGate: { open: (...args: unknown[]) => Promise<boolean> };
    resume?: () => void;
  };
  await browser.page.evaluate(() => {
    const page = window as unknown as Paused;
    const gate = page.__aymeRecorderGate;
    const open = gate.open;
    gate.open = async (...args) => {
      const answer = await open(...args);
      gate.open = open;
      await new Promise<void>((resolve) => (page.resume = resolve));
      return answer;
    };
  });
  await browser.ask({ kind: "passOn", input: first.input });
  await expect
    .poll(() => browser.page.evaluate(() => "resume" in window))
    .toBe(true);
  await mouse.down({ clickCount: 2 });
  setTimeout(() => void mouse.up({ clickCount: 2 }), 40);
  await browser.page.evaluate(() => (window as unknown as Paused).resume!());
  await browser.toldOf("inputPassedOn", ({ input }) => input === first.input);

  // The second click is held, as any click is, and sent on after it.
  await expect.poll(() => held().length).toBe(2);
  const second = held()[1]!;
  expect(second.held).toEqual({ kind: "click", count: 2 });
  await browser.ask({ kind: "passOn", input: second.input });
  await browser.toldOf("inputPassedOn", ({ input }) => input === second.input);

  await expect
    .poll(() => browser.page.evaluate("seen"))
    .toEqual(["click 1", "click 2", "dblclick 2"]);
  // Playwright tells of one double click: one report of count 2, or, on
  // 1.62, its first click's report revised to count 2.
  const reported = () =>
    browser.told.flatMap((signal) =>
      signal.kind === "interactionReported" ||
      signal.kind === "interactionRevised"
        ? [[signal.report.type, signal.report.values["clickCount"]]]
        : []
    );
  await expect.poll(() => reported().at(-1)).toEqual(["click", 2]);
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  if (holdsClickReports) expect(reported()).toHaveLength(1);
});

// A held click waits for the person's release before its press is sent. A
// page that goes elsewhere meanwhile has another document under the click's
// place: the click goes to no other document (`PassGone` in
// lifecycle-model/Recorder.tla), and the keys held for it are let go.
it("sends a held click to no other document: one whose page goes elsewhere while it waits for the person's release is gone, and its modifiers are let go", async () => {
  const browser = await onStockPlaywright(
    `<button id="open">Open</button>
    <script>
      window.seen = [];
      document.getElementById("open").addEventListener("click", (event) => {
        seen.push("click " + event.shiftKey);
      });
    </script>`
  );
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  const held = () =>
    browser.told.filter(
      (signal): signal is Extract<BrowserSignal, { kind: "inputHeld" }> =>
        signal.kind === "inputHeld"
    );

  const box = (await browser.page.locator("#open").boundingBox())!;
  const { mouse, keyboard } = browser.page;
  await mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await keyboard.down("Shift");
  await mouse.down();
  await mouse.up();
  await keyboard.up("Shift");
  const first = await browser.toldOf("inputHeld");
  // The person presses again, below the button, and holds it.
  await mouse.move(box.x + box.width / 2, box.y + box.height + 40);
  await mouse.down();
  type Waiting = {
    __aymeRecorderGate: { press: (...args: unknown[]) => Promise<unknown> };
    waiting?: boolean;
  };
  await browser.page.evaluate(() => {
    const page = window as unknown as Waiting;
    const gate = page.__aymeRecorderGate;
    const press = gate.press;
    gate.press = (...args) => {
      page.waiting = true;
      return press(...args);
    };
  });
  await browser.ask({ kind: "passOn", input: first.input });
  await expect
    .poll(() => browser.page.evaluate(() => "waiting" in window))
    .toBe(true);
  await browser.page.reload();
  await mouse.up();

  await browser.toldOf("inputGone", ({ input }) => input === first.input);
  expect(browser.told).not.toContainEqual(
    expect.objectContaining({ kind: "inputPassedOn", input: first.input })
  );
  // The new document got no click, and its next click carries no Shift.
  const clicks = held().length;
  await mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await mouse.down();
  await mouse.up();
  await expect.poll(() => held().length).toBe(clicks + 1);
  const next = held().at(-1)!;
  await browser.ask({ kind: "passOn", input: next.input });
  await browser.toldOf("inputPassedOn", ({ input }) => input === next.input);
  await expect
    .poll(() => browser.page.evaluate("seen"))
    .toEqual(["click false"]);
});

// A click in a frame is sent at its place in the page, which the frame's
// place gives. The page can move the frame while the click waits for the
// person's release, as a banner that comes in above it does.
it("sends a held click in a frame to where the frame is once the person's release came: a frame the page moved while the click waited gets it all the same", async () => {
  const browser = await onStockPlaywright(
    `<div id="banner"></div>
    <iframe style="height: 120px" srcdoc="<button onclick='window.clicks = (window.clicks || 0) + 1'>In frame</button>"></iframe>`
  );
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  const frame = browser.page.frames()[1]!;
  const box = (await frame.getByRole("button").boundingBox())!;
  const { mouse } = browser.page;
  await mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await mouse.down();
  await mouse.up();
  const first = await browser.toldOf("inputHeld");
  // The person presses again, below the button in the frame, and holds it.
  await mouse.move(box.x + box.width / 2, box.y + box.height + 30);
  await mouse.down();
  type Waiting = {
    __aymeRecorderGate: { press: (...args: unknown[]) => Promise<unknown> };
    waiting?: boolean;
  };
  await frame.evaluate(() => {
    const page = window as unknown as Waiting;
    const gate = page.__aymeRecorderGate;
    const press = gate.press;
    gate.press = (...args) => {
      page.waiting = true;
      return press(...args);
    };
  });
  await browser.ask({ kind: "passOn", input: first.input });
  await expect.poll(() => frame.evaluate(() => "waiting" in window)).toBe(true);
  await browser.page.evaluate(() => {
    document.getElementById("banner")!.style.height = "100px";
  });
  await mouse.up();

  await browser.toldOf("inputPassedOn", ({ input }) => input === first.input);
  await expect.poll(() => frame.evaluate("window.clicks")).toBe(1);
});

// The keys held for a click are down while it waits for the person's
// release. When the place of its frame cannot be read after that wait, as
// of a frame the page took away meanwhile, the click has nowhere to go: the
// request fails, and the keys are let go all the same, or every click
// after it would carry them.
it("lets go of a held click's modifiers when the place of its frame cannot be read once its wait is over: the next click carries none", async () => {
  const browser = await onStockPlaywright(
    `<button id="open">Open</button>
    <iframe style="height: 120px" srcdoc="<button>In frame</button>"></iframe>
    <script>
      window.seen = [];
      document.getElementById("open").addEventListener("click", (event) => {
        seen.push("click " + event.shiftKey);
      });
      // What the adapter reads the frame's place by.
      document.querySelector("iframe").getBoundingClientRect = () => {
        throw new Error("The frame has no place.");
      };
    </script>`
  );
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  const held = () =>
    browser.told.filter(
      (signal): signal is Extract<BrowserSignal, { kind: "inputHeld" }> =>
        signal.kind === "inputHeld"
    );

  const frame = browser.page.frames()[1]!;
  const inFrame = (await frame.getByRole("button").boundingBox())!;
  const { mouse, keyboard } = browser.page;
  await mouse.move(
    inFrame.x + inFrame.width / 2,
    inFrame.y + inFrame.height / 2
  );
  await keyboard.down("Shift");
  await mouse.down();
  await mouse.up();
  await keyboard.up("Shift");
  const first = await browser.toldOf("inputHeld");
  await browser.ask({ kind: "passOn", input: first.input });
  await browser.toldOf("requestFailed");
  expect(browser.told).not.toContainEqual(
    expect.objectContaining({ kind: "inputPassedOn", input: first.input })
  );

  const open = (await browser.page.locator("#open").boundingBox())!;
  const clicks = held().length;
  await mouse.move(open.x + open.width / 2, open.y + open.height / 2);
  await mouse.down();
  await mouse.up();
  await expect.poll(() => held().length).toBe(clicks + 1);
  const next = held().at(-1)!;
  await browser.ask({ kind: "passOn", input: next.input });
  await browser.toldOf("inputPassedOn", ({ input }) => input === next.input);
  await expect
    .poll(() => browser.page.evaluate("seen"))
    .toEqual(["click false"]);
});

// A held click waits for the person's release a second at most. The wall
// clock can go back meanwhile, as when the system's time is set.
it("sends a held click on a second after the person pressed and held, also when the page's clock goes back meanwhile", async () => {
  const browser = await onStockPlaywright(`<button id="open">Open</button>`);
  await reporting(browser);
  await browser.ask({ kind: "holdInputs", on: true });
  await browser.toldOf("inputsHeld");
  const box = (await browser.page.locator("#open").boundingBox())!;
  const { mouse } = browser.page;
  await mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await mouse.down();
  await mouse.up();
  const first = await browser.toldOf("inputHeld");
  // The person presses again, below the button, and holds it.
  await mouse.move(box.x + box.width / 2, box.y + box.height + 40);
  await mouse.down();
  // Each reading of the clock is an hour before the last.
  await browser.page.evaluate(() => {
    const now = Date.now;
    let back = 0;
    Date.now = () => now() - (back += 3_600_000);
  });
  await browser.ask({ kind: "passOn", input: first.input });

  await expect
    .poll(
      () =>
        browser.told.some(
          (signal) =>
            signal.kind === "inputPassedOn" && signal.input === first.input
        ),
      { timeout: 5_000 }
    )
    .toBe(true);
  await mouse.up();
});
