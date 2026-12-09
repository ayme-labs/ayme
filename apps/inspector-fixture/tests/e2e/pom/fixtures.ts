import { openFixture as openPage, testIn as testPageIn } from "../fixtures";
import { Inspector } from "./Inspector";
import { ListPage } from "./ListPage";

// The Page Object suite's fixtures: the shared ones (../fixtures.ts), with
// this suite's Page Objects of the panel and the page on top. The goal
// suite reads both with locators in its tests, so the shared fixtures know
// no Page Object.

export * from "../fixtures";

/** Opens the page as the shared `openFixture` does, with its Page Objects. */
export async function openFixture(...args: Parameters<typeof openPage>) {
  const opened = await openPage(...args);
  return {
    ...opened,
    inspector: new Inspector(opened.page),
    listPage: new ListPage(opened.page),
  };
}

/** The shared `testIn`, with the Page Objects as fixtures. */
export function testIn(...args: Parameters<typeof testPageIn>) {
  return testPageIn(...args).extend<{
    inspector: Inspector;
    listPage: ListPage;
  }>({
    inspector: async ({ page }, use) => use(new Inspector(page)),
    listPage: async ({ page }, use) => use(new ListPage(page)),
  });
}
