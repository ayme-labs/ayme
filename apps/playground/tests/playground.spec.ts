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

test("a new name that changes only the spaces inside the name passes the Run", async ({
  page,
}) => {
  const inspector = await open(page, "/ayme/");

  await (
    await inspector.tool("ListItem.rename")
  ).run({ text: "Prepare  launch notes" }, { item: "Prepare launch notes" });
  const renamed = inspector.runs.latest("ListItem.rename");
  await expect.poll(() => renamed.status()).toBe("Succeeded");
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

test("selecting an item in the Inspector highlights it on the page", async ({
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
  // The outline Playwright draws over the first item: "dashed" while it is
  // hovered, "solid" while it is selected.
  const outline = () =>
    activeItems(page)
      .first()
      .evaluate((item) => {
        const at = item.getBoundingClientRect();
        const near = (a: number, b: number) => Math.abs(a - b) < 1;
        const box = [...document.querySelectorAll("x-pw-glass")]
          .flatMap((glass) => [
            ...(glass.shadowRoot?.querySelectorAll("x-pw-highlight") ?? []),
          ])
          .map((box) => box as HTMLElement)
          .find((box) => {
            const { x, y, width, height } = box.getBoundingClientRect();
            return (
              box.style.display === "block" &&
              near(x, at.x) &&
              near(y, at.y) &&
              near(width, at.width) &&
              near(height, at.height)
            );
          });
        return box?.style.outlineStyle ?? "none";
      });
  const inspector = await open(page, "/ayme/");
  expect(await outline()).toBe("none");

  await inspector.navigator.page.object("ListPage.items[0]").click();

  await expect.poll(outline).toBe("solid");
});

/**
 * Archives the first item by hand, through the archive dialog, opening it by
 * click or, where the panel covers the Archive button, by keyboard.
 */
async function archiveByHand(page: Page, open: "click" | "keyboard") {
  const archive = page.getByRole("button", { name: "Archive item-1" });
  await (open === "click" ? archive.click() : archive.press("Enter"));
  await page.getByRole("button", { name: "Confirm archive" }).click();

  await expect(activeItems(page)).toHaveCount(1);
  await expect(
    page.getByRole("list", { name: "Archived items" }).getByRole("listitem")
  ).toHaveCount(1);
}

// The playground docks the panel right on a first visit where the demo keeps
// a phone's width beside it, from 1100px.
for (const width of [1100, 1440]) {
  test(`on a first visit at ${width}px, the panel is docked right, beside the demo a visitor uses by hand`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const inspector = await open(page, "/ayme/");
    const main = page.getByRole("main", { name: "Playground" });

    expect(await inspector.header.layoutMenu.current()).toBe("Dock right");
    const panel = (await inspector.panel.boundingBox())!;
    const demo = (await main.boundingBox())!;
    expect(panel.x + panel.width).toBe(width);
    // The demo fills the room the dock leaves, less the page's 24px gutters.
    expect(demo.x).toBe(24);
    expect(demo.width).toBe(panel.x - 48);
    await page.getByRole("button", { name: "Page Object code" }).click();
    await page.getByRole("button", { name: "App", exact: true }).click();
    await archiveByHand(page, "click");
  });
}

test("on a first visit narrower than 1100px, the panel floats", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1099, height: 800 });
  const inspector = await open(page, "/ayme/");

  expect(await inspector.header.layoutMenu.current()).toBe("Floating");
});

test("until the visitor chooses a placement, each visit takes the one for its width", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  const inspector = await open(page, "/ayme/");
  expect(await inspector.header.layoutMenu.current()).toBe("Dock right");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await inspector.open();
  expect(await inspector.header.layoutMenu.current()).toBe("Floating");

  await page.setViewportSize({ width: 1440, height: 800 });
  await page.reload();
  await inspector.open();
  expect(await inspector.header.layoutMenu.current()).toBe("Dock right");
});

const longName =
  "Send the updated onboarding checklist to the design and support teams";

