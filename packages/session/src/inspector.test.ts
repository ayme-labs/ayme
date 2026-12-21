import { describe, expect, it } from "vitest";

import { startScriptedSession, windowOn } from "../testing";
import type { InspectorEvent } from "./session/domain";

// The Inspector on a Session, through the Session's interface on the
// scripted browser: what `ayme inspect` and the Inspector window ask, and
// what the window is told.

/** Where the scripted Session's process serves its Inspector window. */
const WINDOW = "http://127.0.0.1:4444/inspector";

const opening = { open: { headed: false }, inspector: WINDOW } as const;

/** Whether `promise` is still pending once everything ready to run ran. */
async function pending(promise: Promise<unknown>): Promise<boolean> {
  let settled = false;
  void promise.then(() => (settled = true));
  for (let turn = 0; turn < 20; turn++)
    await new Promise((resolve) => setImmediate(resolve));
  return !settled;
}

/** A call of the window on the contract of the Tab it shows as `tab`. */
const contract = (method: string, params: unknown, tab: number) => ({
  inspector: {
    contract: {
      method,
      ...(params === undefined ? {} : { params }),
      tab,
    },
  },
});

/** The Tab the window that heard `heard` was told last. */
const shownTab = (heard: readonly InspectorEvent[]) =>
  heard.findLast((event) => "tab" in event) as
    { tab: number; noTab?: true } | undefined;

it("ayme inspect is answered with the address of the Session's Inspector window, the same each time", async () => {
  const { session } = await startScriptedSession({ ...opening, name: "shop" });
  const answer = {
    ok: true,
    text: `The Inspector of the Session shop is at ${WINDOW}.\nOpen that address in a browser. It works until the Session ends.`,
    data: { address: WINDOW },
  };

  expect(await session.ask({ inspector: { window: {} } })).toEqual(answer);
  expect(await session.ask({ inspector: { window: {} } })).toEqual(answer);
});

it("a window's call on the contract is answered by the Host of the Tab it shows, the most recently active, and follows the browser automation to another", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.answerInspector(async (method) => ({ from: "first", method }));
  const window = await windowOn(session);

  expect(await window.ask("getState")).toEqual({
    ok: true,
    text: "",
    data: { from: "first", method: "getState" },
  });
  const second = browser.openTab("http://127.0.0.1:5173/other");
  second.answerInspector(async (method, params) => ({
    from: "second",
    params,
  }));
  await expect.poll(() => window.tab()).toBe(2);

  expect(await window.ask("look", { deep: true })).toMatchObject({
    data: { from: "second", params: { deep: true } },
  });
  expect(second.hosted).toBe(true);
});

it("a Tab that shows the Inspector window is never the one the Session works on, and has no id", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.show({
    tab: { url: "http://127.0.0.1:5173/shop", title: "Shop" },
    pageObjectTree: "ShopPage",
    tools: [],
  });
  // A person opened the address in the Session's own browser.
  const windowTab = browser.openTab(`${WINDOW}?a=1`);
  const window = await windowOn(session);

  expect(await session.ask({ pageObjects: {} })).toMatchObject({
    ok: true,
    text: expect.stringMatching(
      /^Tab t1: Shop \(http:\/\/127\.0\.0\.1:5173\/shop\)/
    ),
  });
  expect(await window.ask("getState")).toMatchObject({ ok: true });
  expect(
    await session.ask({ pageObjects: { tab: `${WINDOW}?a=1` } })
  ).toMatchObject({
    ok: false,
  });
  expect(windowTab.hosted).toBe(false);
  expect(windowTab.inspectorCalls).toEqual([]);
  // Nor does it get an id: the next Tab is the Session's second.
  browser.openTab("http://127.0.0.1:5173/basket");
  expect(await session.ask({ pageObjects: {} })).toMatchObject({
    text: expect.stringMatching(
      /^Tab t2: http:\/\/127\.0\.0\.1:5173\/basket\n/
    ),
  });
});

