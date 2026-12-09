import { describe, test as plainTest } from "@e2e-dev/web";
import { expect } from "e2e";

import {
  callAsAgent,
  openFixture,
  outline,
  reloadFixture,
  testIn,
  confirmGoalRecordings,
} from "../e2e/fixtures";

import { AppView } from "../e2e/appView";
import { panelLook, panelTexts, type Look } from "../e2e/panel";
import type { Tab } from "../e2e/tab";

// The goal suite's tests of the Inspector as a whole: each action on the
// panel is an agent goal, and each check reads the panel with locators.
//
// E2E: the built Inspector on fixture pages with a real Page Object and the
// ayme runtime. Each test has one reason to fail;
// fixture and runtime problems fail first, in openFixture.

const test = testIn();

/** The expanded panel. */
const panel = (page: Tab) =>
  page.on((screen) => screen.getByRole("complementary", "ayme"));
/** The layout menu's trigger, named after the layout, e.g. "Layout: Floating". */
const layoutTrigger = (page: Tab) =>
  page.on((screen) =>
    screen
      .getByRole("complementary", "ayme")
      .getByRole("button", { name: /^Layout: / })
  );
/** The fixture page's list items. */
const items = (page: Tab) =>
  page.on((screen) => screen.getByRole("list", "Items").getByRole("listitem"));
/** The fixture page's New item field: the one in main, not fill_form's. */
const newItemInput = (page: Tab) =>
  page.on((screen) =>
    screen.getByRole("main").getByRole("textbox", "New item")
  );
/** The Connections popover's WebMCP row. */
const webMcpRow = (page: Tab) =>
  page.on((screen) =>
    screen.getByRole("dialog", "Connections").getByRole("region", "WebMCP")
  );
/** The WebMCP row's state, e.g. "Published": the last text of its head, with no role of its own. */
const webMcpState = (page: Tab) =>
  page.css('section[aria-label="WebMCP"] > div > span:last-child');
/** The Inspector's themed container inside its shadow root, with no role or name. */
const container = (page: Tab) => page.css("[data-ayme-inspector-root]");
/** The Structure lens's tree, as CSS for `panelTexts`. */
const structureTree = '[role="tree"][aria-label="Page structure"]';

test("the layout and its sizes survive a reload", async ({
  browser,
  agent,
  page,
}) => {
  const box = async () => {
    const box = await (await panel(page).front()).boundingBox();
    if (!box) throw new Error("The panel is not visible.");
    return box;
  };
  const floating = await box();
  await agent.act("set the layout to {layout}", {
    params: { layout: "Dock left" },
  });
  const dockedLeft = await box();
  await agent.act("set the layout to {layout}", {
    params: { layout: "Dock to bottom" },
  });
  const dockedBottom = await box();

  await reloadFixture(page, "/");

  await expect
    .poll(async () =>
      ((await layoutTrigger(page).getAttribute("aria-label")) ?? "").replace(
        /^Layout: /,
        ""
      )
    )
    .toBe("Dock to bottom");
  expect(await box()).toEqual(dockedBottom);
  await agent.act("set the layout to {layout}", {
    params: { layout: "Dock left" },
  });
  await expect.poll(box).toEqual(dockedLeft);
  await agent.act("set the layout to {layout}", {
    params: { layout: "Floating" },
  });
  await expect.poll(box).toEqual(floating);

  await confirmGoalRecordings(browser);
});

test("a docked panel sits beside the page, and floating it gives the space back", async ({
  browser,
  agent,
  page,
}) => {
  const heading = page.on((screen) => screen.getByRole("heading", "Groceries"));
  const pageLeft = async () => (await (await heading.front()).boundingBox())!.x;
  const before = await pageLeft();

  await agent.act("set the layout to {layout}", {
    params: { layout: "Dock left" },
  });
  const docked = await (await panel(page).front()).boundingBox();
  if (!docked) throw new Error("The panel is not visible.");
  await expect.poll(pageLeft).toBeGreaterThanOrEqual(docked.x + docked.width);

  await agent.act("set the layout to {layout}", {
    params: { layout: "Floating" },
  });
  await expect.poll(pageLeft).toBe(before);

  await confirmGoalRecordings(browser);
});

