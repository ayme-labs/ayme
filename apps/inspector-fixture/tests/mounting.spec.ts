import { expect, test } from "./fixtures";

// E2E: when the Inspector mounts relative to the runtime session.

test.describe("mounted after the runtime started", () => {
  test.use({ fixturePath: "/late.html" });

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

test.describe("mounted by the session's inspector option", () => {
  test.use({ fixturePath: "/session.html" });

  test("unmounts when the session stops and mounts afresh on the next start", async ({
    page,
    inspector,
  }) => {
    const hosts = page.locator("ayme-inspector");
    await expect(inspector.header.title).toBeVisible();
    await expect(hosts).toHaveCount(1);

    await page.evaluate(() =>
      (window as unknown as { stopAyme(): void }).stopAyme()
    );
    await expect(hosts).toHaveCount(0);

    await page.evaluate(() =>
      (window as unknown as { startAyme(): void }).startAyme()
    );
    await expect(hosts).toHaveCount(1);
    await expect(inspector.header.title).toBeVisible();
  });
});
