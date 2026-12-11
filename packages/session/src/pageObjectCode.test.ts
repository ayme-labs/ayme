import { expect, it } from "vitest";

import { startScriptedSession } from "../testing";

// Page Object Code that threw, as the Session's listings show it, through
// its interface on the scripted browser: ayme words the block, and the
// Session places it after the Tab line, as it does the build line.

const opening = { open: { headed: false } } as const;

const BLOCK =
  "Page Object Code threw on this Tab, so ayme leaves out what it reads:\n- PresentThrows: its present predicate threw ReferenceError: URLPattern is not defined.";

/** The probe page as ayme lists it, while the Page Object Code `threw`
 * lists threw: ayme's page_objects answer starts with that block. */
const probe = (threw?: string) => ({
  tab: { url: "http://127.0.0.1:5173/probe.html", title: "Probe" },
  pageObjectTree: threw === undefined ? "ShopPage" : `${threw}\nShopPage`,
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

it("ayme page-objects and ayme tools list the Page Object Code that threw right after the Tab line", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.show(probe(BLOCK));
  await session.started;

  expect((await session.ask({ pageObjects: {} })).text).toBe(
    [
      TAB_LINE,
      BLOCK,
      "ShopPage",
      "This screen has 1 Page Object Tool: ayme -s=default tools lists it with its parameters.",
    ].join("\n")
  );
  expect((await session.ask({ tools: {} })).text).toBe(
    [
      TAB_LINE,
      BLOCK,
      'ShopPage.checkout\n  parameters: {"type":"object"}',
    ].join("\n")
  );
});

it("ayme tools lists no block once no Page Object Code threw", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.show(probe());
  await session.started;

  expect((await session.ask({ tools: {} })).text).toBe(
    `${TAB_LINE}\nShopPage.checkout\n  parameters: {"type":"object"}`
  );
});

it("the build line stays first after the Tab line, and the block follows it", async () => {
  const { session, browser } = await startScriptedSession(opening);
  browser.show(probe(BLOCK));
  await session.started;
  await browser.edit();
  await browser.until(() => browser.builds === 2);
  browser.failBuild("The Page Objects did not load: x is not defined");

  const [tab, build, block] = (await session.ask({ tools: {} })).text.split(
    "\n"
  );
  expect([tab, build, block]).toEqual([
    TAB_LINE,
    "Page Object rebuild failed. Keeping the current Page Objects. The Page Objects did not load: x is not defined",
    BLOCK.split("\n")[0],
  ]);
});
