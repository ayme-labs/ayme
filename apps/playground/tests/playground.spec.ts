import {
  Inspector,
  registerInspectorSelectors,
} from "@ayme-dev/inspector/testing";
import { expect, selectors, test, type Page } from "@playwright/test";

// A visitor's playground: the demo, and the Inspector's panel over it,
// driven through the Inspector's own page objects. The Inspector renders
// into a closed shadow root; its page objects reach it through these
// selectors.
test.beforeAll(() => registerInspectorSelectors(selectors));

/** The playground at `path`, and the Inspector on it. */
async function open(page: Page, path: string) {
  await page.goto(path);
  const inspector = new Inspector(page);
  await inspector.open();
  return inspector;
}

const activeItems = (page: Page) =>
  page.getByRole("list", { name: "Active items" }).getByRole("listitem");

// ayme.dev serves its copy at /playground/ and without the trailing slash;
// GitHub Pages serves its copy at /ayme/.
for (const path of ["/ayme/", "/playground/", "/playground"]) {
  test(`at ${path}, the Inspector lists the app's Page Objects`, async ({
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
  });
}

test("a Run of ListPage.addItem from the Inspector adds the item, shows its Interactions and is reported", async ({
  page,
}) => {
  const inspector = await open(page, "/playground/");
  // A first visit: the panel floats over the page.
  expect(await inspector.header.layoutMenu.current()).toBe("Floating");

  await (
    await inspector.tool("ListPage.addItem")
  ).run({ text: "Added from the Inspector" });

  await expect(activeItems(page)).toHaveCount(3);
  await expect(activeItems(page).nth(2)).toContainText(
    "Added from the Inspector"
  );
  const run = inspector.runs.latest("ListPage.addItem");
  await expect.poll(() => run.status()).toBe("Succeeded");
  await expect
    .poll(() => run.caller())
    .toEqual({ icon: "Run by you from the Inspector" });
  await expect
    .poll(() => run.interactionList())
    .toEqual([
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

test("a Run that fails shows its error in the Runs log", async ({ page }) => {
  const inspector = await open(page, "/ayme/");

  // Run with its text left empty, as a visitor may.
  await (await inspector.tool("ListPage.addItem")).run({});

  const run = inspector.runs.latest("ListPage.addItem");
  await expect.poll(() => run.status()).toBe("Failed");
  await expect(run.error).toContainText("Input property text is required.");
  await expect(activeItems(page)).toHaveCount(2);
});

test("a blank name the app refuses fails the Run with the app's reason", async ({
  page,
}) => {
  const inspector = await open(page, "/ayme/");

  await (await inspector.tool("ListPage.addItem")).run({ text: "   " });
  const added = inspector.runs.latest("ListPage.addItem");
  await expect.poll(() => added.status()).toBe("Failed");
  await expect(added.error).toContainText("Enter an item name first.");

  await (
    await inspector.tool("ListItem.rename")
  ).run({ text: "   " }, { item: "Prepare launch notes" });
  const renamed = inspector.runs.latest("ListItem.rename");
  await expect.poll(() => renamed.status()).toBe("Failed");
  await expect(renamed.error).toContainText(
    'The item kept its name "Prepare launch notes".'
  );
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

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("a Run from the floating panel over the app reaches the app", async ({
    page,
  }) => {
    const inspector = await open(page, "/ayme/");
    // The panel floats over the whole app, its Add item button included.
    const addItem = page.getByRole("button", { name: "Add item" });
    const panel = (await inspector.panel.boundingBox())!;
    const button = (await addItem.boundingBox())!;
    expect(button.y).toBeGreaterThan(panel.y);
    expect(button.y + button.height).toBeLessThan(panel.y + panel.height);

    // A Run that fails gives the panel its clicks back too: the next Run
    // starts from it.
    await (await inspector.tool("ListPage.addItem")).run({ text: "   " });
    await expect
      .poll(() => inspector.runs.latest("ListPage.addItem").status())
      .toBe("Failed");
    await (
      await inspector.tool("ListPage.addItem")
    ).run({ text: "Added from a phone" });

    await expect
      .poll(() => inspector.runs.latest("ListPage.addItem").status())
      .toBe("Succeeded");
    await expect(activeItems(page)).toHaveCount(3);
    // The panel takes clicks again once the Run ended.
    await inspector.header.layoutMenu.choose("Dock to bottom");
    expect(await inspector.header.layoutMenu.current()).toBe("Dock to bottom");
  });
});

test("docked to a side, the panel sits beside the page, and stays docked after a reload", async ({
  page,
}) => {
  const inspector = await open(page, "/ayme/");
  const main = page.getByRole("main", { name: "Playground" });
  const box = async (target: typeof main) => (await target.boundingBox())!;

  await inspector.header.layoutMenu.choose("Dock left");

  // The page makes room: the demo starts where the panel ends.
  await expect.poll(async () => (await box(inspector.panel)).x).toBe(0);
  await expect
    .poll(async () => {
      const panel = await box(inspector.panel);
      return (await box(main)).x >= panel.x + panel.width;
    })
    .toBe(true);
  await page.reload();
  await inspector.open();
  expect(await inspector.header.layoutMenu.current()).toBe("Dock left");
});

test("collapsed to its logo, the panel stays collapsed after a reload and opens again", async ({
  page,
}) => {
  const inspector = await open(page, "/ayme/");

  await inspector.collapse();

  await expect(inspector.panel).toBeHidden();
  await expect(inspector.logo.root).toBeVisible();
  await page.reload();
  await expect(inspector.logo.root).toBeVisible();
  await inspector.open();
  await expect(inspector.panel).toBeVisible();
});

test("when ayme cannot start in the page, the page says why and shows no Inspector", async ({
  page,
}) => {
  // The page's bundle registers ayme's selector engine under a name
  // Playwright Lite refuses, so the Host's start fails as a failed
  // registration would.
  const registration = /\.register\(`ayme-ref`,/;
  await page.route("**/assets/*.js", async (route) => {
    const response = await route.fetch();
    const script = await response.text();
    if (!registration.test(script)) return route.fulfill({ response });
    await route.fulfill({
      response,
      body: script.replace(registration, ".register(`ayme ref`,"),
    });
  });
  await page.goto("/ayme/");

  await expect(page.getByRole("alert")).toContainText(
    "ayme could not start in this page: selectors.register: Selector engine name"
  );
  await expect(page.locator("[data-ayme-inspector-host]")).toHaveCount(0);
});
