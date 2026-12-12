import { describe } from "@e2e-dev/web";
import { expect } from "e2e";

import { testIn } from "./e2e/fixtures";

// E2E: when the Inspector mounts relative to the runtime session.

describe("mounted after the runtime started", () => {
  const test = testIn("/late.html");

  test("records a run on a Page Object built before it", async ({
    inspector,
  }) => {
    await (await inspector.tool("ListPage.addItem")).run({ text: "Milk" });

    const run = inspector.runs.latest("ListPage.addItem");
    await expect.poll(() => run.status()).toBe("Succeeded");
    await expect
      .poll(() => run.interactionList())
      .toEqual([
        { operation: "fill", target: "ListPage.newItemInput", value: '"Milk"' },
        { operation: "click", target: "ListPage.addItemButton" },
      ]);
  });
});

describe("mounted by the session's inspector option", () => {
  const test = testIn("/session.html");

  test("unmounts when the session stops and mounts afresh on the next start", async ({
    browser,
    page,
    inspector,
  }) => {
    const hosts = page.locator("ayme-inspector");
    await expect(await inspector.header.title.front()).toBeVisible();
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
    await expect(await inspector.header.title.front()).toBeVisible();
  });
});