it("a window's call when no tab is open is answered that no tab is open", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.close();
  const window = await windowOn(session);

  expect(await window.ask("getState")).toEqual({
    ok: false,
    text: "No tab is open in the Session's browser. Open one with your browser automation, then run ayme again.",
  });
});

it("a Run from the window waits for the Run under way on its Tab, and a command's Run waits for the window's", async () => {
  const { session, browser } = await startScriptedSession(opening);
  let releaseCommand = () => {};
  browser.answerRuns(
    () =>
      new Promise(
        (resolve) => (releaseCommand = () => resolve({ settled: true }))
      )
  );
  const window = await windowOn(session);
  const command = session.ask({ call: { tool: "Basket.add", input: {} } });
  await pending(command);

  const fromWindow = window.ask("runTool", {
    name: "Basket.clear",
    input: {},
    by: "inspector",
  });

  expect(await pending(fromWindow)).toBe(true);
  expect(browser.inspectorCalls).toEqual([]);
  let releaseWindow = () => {};
  browser.answerInspector(
    (method) =>
      new Promise((resolve) => (releaseWindow = () => resolve({ ran: method })))
  );
  releaseCommand();
  expect(await command).toMatchObject({ ok: true });
  await pending(fromWindow);
  expect(browser.inspectorCalls.map(({ method }) => method)).toEqual([
    "runTool",
  ]);

  const next = session.ask({ call: { tool: "Basket.add", input: {} } });
  expect(await pending(next)).toBe(true);
  expect(browser.runs).toHaveLength(1);
  releaseWindow();

  expect(await fromWindow).toEqual({
    ok: true,
    text: "",
    data: { ran: "runTool" },
  });
  await pending(next);
  releaseCommand();
  expect(await next).toMatchObject({ ok: true });
  expect(browser.runs).toHaveLength(2);
});

it("a window's reads take no turn: they are answered while a Run is under way", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const window = await windowOn(session);
  browser.answerRuns(() => new Promise(() => {}));
  void session.ask({ call: { tool: "Basket.hold", input: {} } });
  await pending(session.ask({ tools: {} }));

  expect(await window.ask("look")).toMatchObject({ ok: true });
  expect(
    await window.ask("highlight", { layer: "hover", refs: ["e1"] })
  ).toMatchObject({
    ok: true,
  });
});

it("a window's call the contract fails is answered with why", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.answerInspector(() =>
    Promise.reject(new Error('The Inspector contract has no "nope".'))
  );
  const window = await windowOn(session);

  expect(await window.ask("nope")).toEqual({
    ok: false,
    text: 'The Inspector contract has no "nope".',
  });
});

it("a window hears the contract's events of the Tab the Session works on, and is told when the Session works on another Tab", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const window = session.listen();
  await expect.poll(() => browser.inspectorListeners).toBe(1);

  browser.tellInspector({ revision: 1 });
  const second = browser.openTab("http://127.0.0.1:5173/other");
  await expect.poll(() => second.inspectorListeners).toBe(1);
  browser.tellInspector({ revision: 2 });
  second.tellInspector({ revision: 1, tab: "second" });

  await expect
    .poll(() => window.heard)
    .toEqual([
      { tab: 1 },
      { contract: { revision: 1 } },
      { tab: 2 },
      { contract: { revision: 1, tab: "second" } },
    ]);
  expect(browser.inspectorListeners).toBe(0);
});

/** A Run of `name` from the window, on the Tab it shows as `tab`. */
const runFromWindow = (tab: number, name: string, input: unknown = {}) =>
  contract("runTool", { name, input, by: "inspector" }, tab);

