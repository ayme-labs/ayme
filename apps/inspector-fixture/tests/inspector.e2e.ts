import { expect } from "e2e";

import { outline, testIn } from "./e2e/fixtures";
import { panelLook } from "./e2e/pom/Inspector";

// E2E: the built Inspector in the window of a Session of the built `ayme`
// command, whose Tab shows the fixture page with its real Page Object. Each
// test has one reason to fail; Session and window problems fail first, in
// the fixtures.

const test = testIn();

test("the page objects reach into the window's closed shadow root", async ({
  inspector,
}) => {
  await expect(await inspector.header.title.front()).toBeVisible();
});

test("running a Page Object tool from the panel acts on the Session's page", async ({
  inspector,
  listPage,
}) => {
  await (await inspector.tool("ListPage.addItem")).run({ text: "Milk" });

  await expect(
    await listPage.items
      .within((items) => items.filter({ hasText: "Milk" }))
      .front()
  ).toHaveCount(1);
});

test("the panel follows the system theme", async ({ browser, inspector }) => {
  const colorScheme = async () =>
    (await panelLook(inspector.tab, '[aria-label="ayme"]', ["color-scheme"]))?.[
      "color-scheme"
    ];

  await inspector.tab.front();
  await browser.emulateMedia({ colorScheme: "light" });
  await expect.poll(colorScheme).toBe("light");

  await browser.emulateMedia({ colorScheme: "dark" });
  await expect.poll(colorScheme).toBe("dark");
});

test("the header's theme switch works by mouse inside the closed shadow root", async ({
  inspector,
}) => {
  const { themeSwitch } = inspector.header;

  for (const theme of ["Light", "Dark", "System"] as const) {
    await themeSwitch.button.click();
    await expect.poll(() => themeSwitch.current()).toBe(theme);
  }
});

test("the app's DOM gains no attribute while an element is highlighted", async ({
  browser,
  page,
  inspector,
  listPage,
}) => {
  /** Every attribute of every element of the app, outside Playwright's overlay. */
  const attributes = async () => {
    await page.front();
    return browser.evaluate(() =>
      [...document.querySelectorAll("*")]
        .filter((element) => element.localName !== "x-pw-glass")
        .map((element) =>
          [
            element.localName,
            ...[...element.attributes].map(
              ({ name, value }) => `${name}=${value}`
            ),
          ].join(" ")
        )
    );
  };
  const { navigator } = inspector;
  await listPage.addItem("Milk");
  await expect
    .poll(() => navigator.page.object("ListPage.entries[0]").count())
    .toBe(1);
  const before = await attributes();

  await navigator.page.object("ListPage").click();
  await inspector.detail.model.member("addItemButton").click();
  await navigator.page.object("ListPage.entries[0]").hover();

  // Both highlights are showing.
  await expect.poll(outline(listPage.addItemButton, browser)).toBe("solid");
  await expect.poll(outline(listPage.items, browser)).toBe("dashed");
  expect(await attributes()).toEqual(before);
});
