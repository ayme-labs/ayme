import {
  Inspector,
  registerInspectorSelectors,
} from "@ayme-dev/inspector/testing";
import { expect, selectors, test, type Page } from "@playwright/test";

// A visitor's playground: the demo, and the Inspector beside it in a frame,
// driven through the Inspector's own page objects. The Inspector renders
// into a closed shadow root; its page objects reach it through these
// selectors.
test.beforeAll(() => registerInspectorSelectors(selectors));

const INSPECTOR = { icon: "Run by you from the Inspector" };

/** The playground at `path`, and the Inspector in its frame. */
async function open(page: Page, path: string) {
  await page.goto(path);
  const frame = page.frameLocator('iframe[title="ayme Inspector"]');
  const inspector = new Inspector(
    page,
    frame.locator("ayme-inspector=[data-ayme-inspector-root]")
  );
  await inspector.open();
  return inspector;
}

const activeItems = (page: Page) =>
  page.getByRole("list", { name: "Active items" }).getByRole("listitem");

// ayme.dev serves its copy at /playground/ and without the trailing slash;
// GitHub Pages serves its copy at /ayme/.
for (const path of ["/ayme/", "/playground/", "/playground"]) {
  test(`at ${path}, the Inspector lists the app's Page Objects and runs ListPage.addItem on the app, as a Run in the Runs log`, async ({
    page,
  }) => {
    const inspector = await open(page, path);

    await expect
      .poll(() => inspector.navigator.page.objectPaths())
      .toEqual(
        expect.arrayContaining([
          "ListPage",
          "ListPage.archiveDialog",
          "ListPage.items",
          "ListPage.items[0]",
          "ListPage.items[1]",
        ])
      );

    await (
      await inspector.tool("ListPage.addItem")
    ).run({ text: "Added from the Inspector" });

    await expect(activeItems(page)).toHaveCount(3);
    await expect(activeItems(page).nth(2)).toContainText(
      "Added from the Inspector"
    );
    const run = inspector.runs.latest("ListPage.addItem");
    await expect.poll(() => run.status()).toBe("Succeeded");
    expect(await run.caller()).toEqual(INSPECTOR);
    expect(await run.interactionList()).toEqual([
      { operation: "fill", target: "ListPage.newItemInput", value: '""' },
      {
        operation: "pressSequentially",
        target: "ListPage.newItemInput",
        value: '"Added from the Inspector"',
      },
      { operation: "click", target: "ListPage.addItemButton" },
    ]);
    // What the ayme.dev copy's tag manager reads.
    await expect
      .poll(() => page.evaluate(() => window.dataLayer))
      .toContainEqual({
        event: "playground_tool_run",
        tool: "ListPage.addItem",
        caller: "inspector",
        status: "succeeded",
      });
  });
}

test("a Run that fails shows its error in the Runs log", async ({ page }) => {
  const inspector = await open(page, "/ayme/");

  // Run with its text left empty, as a visitor may.
  await (await inspector.tool("ListPage.addItem")).run({});

  const run = inspector.runs.latest("ListPage.addItem");
  await expect.poll(() => run.status()).toBe("Failed");
  expect(await run.caller()).toEqual(INSPECTOR);
  await expect(run.error).toContainText("Input property text is required.");
  await expect(activeItems(page)).toHaveCount(2);
});

test("a Run from the Inspector while the Page Object code shows acts on the app and brings it back into view", async ({
  page,
}) => {
  const inspector = await open(page, "/ayme/");
  const appView = page.getByRole("button", { name: "App", exact: true });
  await page.getByRole("button", { name: "Page Object code" }).click();
  await expect(page.getByRole("tabpanel")).toContainText(
    "export class ListPage"
  );
  await expect(appView).toHaveAttribute("aria-pressed", "false");

  await (
    await inspector.tool("ListPage.addItem")
  ).run({ text: "Added from the code view" });

  await expect(appView).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByText("Added from the code view", { exact: true })
  ).toBeInViewport();
});