it("a window's call is made on the Tab the window shows, even when the browser automation brought another to the front before the Session read its tab list", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const window = session.listen();
  await expect.poll(() => shownTab(window.heard)).toEqual({ tab: 1 });
  const release = browser.holdTabList();
  const second = browser.openTab("http://127.0.0.1:5173/other");

  expect(await session.ask(runFromWindow(1, "Basket.add"))).toMatchObject({
    ok: true,
  });

  expect(browser.inspectorCalls.map(({ method }) => method)).toEqual([
    "runTool",
  ]);
  expect(second.inspectorCalls).toEqual([]);
  release();
});

it("a window's call that names a Tab the Session no longer shows is refused before any work on the page", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const window = session.listen();
  await expect.poll(() => shownTab(window.heard)).toEqual({ tab: 1 });
  // The window opened a tool's form; the browser automation brings another
  // Tab forward before the developer presses Run.
  const second = browser.openTab("http://127.0.0.1:5173/other");
  await expect.poll(() => shownTab(window.heard)).toEqual({ tab: 2 });

  expect(await session.ask(runFromWindow(1, "Basket.add"))).toEqual({
    ok: false,
    text: "The Inspector shows another Tab now, so ayme did not carry out this call on the Tab the window showed.",
  });
  expect(await session.ask(contract("look", undefined, 1))).toMatchObject({
    ok: false,
  });

  expect(browser.inspectorCalls).toEqual([]);
  expect(second.inspectorCalls).toEqual([]);
  expect(await session.ask(contract("look", undefined, 2))).toMatchObject({
    ok: true,
    data: "look",
  });
});

it("a window's Run that started finishes on its own Tab when the Session shows another", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const window = session.listen();
  await expect.poll(() => shownTab(window.heard)).toEqual({ tab: 1 });
  let finish = () => {};
  browser.answerInspector(
    () => new Promise((resolve) => (finish = () => resolve("first's Run")))
  );
  const run = session.ask(runFromWindow(1, "Basket.add"));
  await expect.poll(() => browser.inspectorCalls).toHaveLength(1);

  const second = browser.openTab("http://127.0.0.1:5173/other");
  await expect.poll(() => shownTab(window.heard)).toEqual({ tab: 2 });
  finish();

  expect(await run).toEqual({ ok: true, text: "", data: "first's Run" });
  expect(second.inspectorCalls).toEqual([]);
});

it("a window's Run of a tool whose Page Object Id is of another Tab is refused", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const second = browser.openTab("http://127.0.0.1:5173/other");
  expect(await session.ask({ tools: {} })).toMatchObject({ ok: true });
  second.give("po9", "Basket");
  second.activate();
  browser.activate();
  const window = session.listen();
  await expect.poll(() => shownTab(window.heard)).toEqual({ tab: 1 });

  expect(
    await session.ask(runFromWindow(1, "Basket.add", { id: "po9" }))
  ).toEqual({
    ok: false,
    text: "po9 is a Page Object of the tab that shows http://127.0.0.1:5173/other, not of the Tab the Inspector shows.",
  });
  expect(browser.inspectorCalls).toEqual([]);
  expect(second.inspectorCalls).toEqual([]);
});

it("a window's Run of a tool whose Page Object Id is of the Tab it shows runs there, as the Inspector's", async () => {
  const { session, browser } = await startScriptedSession(opening);
  expect(await session.ask({ tools: {} })).toMatchObject({ ok: true });
  browser.give("po1", "Basket");
  const window = session.listen();
  await expect.poll(() => shownTab(window.heard)).toEqual({ tab: 1 });

  expect(
    await session.ask(runFromWindow(1, "Basket.add", { id: "po1" }))
  ).toMatchObject({ ok: true });
  expect(browser.inspectorCalls).toEqual([
    {
      method: "runTool",
      params: { name: "Basket.add", input: { id: "po1" }, by: "inspector" },
    },
  ]);
});

