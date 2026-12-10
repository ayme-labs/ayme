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

const INSPECTOR_FRAME = 'iframe[title="ayme Inspector"]';

/** The playground at `path`, and the Inspector in its frame. */
async function open(page: Page, path: string) {
  await page.goto(path);
  const inspector = new Inspector(
    page,
    page
      .frameLocator(INSPECTOR_FRAME)
      .locator("ayme-inspector=[data-ayme-inspector-root]")
  );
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

test("after the Inspector's frame reloads, a Run shows once and no highlight from before stays on the page", async ({
  page,
}) => {
  // Playwright draws highlights in an overlay whose shadow root is closed;
  // opened here, before the page's scripts run, so the test can read it.
  await page.addInitScript(() => {
    const attachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
      return attachShadow.call(
        this,
        this.localName === "x-pw-glass" ? { ...init, mode: "open" } : init
      );
    };
  });
  const highlights = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll("x-pw-glass")]
          .flatMap((glass) => [
            ...(glass.shadowRoot?.querySelectorAll("x-pw-highlight") ?? []),
          ])
          .filter((box) => (box as HTMLElement).style.display === "block")
          .length
    );
  const inspector = await open(page, "/ayme/");
  // Selected, the item stays highlighted until the window says otherwise.
  await inspector.navigator.page.object("ListPage.items[0]").click();
  await expect.poll(highlights).toBeGreaterThan(0);

  const frame = page.frame({ url: /inspector\.html/ })!;
  await frame.goto(frame.url());
  await page.mouse.move(0, 0);
  await inspector.open();

  await expect.poll(highlights).toBe(0);
  await (
    await inspector.tool("ListPage.addItem")
  ).run({ text: "After the reload" });
  await expect(activeItems(page)).toHaveCount(3);
  await expect
    .poll(() => inspector.runs.latest("ListPage.addItem").status())
    .toBe("Succeeded");
  await expect(inspector.runs.runs).toHaveCount(1);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.dataLayer?.filter(
            (event) =>
              (event as { event?: string }).event === "playground_tool_run"
          ).length
      )
    )
    .toBe(1);
});

test("when ayme cannot start in the page, the page says why and the Inspector shows it lost its connection", async ({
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
  await expect(
    page.frameLocator(INSPECTOR_FRAME).getByRole("status")
  ).toContainText("This Inspector lost the Session playground.");
});