test("the app's DOM gains no attribute while an element is highlighted", async ({
  agent,
  browser,
  page,
}) => {
  /** Every attribute of every element of the app, outside the panel's host and Playwright's overlay. */
  const attributes = () =>
    browser.evaluate(() =>
      [...document.querySelectorAll("*")]
        .filter(
          (element) =>
            !["ayme-inspector", "x-pw-glass"].includes(element.localName)
        )
        .map((element) =>
          [
            element.localName,
            ...[...element.attributes].map(
              ({ name, value }) => `${name}=${value}`
            ),
          ].join(" ")
        )
    );
  const before = await attributes();

  await agent.act("search the navigator for {query}", {
    params: { query: "Add item" },
  });
  await agent.act("select the search result {result}", {
    params: { result: 'button "Add item"' },
  });
  await agent.act("search the navigator for {query}", {
    params: { query: "New item" },
  });
  await browser.mouse.move(0, 0);
  await agent.act("hover the search result {result}", {
    params: { result: 'textbox "New item"' },
  });

  // Both highlights are showing.
  await expect
    .poll(
      outline(
        page.on((screen) => screen.getByRole("button", "Add item")),
        browser
      )
    )
    .toBe("solid");
  await expect.poll(outline(newItemInput(page), browser)).toBe("dashed");
  expect(await attributes()).toEqual(before);

  await confirmGoalRecordings(browser);
});

test("a host member named like one of the panel's controls stays one match, and its tool runs", async ({
  browser,
  agent,
  appView,
  page,
}) => {
  await agent.act("open the {tool} tool in the Tools lens", {
    params: { tool: "ListPage.addItem" },
  });
  await agent.act("run it with the text {text}", { params: { text: "Milk" } });
  await expect(await items(page).front()).toHaveCount(1);
  // The panel now shows its own "Clear" button, in Runs.
  await expect(
    await panel(page)
      .within((panel) =>
        panel.getByRole("region", "Runs").getByRole("button", "Clear")
      )
      .front()
  ).toBeVisible();

  // The page's own Clear, the one in main.
  await expect(
    await page
      .on((screen) => screen.getByRole("main").getByRole("button", "Clear"))
      .front()
  ).toHaveCount(1);
  await appView.run("ListPage.clear");
  await expect(await items(page).front()).toHaveCount(0);

  await confirmGoalRecordings(browser);
});

test("the Structure view follows typing and text changes on the page", async ({
  agent,
  browser,
  page,
}) => {
  // The tree's text, as the DOM has it.
  const structure = async () =>
    (await panelTexts(page, structureTree))[0] ?? "";
  await agent.act("show the {lens} lens", { params: { lens: "Structure" } });

  await newItemInput(page).fill("Oat milk");
  await expect.poll(structure).toContain("Oat milk");

  await page.front();
  await browser.evaluate(() => {
    const heading = [...document.querySelectorAll("h1, h2, h3")].find(
      (candidate) => candidate.textContent?.trim() === "Groceries"
    )!;
    heading.textContent = "Groceries for Friday";
    return null;
  });
  await expect.poll(structure).toContain('heading"Groceries for Friday"');

  await confirmGoalRecordings(browser);
});

describe("connected to an agent", () => {
  const connected = testIn("/", { connected: true });

  connected(
    "the Inspector's looks at the page leave the agent's view of it alone",
    async ({ agent, webMcp, browser, page }) => {
      // The agent receives the page.
      expect(await callAsAgent(webMcp!, "snapshot")).not.toHaveProperty(
        "isError"
      );

      // A toast appears, and then the panel looks at the page.
      await page.front();
      await browser.evaluate(() => {
        const toast = document.createElement("p");
        toast.setAttribute("role", "status");
        toast.textContent = "Saved";
        document.body.append(toast);
        return null;
      });
      await agent.act("show the {lens} lens", {
        params: { lens: "Structure" },
      });
      await expect
        .poll(async () => (await panelTexts(page, structureTree))[0] ?? "")
        .toContain("Saved");

      // The agent's next action changes nothing, and reports the toast as what
      // changed since it last received the page. Had the panel's look become
      // the agent's view, the toast would be missing from it.
      const result = await callAsAgent(webMcp!, "press_key", { key: "Shift" });
      expect(result).not.toHaveProperty("isError");
      expect(result).toHaveProperty(
        "changes_before",
        expect.stringContaining("Saved")
      );
      expect(result).not.toHaveProperty("changes");

      await confirmGoalRecordings(browser);
    }
  );
});