it("a window's Run of a tool whose class has no Page Object Root runs on the Tab it shows, whichever Tab gave the id in its input", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const second = browser.openTab("http://127.0.0.1:5173/other");
  expect(await session.ask({ tools: {} })).toMatchObject({ ok: true });
  second.give("po9", "Basket");
  browser.rootless("Basket");
  browser.activate();
  const window = session.listen();
  await expect.poll(() => shownTab(window.heard)).toEqual({ tab: 1 });

  expect(
    await session.ask(runFromWindow(1, "Basket.add", { id: "po9" }))
  ).toMatchObject({ ok: true });
  expect(browser.inspectorCalls).toHaveLength(1);
  expect(second.inspectorCalls).toEqual([]);
});

it("a window's Run on a Tab that closed before the window was told is answered that the tab was closed", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const other = browser.openTab("http://127.0.0.1:5173/other");
  const window = await windowOn(session);
  // The window keeps showing the Tab until a reading tells it of the close.
  const release = browser.holdTabList();
  await expect.poll(() => browser.tabListReads).toBeGreaterThan(1);
  const shown = window.tab();

  other.close();
  await new Promise((resolve) => setImmediate(resolve));

  expect(
    await session.ask(runFromWindow(shown, "Basket.add", { id: "po1" }))
  ).toEqual({
    ok: false,
    text: "The tab was closed before ayme answered this command.",
  });
  release();
});

it("a window's call naming a Tab when no window listens is answered that the Inspector shows another Tab", async () => {
  const { session, browser } = await startScriptedSession(opening);

  expect(await session.ask(contract("look", undefined, 1))).toEqual({
    ok: false,
    text: "The Inspector shows another Tab now, so ayme did not carry out this call on the Tab the window showed.",
  });
  expect(browser.inspectorCalls).toEqual([]);
});

it("a window's call other than a Run reaches the Tab's Host with its params as the window gave them, and a Run's params that are no object as the Inspector's alone", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const window = await windowOn(session);

  await window.ask("look", { depth: 2 });
  await window.ask("runTool", "Basket.add");

  expect(browser.inspectorCalls).toEqual([
    { method: "look", params: { depth: 2 } },
    { method: "runTool", params: { by: "inspector" } },
  ]);
});

it("a window that shows a Tab is told it shows no Tab once the last Tab closed, then the next Tab that opens, as a new Tab", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const window = session.listen();
  await expect.poll(() => shownTab(window.heard)).toEqual({ tab: 1 });

  browser.close();

  await expect
    .poll(() => shownTab(window.heard))
    .toEqual({ tab: 2, noTab: true });

  browser.openTab("http://127.0.0.1:5173/shop");

  await expect.poll(() => shownTab(window.heard)).toEqual({ tab: 3 });
});

it("a window that listens while no tab is open is told the first Tab that opens, as a new Tab", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.close();
  const window = session.listen();
  await expect
    .poll(() => shownTab(window.heard))
    .toEqual({ tab: 1, noTab: true });
  expect(await session.ask(contract("getState", undefined, 1))).toEqual({
    ok: false,
    text: "No tab is open in the Session's browser. Open one with your browser automation, then run ayme again.",
  });

  const first = browser.openTab("http://127.0.0.1:5173/shop");

  await expect.poll(() => shownTab(window.heard)).toEqual({ tab: 2 });
  // The Session tells the Tab first and subscribes to its Host right after.
  await expect.poll(() => first.inspectorListeners).toBe(1);
  expect(await session.ask(contract("getState", undefined, 2))).toMatchObject({
    ok: true,
    data: "getState",
  });
});

it("a window that listens while the tab list cannot be read is told so, and then the Tab, as a new Tab, once it can", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const readable = browser.failTabList(
    "ayme could not read the browser's tab list."
  );
  const window = session.listen();
  await expect
    .poll(() => shownTab(window.heard))
    .toEqual({ tab: 1, noTab: true });

  readable();

  await expect.poll(() => shownTab(window.heard)).toEqual({ tab: 2 });
  // The Session tells the Tab first and subscribes to its Host right after.
  await expect.poll(() => browser.inspectorListeners).toBe(1);
});

