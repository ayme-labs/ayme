import { expect, it } from "vitest";

import { startScriptedSession } from "../testing";

// Page Object Code that threw, as the Session's listings show it, through
// its interface on the scripted browser: ayme words the block, and the
// Session places it after the Tab line and the build line.

const opening = { open: { headed: false } } as const;

const BLOCK =
  "Page Object Code threw on this Tab, so ayme leaves out what it reads:\n- PresentThrows: its present predicate threw ReferenceError: URLPattern is not defined.";

/** The probe page as ayme lists it, while the Page Object Code `threw`
 * lists threw. */
const probe = (threw?: string) => ({
  tab: { url: "http://127.0.0.1:5173/probe.html", title: "Probe" },
  pageObjectTree: "ShopPage",
  ...(threw === undefined ? {} : { pageObjectCodeThrew: threw }),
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
