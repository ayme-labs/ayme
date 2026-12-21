// The guard for a Playwright upgrade: every state Playwright's own aria
// snapshot writes on a node, core's tree writes on that node too. ayme's
// ariaStates.integration.test.ts holds the pinned capture to the same contract.
import { chromium, type Browser } from "@playwright/test";
import { afterAll, beforeAll, expect, it } from "vitest";

import { ariaStatesBody, statesCoreDrops } from "../../testing";

let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch();
}, 120_000);

afterAll(async () => {
  await browser?.close();
});

it("writes every state Playwright's aria snapshot writes on a node", async () => {
  const page = await browser.newPage();
  await page.setContent(
    `<!doctype html><title>states</title>${ariaStatesBody}`
  );
  const snapshot = await page.locator("body").ariaSnapshot({ mode: "ai" });
  await page.close();

  expect(snapshot).toContain("[invalid]");
  expect(statesCoreDrops(snapshot)).toStrictEqual([]);
});
