import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Inspector } from "@ayme-dev/inspector/testing";
import { chromium, type Page } from "@playwright/test";

import { expect, test as base } from "./fixtures";
import { AymeSession, DOGFOOD_PROJECT, RUN_LIMIT } from "./session";

// E2E: dogfooding. A second Session, in the dogfood project, opens the
// worker's Session's Inspector window as its Tab and runs the Inspector's
// own Page Object there, as the inspector-dogfood skill does: it lists the
// panel's Page Object Tools, drives the live panel through them, and its
// Page Object Tree holds the panel's Page Objects. The test's own Playwright
// connection to the second Session's browser plays the skill's Playwright
// CLI, which opens the panel's shadow root with the dogfood project's
// `openPanelRoot.js`.

/** The dogfood project's `openPanelRoot.js`, which Playwright CLI's
 * run-code runs: one function expression that takes the Tab's page. */
const openPanelRoot = new Function(
  `return (${readFileSync(join(DOGFOOD_PROJECT, "openPanelRoot.js"), "utf8")})`
)() as (page: Page) => Promise<void>;

const test = base.extend<
  {
    /** The dogfooding Session's Tab, on the worker's Session's Inspector
     * window, loaded afresh for the test. */
    window: Page;
  },
  { dogfooding: { session: AymeSession; tab: Page } }
>({
  dogfooding: [
    // Playwright reads a fixture's dependencies from this pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const session = await AymeSession.open(DOGFOOD_PROJECT);
      try {
        const browser = await chromium.connectOverCDP(session.browserAddress);
        await use({ session, tab: browser.contexts()[0]!.pages()[0]! });
        await browser.close();
      } finally {
        await session.close();
      }
    },
    { scope: "worker" },
  ],
  window: async ({ dogfooding: { tab }, session, app }, use) => {
    // The worker's Session's Tab is on the fixture page first.
    void app;
    await tab.goto(session.inspectorAddress);
    await openPanelRoot(tab);
    await use(tab);
  },
});

/** The panel in the dogfooding Session's Tab, found with plain CSS through
 * the root `openPanelRoot.js` opened, as the dogfood project's Page Object
 * finds it. */
const panelIn = (window: Page) =>
  new Inspector(window, window.locator("[data-ayme-inspector-root]"));

/** The names of the tools `session` lists now. */
const toolNames = async (session: AymeSession) =>
  (await session.tools()).map(({ name }) => name);

test("a Session drives another Session's Inspector window through the Inspector's Page Object Tools", async ({
  dogfooding: { session: dogfood },
  window,
}) => {
  const panel = panelIn(window);
  await expect
    .poll(() => toolNames(dogfood))
    .toEqual(
      expect.arrayContaining([
        "Inspector.open",
        "Navigator.showLens",
        "RunsView.clear",
      ])
    );

  await dogfood.call("Navigator.showLens", {
    id: await dogfood.id("Navigator"),
    args: { name: "Tools" },
  });

  await expect(panel.navigator.lens("Tools")).toHaveAttribute(
    "aria-checked",
    "true"
  );
  await expect
    .poll(async () =>
      Object.values(await panel.navigator.tools.listed()).flat()
    )
    .toContain("ListPage.addItem");

  // A search in progress does not stop a call from opening a run card, and
  // the card's own actions come alive with it.
  await dogfood.call("Navigator.search", {
    id: await dogfood.id("Navigator"),
    args: { query: "addItem" },
  });
  await dogfood.call("Inspector.tool", { name: "ListPage.addItem" });
  await expect(panel.detail.toolPage.title).toHaveText("ListPage.addItem");
  await expect.poll(() => toolNames(dogfood)).toContain("RunCard.fillJson");
});

test("a call opens a tool's form, whose actions then list, and the Run it fills shows in Runs", async ({
  dogfooding: { session: dogfood },
  window,
  listPage,
}) => {
  const panel = panelIn(window);
  const names = () => toolNames(dogfood);
  await dogfood.call("Inspector.tool", { name: "ListPage.addItem" });
  await expect.poll(names).toContain("RunCard.fill");

  await dogfood.call("RunCard.fill", {
    id: await dogfood.id("RunCard"),
    args: { args: { text: "Milk" } },
  });
  // Run is a method of the card, not an action: the skill presses it with
  // Playwright CLI.
  await panel.detail.toolPage.card.runButton.click();

  await expect(listPage.items).toHaveText(["Milk"]);
  const run = panel.runs.latest("ListPage.addItem");
  await expect
    .poll(() => run.status(), { timeout: RUN_LIMIT })
    .toBe("Succeeded");
  expect((await dogfood.ayme("page-objects")).stdout).toMatch(
    /- listitem "ListPage\.addItem":/
  );
});

test("ayme page-objects lists the panel's own Page Objects", async ({
  dogfooding: { session: dogfood },
  window,
}) => {
  await expect(panelIn(window).panel).toBeVisible();

  const { stdout } = await dogfood.ayme("page-objects");

  expect(stdout).toMatch(/PanelShell po\d+/);
});