it("one reading of the tab list and one subscription to the Tab's Host serve every window, and stop with the last one", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const first = session.listen();
  const second = session.listen();
  await expect.poll(() => shownTab(second.heard)).toEqual({ tab: 1 });
  expect(shownTab(first.heard)).toEqual({ tab: 1 });
  expect(browser.inspectorListeners).toBe(1);
  const reads = browser.tabListReads;
  await new Promise((resolve) => setTimeout(resolve, 600));
  // One reading every 250 ms, whichever number of windows listens.
  expect(browser.tabListReads - reads).toBeLessThanOrEqual(3);
  // A reading that finds the same Tab tells the windows nothing.
  expect(second.heard).toEqual([{ tab: 1 }]);

  browser.tellInspector({ revision: 1 });
  await first.stop();
  browser.tellInspector({ revision: 2 });

  await expect
    .poll(() => second.heard.filter((event) => "contract" in event))
    .toEqual([{ contract: { revision: 1 } }, { contract: { revision: 2 } }]);
  expect(browser.inspectorListeners).toBe(1);
  await second.stop();
  expect(browser.inspectorListeners).toBe(0);
  const stopped = browser.tabListReads;
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(browser.tabListReads).toBe(stopped);
});

it("a failed or late reading of the tab list keeps the Tab the windows show, and its subscription", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const window = session.listen();
  await expect.poll(() => shownTab(window.heard)).toEqual({ tab: 1 });

  const readable = browser.failTabList(
    "ayme could not read the browser's tab list."
  );
  const failing = browser.tabListReads;
  await expect.poll(() => browser.tabListReads).toBeGreaterThan(failing + 1);
  readable();
  const release = browser.holdTabList();
  const holding = browser.tabListReads;
  await expect.poll(() => browser.tabListReads).toBe(holding + 1);
  await new Promise((resolve) => setTimeout(resolve, 300));

  expect(window.heard).toEqual([{ tab: 1 }]);
  expect(browser.inspectorListeners).toBe(1);
  expect(await session.ask(contract("look", undefined, 1))).toMatchObject({
    ok: true,
  });
  release();
});

it("a window that stops listening ends the Session's subscription to the Tab's contract, and the Session goes on", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const window = session.listen();
  await expect.poll(() => browser.inspectorListeners).toBe(1);

  await window.stop();

  expect(browser.inspectorListeners).toBe(0);
  expect(await session.ask({ tools: {} })).toMatchObject({ ok: true });
});

it("when the Session ends, each window is told why, and how to get it back in a window and in an Agent App's chat, with the Session's name in every command; nothing follows", async () => {
  const { session, browser } = await startScriptedSession({
    ...opening,
    name: "shop",
  });
  const window = session.listen();
  await expect.poll(() => browser.inspectorListeners).toBe(1);

  await session.ask({ stop: {} });

  await window.done;
  expect(window.heard).toEqual([
    { tab: 1 },
    {
      ended:
        "The Session shop was closed. Start a Session with ayme -s=shop open or ayme -s=shop attach, then run ayme -s=shop inspect to inspect it.",
      inChat:
        "The Session shop was closed. Start a Session with ayme -s=shop open or ayme -s=shop attach, then ask your agent to show the Inspector again.",
    },
  ]);
  expect(browser.inspectorListeners).toBe(0);
});

it("a window is told a detach ended the Session, and one that listened while the start failed that it never started", async () => {
  const start =
    "Start a Session with ayme -s=default open or ayme -s=default attach";
  const detached = await startScriptedSession({
    join: { cdp: "http://127.0.0.1:9222" },
    inspector: WINDOW,
  });
  const watching = detached.session.listen();
  await expect.poll(() => shownTab(watching.heard)).toEqual({ tab: 1 });
  await detached.session.ask({ detach: {} });
  await watching.done;

  const failing = await startScriptedSession({ ...opening, held: true });
  const early = failing.session.listen();
  failing.browser.failOpen("Chromium did not start.");
  await early.done;

  expect(watching.heard.at(-1)).toEqual({
    ended: `ayme detach ended the Session default. ${start}, then run ayme -s=default inspect to inspect it.`,
    inChat: `ayme detach ended the Session default. ${start}, then ask your agent to show the Inspector again.`,
  });
  expect(early.heard.at(-1)).toEqual({
    ended: `The Session default never started. ${start}, then run ayme -s=default inspect to inspect it.`,
    inChat: `The Session default never started. ${start}, then ask your agent to show the Inspector again.`,
  });
});