test("the header's menus and switches work by mouse inside the closed shadow root", async ({
  browser,
  agent,
  page,
}) => {
  // A press inside the panel must not count as a press outside the menu.
  await agent.act("open the Layout menu with the mouse");
  await agent.act("choose {layout} in the Layout menu with the mouse", {
    params: { layout: "Dock left" },
  });
  await expect
    .poll(async () =>
      ((await layoutTrigger(page).getAttribute("aria-label")) ?? "").replace(
        /^Layout: /,
        ""
      )
    )
    .toBe("Dock left");
  // The layout menu, named after its trigger, e.g. "Layout: Floating".
  await expect(
    await page
      .on((screen) => screen.getByRole("menu", { name: /layout/i }))
      .front()
  ).toHaveCount(0);

  await agent.act("press the theme switch once with the mouse");
  // The theme the switch names, as in "Theme: Light. …".
  const themeSwitch = panel(page).within((panel) =>
    panel.getByRole("button", { name: /^Theme: / })
  );
  await expect
    .poll(async () => {
      const name = (await themeSwitch.getAttribute("aria-label")) ?? "";
      const current = /^Theme: (\w+)\./.exec(name)?.[1];
      if (current !== "System" && current !== "Light" && current !== "Dark")
        throw new Error(`The theme switch reads "${name}".`);
      return current;
    })
    .toBe("Light");

  await agent.act("collapse the panel with the mouse");
  await expect(
    await page.on((screen) => screen.getByRole("button", "Open ayme")).front()
  ).toBeVisible();
  await agent.act("open the panel from the ayme logo with the mouse");
  await expect(await panel(page).front()).toBeVisible();

  await confirmGoalRecordings(browser);
});

plainTest(
  "with the tools published, the header says WebMCP is published",
  async ({ agent, app, browser, screen }) => {
    const { page } = await openFixture({ app, browser, screen }, "/", {
      connected: true,
    });
    await expect(
      await panel(page)
        .within((panel) =>
          panel.getByRole("button", { name: /^Connections: / })
        )
        .front()
    ).toHaveAttribute("aria-label", "Connections: WebMCP published");
    await agent.act("open the Connections popover");
    await expect(await webMcpState(page).front()).toHaveText("Published");

    await confirmGoalRecordings(browser);
  }
);

plainTest(
  "with WebMCP publishing off, the Connections popover says so and offers the option that turns it on",
  async ({ agent, app, browser, screen }) => {
    const { page } = await openFixture(
      { app, browser, screen },
      "/unpublished.html"
    );

    await agent.act("open the Connections popover");

    await expect(await webMcpState(page).front()).toHaveText("Off");
    await expect(await webMcpRow(page).front()).toContainText(
      "webMCP: { enabled: true }"
    );
    await expect(await container(page).front()).not.toContainText("can't call");

    await confirmGoalRecordings(browser);
  }
);

describe("on a React host with aggressive global CSS", () => {
  const onReact = testIn("/react.html");

  onReact(
    "there is exactly one Inspector under React StrictMode",
    async ({ page }) => {
      await expect(await container(page).front()).toHaveCount(1);
      await expect(await panel(page).front()).toBeVisible();
    }
  );

  onReact(
    "the panel works beside the host's own React",
    async ({ browser, agent, page }) => {
      await agent.act("open the {tool} tool in the Tools lens", {
        params: { tool: "ListPage.addItem" },
      });
      await agent.act("run it with the text {text}", {
        params: { text: "Eggs" },
      });

      await expect(
        await items(page)
          .within((items) => items.filter({ hasText: "Eggs" }))
          .front()
      ).toHaveCount(1);

      await confirmGoalRecordings(browser);
    }
  );
});

