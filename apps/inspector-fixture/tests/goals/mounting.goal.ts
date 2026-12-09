import { describe } from "@e2e-dev/web";
import { expect } from "e2e";

import { testIn, confirmGoalRecordings } from "../e2e/fixtures";
import { panelAttributes, panelTexts } from "../e2e/panel";
import type { Tab } from "../e2e/tab";

// The goal suite's tests of mounting: each action on the panel is an agent
// goal, and each check reads the panel with locators.
//
// E2E: when the Inspector mounts relative to the runtime session, and what
// its demo mode adds to the calls it sees.

/**
 * Counts the click cues the page shows from now on, on <html>'s
 * `data-click-cues`. A cue is removed once its animation ends, so this
 * counts its additions.
 */
async function countClickCues(page: Tab) {
  await page.front();
  await page.browser.evaluate(() => {
    const root = document.documentElement.dataset;
    root.clickCues = "0";
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof HTMLElement && "demoClickCue" in node.dataset)
            root.clickCues = String(Number(root.clickCues) + 1);
    }).observe(document.body, { childList: true });
    return null;
  });
}

/** The page's `<html>`, which carries the click cue count. */
const html = (page: Tab) => page.locator("html");
/** The panel's title, in its header. */
const headerTitle = (page: Tab) =>
  page.on((screen) =>
    screen.getByRole("complementary", "ayme").getByRole("heading", "ayme")
  );
/** The fixture page's list items. */
const items = (page: Tab) =>
  page.on((screen) => screen.getByRole("list", "Items").getByRole("listitem"));
/** The newest top-level ListPage.addItem run in Runs, as CSS. */
const addItemRun =
  '[aria-label="Runs timeline"] > li:nth-child(1 of [aria-label="ListPage.addItem"])';

describe("mounted after the runtime started", () => {
  const test = testIn("/late.html");

  test("records a run on a Page Object built before it and shows its click cue in demo mode", async ({
    browser,
    agent,
    page,
  }) => {
    await countClickCues(page);

    await agent.act("open the {tool} tool in the Tools lens", {
      params: { tool: "ListPage.addItem" },
    });
    await agent.act("run it with the text {text}", {
      params: { text: "Milk" },
    });

    await expect
      .poll(
        async () =>
          (
            await panelAttributes(
              page,
              `${addItemRun} [role="img"]:is([aria-label="Running"], [aria-label="Succeeded"], [aria-label="Failed"])`,
              ["aria-label"]
            )
          )[0]?.["aria-label"]
      )
      .toBe("Succeeded");
    // The run's own Interactions, each its operation, its target and its
    // value, if any.
    const interaction = `${addItemRun} > * > [data-run-card] ol[aria-label="Interactions"] > li`;
    await expect
      .poll(async () => {
        const interactions = [];
        const count = (await panelTexts(page, interaction)).length;
        for (let nth = 1; nth <= count; nth += 1) {
          const [operation = "", value] = await panelTexts(
            page,
            `${interaction}:nth-child(${nth}) > span`
          );
          const [target = ""] = await panelTexts(
            page,
            `${interaction}:nth-child(${nth}) button`
          );
          interactions.push({
            operation,
            target,
            ...(value === undefined ? {} : { value }),
          });
        }
        return interactions;
      })
      .toEqual([
        { operation: "fill", target: "ListPage.newItemInput", value: '"Milk"' },
        { operation: "click", target: "ListPage.addItemButton" },
      ]);
    await expect(await html(page).front()).toHaveAttribute(
      "data-click-cues",
      "1"
    );

    await confirmGoalRecordings(browser);
  });
});

describe("mounted by the session's inspector option", () => {
  const test = testIn("/session.html");

  test("unmounts when the session stops and mounts afresh on the next start", async ({
    browser,
    page,
  }) => {
    const hosts = page.locator("ayme-inspector");
    await expect(await headerTitle(page).front()).toBeVisible();
    await expect(await hosts.front()).toHaveCount(1);

    await browser.evaluate(() => {
      (window as unknown as { stopAyme(): void }).stopAyme();
      return null;
    });
    await expect(await hosts.front()).toHaveCount(0);

    await browser.evaluate(() => {
      (window as unknown as { startAyme(): void }).startAyme();
      return null;
    });
    await expect(await hosts.front()).toHaveCount(1);
    await expect(await headerTitle(page).front()).toBeVisible();
  });
});

describe("with the inspector option on, without demo", () => {
  const test = testIn("/session.html", { connected: true });

  test("adds no click cue to an agent's call or a run, and records the run", async ({
    browser,
    agent,
    webMcp,
    page,
  }) => {
    await countClickCues(page);

    await webMcp!.call("ListPage.addItem", { text: "Eggs" });
    await expect(await items(page).front()).toHaveText(["Eggs"]);
    await agent.act("open the {tool} tool in the Tools lens", {
      params: { tool: "ListPage.addItem" },
    });
    await agent.act("run it with the text {text}", {
      params: { text: "Milk" },
    });

    await expect
      .poll(
        async () =>
          (
            await panelAttributes(
              page,
              `${addItemRun} [role="img"]:is([aria-label="Running"], [aria-label="Succeeded"], [aria-label="Failed"])`,
              ["aria-label"]
            )
          )[0]?.["aria-label"]
      )
      .toBe("Succeeded");
    await expect(await items(page).front()).toHaveText(["Eggs", "Milk"]);
    await expect(await html(page).front()).toHaveAttribute(
      "data-click-cues",
      "0"
    );

    await confirmGoalRecordings(browser);
  });
});

describe("with the inspector option in demo mode", () => {
  const test = testIn("/session.html?demo", { connected: true });

  test("shows the click cue of an agent's call", async ({ webMcp, page }) => {
    await countClickCues(page);

    await webMcp!.call("ListPage.addItem", { text: "Eggs" });

    await expect(await items(page).front()).toHaveText(["Eggs"]);
    await expect(await html(page).front()).toHaveAttribute(
      "data-click-cues",
      "1"
    );
  });
});
