import { expect, outline, test } from "./fixtures";

// E2E: the built Inspector in the window of a Session of the built `ayme`
// command, whose Tab shows the fixture page with its real Page Object. Each
// test has one reason to fail; Session and window problems fail first, in
// the fixtures.

test("the page objects reach into the window's closed shadow root", async ({
  inspector,
}) => {
  await expect(inspector.header.title).toBeVisible();
});

test("running a Page Object tool from the panel acts on the Session's page", async ({
  inspector,
  listPage,
}) => {
  await (await inspector.tool("ListPage.addItem")).run({ text: "Milk" });

  await expect(listPage.items.filter({ hasText: "Milk" })).toHaveCount(1);
});

test("the panel follows the system theme", async ({ page, inspector }) => {
  const colorScheme = () =>
    inspector.panel.evaluate((panel) => getComputedStyle(panel).colorScheme);

  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(colorScheme).toBe("light");

  await page.emulateMedia({ colorScheme: "dark" });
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
  app,
  inspector,
  listPage,
}) => {
  /** Every attribute of every element of the app, outside Playwright's overlay. */
  const attributes = () =>
    app.evaluate(() =>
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
  const { navigator } = inspector;
  await listPage.addItem("Milk");
  await expect
    .poll(() => navigator.page.objectPaths())
    .toContain("ListPage.entries[0]");
  const before = await attributes();

  await navigator.page.object("ListPage").click();
  await inspector.detail.model.member("addItemButton").click();
  await navigator.page.object("ListPage.entries[0]").hover();

  // Both highlights are showing.
  await expect.poll(outline(listPage.addItemButton)).toBe("solid");
  await expect.poll(outline(listPage.items.first())).toBe("dashed");
  expect(await attributes()).toEqual(before);
});