const lookProperties = [
  "color",
  "background-color",
  "font-family",
  "font-size",
  "font-weight",
  "letter-spacing",
  "line-height",
  "text-transform",
  "border-style",
  "padding",
  "margin",
];

plainTest(
  "host CSS does not reach the panel",
  async ({ app, browser, screen }) => {
    // How the panel looks: the styles host CSS would change if it leaked
    // in, of its frame, its title and a button.
    const parts = {
      panel: '[aria-label="ayme"]',
      title: "header h2",
      button: 'button[aria-label="Collapse inspector"]',
    };

    const plain = await openFixture({ app, browser, screen }, "/");
    const unstyled: Record<string, Look> = {};
    for (const [part, selector] of Object.entries(parts)) {
      // Waits for each part, as Playwright's `evaluate` on a locator does; a
      // part the hook can't reach reads null, which must not compare equal.
      const read = () => panelLook(plain.page, selector, lookProperties);
      await expect
        .poll(read, {
          message: `Nothing in the Inspector matches ${selector}.`,
        })
        .not.toBeNull();
      unstyled[part] = (await read())!;
    }
    const unstyledBox = await (await panel(plain.page).front()).boundingBox();
    if (!unstyledBox) throw new Error("The panel is not visible.");

    const styled = await openFixture({ app, browser, screen }, "/react.html");

    const styledLooks: Record<string, Look> = {};
    for (const [part, selector] of Object.entries(parts)) {
      const read = () => panelLook(styled.page, selector, lookProperties);
      await expect
        .poll(read, {
          message: `Nothing in the Inspector matches ${selector}.`,
        })
        .not.toBeNull();
      styledLooks[part] = (await read())!;
    }
    expect(styledLooks).toEqual(unstyled);
    expect(await (await panel(styled.page).front()).boundingBox()).toEqual(
      unstyledBox
    );
    // The element the pointer meets at the centre of the panel.
    const centre = await (await panel(styled.page).front()).boundingBox();
    if (!centre) throw new Error("The panel is not visible.");
    expect(
      await browser.evaluate(
        ([x, y]: number[]) =>
          document.elementFromPoint(x!, y!)?.localName ?? null,
        [centre.x + centre.width / 2, centre.y + centre.height / 2]
      )
    ).toBe("ayme-inspector");
  }
);

plainTest(
  "the panel's CSS does not reach the host",
  async ({ app, browser, screen }) => {
    await openFixture({ app, browser, screen }, "/");

    // The browser's defaults, which the Inspector's CSS reset would change.
    // Polled, as Playwright's `toHaveCSS` retries.
    const styles = () =>
      browser.evaluate(() => {
        const heading = [...document.querySelectorAll("h1, h2, h3")].find(
          (candidate) => candidate.textContent?.trim() === "Groceries"
        )!;
        const button = [...document.querySelectorAll("main button")].find(
          (candidate) => candidate.textContent?.trim() === "Add item"
        )!;
        return {
          fontSize: getComputedStyle(heading).fontSize,
          fontWeight: getComputedStyle(heading).fontWeight,
          buttonBackground: getComputedStyle(button).backgroundColor,
        };
      });
    await expect.poll(async () => (await styles()).fontSize).toBe("32px");
    await expect.poll(async () => (await styles()).fontWeight).toBe("700");
    await expect
      .poll(async () => (await styles()).buttonBackground)
      .not.toBe("rgba(0, 0, 0, 0)");
  }
);

plainTest(
  "the legend counts what the page's runtime reports",
  async ({ app, browser, screen }) => {
    // The list page has a collection model with no item and no single child
    // missing; the models page has a single child missing. So a count of the
    // models not on the page and a count of the Page Object nodes not on it,
    // which the Model lens implements, differ on the first.
    for (const path of ["/", "/models.html"] as const) {
      const { page } = await openFixture({ app, browser, screen }, path);
      const { live, notOnPage, refs } = await new AppView(page).legendCounts();

      // The legend's items as the DOM has them, such as "3 live".
      await expect
        .poll(() =>
          panelTexts(
            page,
            'nav[aria-label="Navigator"] [aria-label="Legend"] > span'
          )
        )
        .toEqual([`${live} live`, `${notOnPage} not on page`, `${refs} refs`]);
    }
  }
);