it("a window is told the Session ended when its browser goes away, and one that listens later is told at once", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const window = session.listen();

  browser.goAway();

  await window.done;
  expect(window.heard).toEqual([
    {
      ended: expect.stringMatching(
        /^The Session default ended: its browser went away\./
      ),
      inChat: expect.stringMatching(
        /^The Session default ended: its browser went away\. .* then ask your agent to show the Inspector again\.$/
      ),
    },
  ]);
  const late = session.listen();
  await late.done;
  expect(late.heard).toEqual(window.heard);
});

it("a window's Run still waiting when the Session ends is answered that the Session was closed", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.answerInspector(() => new Promise(() => {}));
  const window = await windowOn(session);
  const fromWindow = window.ask("runTool", {
    name: "Basket.hold",
    input: {},
    by: "inspector",
  });
  await pending(fromWindow);

  await session.ask({ stop: {} });

  expect(await fromWindow).toEqual({
    ok: false,
    text: "The Session was closed before it answered this command.",
  });
});

it("a window's Run and read on a Tab that closes are answered that the tab was closed, and the window follows the Tab the Session works on next", async () => {
  const { session, browser } = await startScriptedSession(opening);
  const other = browser.openTab("http://127.0.0.1:5173/other");
  other.answerInspector(() => new Promise(() => {}));
  const window = await windowOn(session);
  await expect.poll(() => other.inspectorListeners).toBe(1);
  const run = window.ask("runTool", {
    name: "Basket.hold",
    input: {},
    by: "inspector",
  });
  const read = window.ask("look");
  expect(await pending(run)).toBe(true);
  expect(await pending(read)).toBe(true);

  other.close();

  const closed = {
    ok: false,
    text: "The tab was closed before ayme answered this command.",
  };
  expect(await run).toEqual(closed);
  expect(await read).toEqual(closed);
  expect(other.inspectorListeners).toBe(0);
  await expect.poll(() => browser.inspectorListeners).toBe(1);
  expect(window.heard).toEqual([{ tab: 1 }, { tab: 2 }]);
  // The closed Tab's Run gave back the turn.
  expect(
    await session.ask({ call: { tool: "Basket.add", input: {} } })
  ).toMatchObject({
    ok: true,
  });
});

describe("once a joined Session begins to end, which leaves its browser open", () => {
  const joining = {
    join: { cdp: "http://127.0.0.1:9222" },
    inspector: WINDOW,
  } as const;
  const detached = {
    ok: false,
    text: "ayme detach ended the Session before it answered this command.",
  };

  it("a window's call is refused before it reads the page", async () => {
    const { session, browser } = await startScriptedSession(joining);
    const window = await windowOn(session);
    expect(await window.ask("look")).toMatchObject({ ok: true });

    await session.ask({ detach: {} });

    expect(await window.ask("look")).toEqual(detached);
    expect(await session.ask(runFromWindow(1, "Basket.add"))).toEqual(detached);
    expect(browser.inspectorCalls.map(({ method }) => method)).toEqual([
      "look",
    ]);
  });

  it("a window's Run waiting behind another never starts", async () => {
    const { session, browser } = await startScriptedSession(joining);
    let finish = () => {};
    browser.answerInspector(
      () => new Promise((resolve) => (finish = () => resolve("done")))
    );
    const window = await windowOn(session);
    const first = window.ask("runTool", { name: "Basket.add", input: {} });
    await expect.poll(() => browser.inspectorCalls).toHaveLength(1);
    const second = window.ask("runTool", { name: "Basket.clear", input: {} });
    expect(await pending(second)).toBe(true);

    await session.ask({ detach: {} });
    finish();

    expect(await first).toEqual(detached);
    expect(await second).toEqual(detached);
    await new Promise((resolve) => setImmediate(resolve));
    expect(browser.inspectorCalls).toHaveLength(1);
  });
});