for (const width of [1100, 390]) {
  test(`at ${width}px, a long item name wraps inside its row`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await open(page, "/ayme/");
    await page.getByLabel("New item").fill(longName);
    await page.getByLabel("New item").press("Enter");

    const row = activeItems(page).last();
    const box = async (target: typeof row) => (await target.boundingBox())!;
    const name = await box(row.getByRole("button", { name: longName }));
    const archive = await box(row.getByRole("button", { name: /^Archive/ }));
    const item = await box(row);
    expect(name.x + name.width).toBeLessThanOrEqual(item.x + item.width);
    // Beside the Archive button, or on a line of its own.
    expect(
      name.x + name.width <= archive.x ||
        name.y + name.height <= archive.y ||
        name.y >= archive.y + archive.height
    ).toBe(true);
  });
}

test("a visitor renames an item by typing right after clicking its name", async ({
  page,
}) => {
  await open(page, "/ayme/");

  await page.getByRole("button", { name: "Prepare launch notes" }).click();
  await page.keyboard.type(" today");
  await page.keyboard.press("Enter");

  await expect(activeItems(page).first()).toContainText(
    "Prepare launch notes today"
  );
});

// The archive dialog opens over the panel, wherever the panel is.
for (const { width, layout, open: opening = "click" } of [
  // Floating, the panel starts at the top right, over the Archive buttons.
  { width: 1280, layout: "Floating", open: "keyboard" },
  { width: 1024, layout: "Floating", open: "keyboard" },
  { width: 1280, layout: "Dock left" },
  { width: 1280, layout: "Dock to bottom" },
  { width: 390, layout: "Dock to bottom" },
] as const) {
  test(`at ${width}px, with the panel ${layout}, a visitor archives an item by hand`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const inspector = await open(page, "/ayme/");
    await inspector.header.layoutMenu.choose(layout);
    expect(await inspector.header.layoutMenu.current()).toBe(layout);

    await archiveByHand(page, opening);
  });
}

test("a Run of ListItem.archive from the panel archives the item through its dialog", async ({
  page,
}) => {
  const inspector = await open(page, "/ayme/");

  await (
    await inspector.tool("ListItem.archive")
  ).run({}, { item: "Prepare launch notes" });

  await expect
    .poll(() => inspector.runs.latest("ListItem.archive").status())
    .toBe("Succeeded");
  await expect(activeItems(page)).toHaveCount(1);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("the Page Object code stays in view when the phone turns", async ({
    page,
  }) => {
    // Collapsed: the floating panel covers the view switch on a phone.
    await (await open(page, "/ayme/")).collapse();
    await page.getByRole("button", { name: "Page Object code" }).click();
    const code = page.getByRole("region", { name: "Page Object code" });
    // How far the code starts from the left of the strip it scrolls in.
    const offset = () =>
      code.evaluate((section) =>
        Math.round(
          section.getBoundingClientRect().left -
            section.parentElement!.parentElement!.getBoundingClientRect().left
        )
      );
    await expect.poll(offset).toBe(0);

    await page.setViewportSize({ width: 844, height: 390 });

    await expect.poll(offset).toBe(0);
  });

  test("a Run from the floating panel over the app reaches the app", async ({
    page,
  }) => {
    const inspector = await open(page, "/ayme/");
    // On a first visit the panel floats over the whole app: a click at the
    // centre of the Add item button, where the Run clicks, lands on the panel.
    expect(await inspector.header.layoutMenu.current()).toBe("Floating");
    const button = (await page
      .getByRole("button", { name: "Add item" })
      .boundingBox())!;
    const centre = {
      x: button.x + button.width / 2,
      y: button.y + button.height / 2,
    };
    const panel = (await inspector.panel.boundingBox())!;
    expect(centre.x).toBeGreaterThan(panel.x);
    expect(centre.x).toBeLessThan(panel.x + panel.width);
    expect(centre.y).toBeGreaterThan(panel.y);
    expect(centre.y).toBeLessThan(panel.y + panel.height);
    expect(
      await page.evaluate(
        ({ x, y }) => document.elementFromPoint(x, y)?.localName,
        centre
      )
    ).toBe("ayme-inspector");

    // A Run the app refuses reached the app, and gives the panel its clicks
    // back: the next Run starts from it.
    await (await inspector.tool("ListPage.addItem")).run({ text: "   " });
    const refused = inspector.runs.latest("ListPage.addItem");
    await expect.poll(() => refused.status()).toBe("Failed");
    await expect(refused.error).toContainText("Enter an item name first.");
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
