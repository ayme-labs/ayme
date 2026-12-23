import { expect, it } from "vitest";

import { startScriptedSession } from "../testing";
import {
  ActionNotStarted,
  RunError,
  type PageObjectCodeFailure,
} from "./session/domain";

// Page Object Code that threw, as the Session's listings show it, through
// its interface on the scripted browser: ayme words the block, and the
// Session places it after the Tab line and the build line.

const opening = { open: { headed: false } } as const;

const BLOCK =
  "Page Object Code threw on this Tab, so ayme leaves out what it reads:\n- PresentThrows: Error in its present predicate: ReferenceError: URLPattern is not defined.";

const FAILURES: readonly PageObjectCodeFailure[] = [
  {
    where: "PresentThrows",
    what: "present",
    error: "ReferenceError: URLPattern is not defined",
    location: "ayme/pom/AppPage.ts:12",
  },
  {
    where: "ChildThrows.panels",
    what: "method",
    error: "ReferenceError: URLPattern is not defined",
  },
];

/** The probe page as ayme lists it, while the Page Object Code `threw`
 * lists threw, as `failures`. */
const probe = (
  threw?: string,
  failures?: readonly PageObjectCodeFailure[]
) => ({
  tab: { url: "http://127.0.0.1:5173/probe.html", title: "Probe" },
  pageObjectTree: "ShopPage",
  ...(threw === undefined ? {} : { pageObjectCodeThrew: threw }),
  ...(failures === undefined ? {} : { pageObjectCodeFailures: failures }),
  tools: [
    {
      name: "ShopPage.checkout",
      parameters: { type: "object" },
      available: true,
    },
  ],
});

const TAB_LINE = "Tab t1: Probe (http://127.0.0.1:5173/probe.html)";
const TOOL_LINES = 'ShopPage.checkout\n  parameters: {"type":"object"}';
const COUNT_LINE =
  "This screen has 1 Page Object Tool: ayme -s=default tools lists it with its parameters.";

it("ayme page-objects and ayme tools list the Page Object Code that threw right after the Tab line", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.show(probe(BLOCK));
  await session.started;

  expect((await session.ask({ pageObjects: {} })).text).toBe(
    [TAB_LINE, BLOCK, "ShopPage", COUNT_LINE].join("\n")
  );
  expect((await session.ask({ tools: {} })).text).toBe(
    [TAB_LINE, BLOCK, TOOL_LINES].join("\n")
  );
});

it("the JSON answer's Page Object Tree stays the tree alone", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.show(probe(BLOCK));
  await session.started;

  expect(await session.ask({ pageObjects: {} })).toMatchObject({
    data: { pageObjectTree: "ShopPage" },
  });
});

it("lists no block once no Page Object Code threw", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.show(probe());
  await session.started;

  expect((await session.ask({ pageObjects: {} })).text).toBe(
    [TAB_LINE, "ShopPage", COUNT_LINE].join("\n")
  );
  expect((await session.ask({ tools: {} })).text).toBe(
    [TAB_LINE, TOOL_LINES].join("\n")
  );
});

it("the build line stays right after the Tab line, and the block follows it, in both commands", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.show(probe(BLOCK));
  await session.started;
  await browser.edit();
  await browser.until(() => browser.builds === 2);
  browser.failBuild("The Page Objects did not load: x is not defined");
  const BUILD_LINE =
    "Page Object rebuild failed. Keeping the current Page Objects. The Page Objects did not load: x is not defined";

  expect((await session.ask({ pageObjects: {} })).text).toBe(
    [TAB_LINE, BUILD_LINE, BLOCK, "ShopPage", COUNT_LINE].join("\n")
  );
  expect((await session.ask({ tools: {} })).text).toBe(
    [TAB_LINE, BUILD_LINE, BLOCK, TOOL_LINES].join("\n")
  );
});

it("ayme page-objects --json and ayme tools --json carry the failures as a data field, each as it was given", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.show(probe(BLOCK, FAILURES));
  await session.started;

  expect(await session.ask({ pageObjects: {} })).toMatchObject({
    data: { pageObjectCodeFailures: FAILURES },
  });
  expect(await session.ask({ tools: {} })).toMatchObject({
    data: { pageObjectCodeFailures: FAILURES },
  });
});

it("leaves the failures out of the JSON answers when none threw, as buildFailing is", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.show(probe(undefined, []));
  await session.started;

  for (const request of [{ pageObjects: {} }, { tools: {} }] as const) {
    const answer = await session.ask(request);
    expect(answer).toMatchObject({ ok: true });
    expect((answer as { data: object }).data).not.toHaveProperty(
      "pageObjectCodeFailures"
    );
  }
});

const call = { call: { tool: "ShopPage.checkout", input: {} } } as const;

it("a call --json that was refused carries the failures as a data field, beside its text", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.show(probe());
  browser.answerRuns(() =>
    Promise.reject(
      new ActionNotStarted(
        "ShopPage.checkout is unavailable: PresentThrows: Error in its present predicate: ReferenceError: URLPattern is not defined.",
        undefined,
        undefined,
        FAILURES
      )
    )
  );
  await session.started;

  expect(await session.ask(call)).toEqual({
    ok: false,
    text: "ShopPage.checkout is unavailable: PresentThrows: Error in its present predicate: ReferenceError: URLPattern is not defined.",
    data: { pageObjectCodeFailures: FAILURES },
  });
});

it("a call that failed with no failure to name answers its text alone", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.show(probe());
  browser.answerRuns(() =>
    Promise.reject(
      new RunError("Error: the basket is locked.", undefined, undefined, [])
    )
  );
  await session.started;

  expect(await session.ask(call)).toEqual({
    ok: false,
    text: "Error: the basket is locked.",
  });
});