it("a Session served without a window says so to ayme inspect", async () => {
  const { session } = await startScriptedSession({ open: { headed: false } });

  expect(await session.ask({ inspector: { window: {} } })).toEqual({
    ok: false,
    text: "This Session serves no Inspector window.",
  });
});

describe("the note under a failed Run's error, in a Session on a browser it joined that does not get the config's baseURL", () => {
  const refused =
    'page.apply: Protocol error (Page.navigate): Cannot navigate to invalid URL\nCall log:\n  - navigating to "/shop.html", waiting until "load"';
  const note =
    "ayme does not apply your Playwright config's baseURL to a browser it attaches to. Use a full URL, or start the Session with ayme open.";
  const attached = {
    join: { cdp: "http://127.0.0.1:9333" },
    inspector: WINDOW,
    unapplied: ["baseURL"],
    // The scripted browser's say: the stock one's is Chromium's words.
    refusedUrlIn: (error: string) => error === refused,
  } as const;
  const run = (by: string, fields: Record<string, unknown>) => ({
    id: "1",
    tool: "ListPage.openShop",
    by,
    startedAt: 1000,
    interactions: [],
    ...fields,
  });
  const failed = (by: string, error = refused) =>
    run(by, { status: "failed", error });

  it("a Run from the window, failed as the browser refused a URL, is answered with why as its note", async () => {
    const { session, browser } = await startScriptedSession(attached);
    browser.answerInspector(async () => ({
      state: { revision: 2, runs: [failed("inspector")] },
      error: refused,
    }));
    const window = await windowOn(session);

    expect(
      await window.ask("runTool", { name: "ListPage.openShop", input: {} })
    ).toEqual({
      ok: true,
      text: "",
      data: {
        state: { revision: 2, runs: [{ ...failed("inspector"), note }] },
        error: refused,
      },
    });
  });

  it("a Run of ayme call, failed as the browser refused a URL, reaches the window with why as its note, in the state it reads and the events it hears", async () => {
    const { session, browser } = await startScriptedSession(attached);
    const runs = [
      run("ayme-command", { status: "succeeded" }),
      failed("ayme-command"),
    ];
    browser.answerInspector(async () => ({ revision: 3, runs }));
    const window = await windowOn(session);
    await expect.poll(() => browser.inspectorListeners).toBe(1);
    const noted = [runs[0], { ...failed("ayme-command"), note }];

    expect(await window.ask("getState")).toMatchObject({
      data: { revision: 3, runs: noted },
    });
    browser.tellInspector({ type: "state", state: { revision: 3, runs } });
    await expect
      .poll(() => window.heard.at(-1))
      .toEqual({
        contract: { type: "state", state: { revision: 3, runs: noted } },
      });
  });

  // A Session that opened its browser has the baseURL applied: its
  // browser leaves nothing unapplied, as one whose config sets none.
  it.each([
    ["a Run that failed otherwise", attached, "Timeout 1000ms exceeded."],
    [
      "a Session whose browser gets every option, as one ayme opened",
      { ...attached, unapplied: [] },
      refused,
    ],
  ] as const)("%s has no note", async (_, options, error) => {
    const { session, browser } = await startScriptedSession(options);
    const answer = {
      state: { revision: 2, runs: [failed("inspector", error)] },
      error,
    };
    browser.answerInspector(async () => answer);
    const window = await windowOn(session);

    expect(
      await window.ask("runTool", { name: "ListPage.openShop", input: {} })
    ).toEqual({ ok: true, text: "", data: answer });
  });
});
