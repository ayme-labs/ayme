import {
  chromium,
  expect,
  test as base,
  selectors,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  Inspector,
  registerInspectorSelectors,
} from "@ayme-dev/inspector/testing";

import { ListPage } from "#pom/ListPage";
import {
  FIXTURE_PAGES,
  highlightAt,
  openHighlightOverlay,
  type FixturePage,
  type Highlight,
} from "./pageSide";
import { APP_PROJECT, AymeSession } from "./session";

export { expect } from "@playwright/test";
export { AYME_COMMAND, INSPECTOR } from "./callers";

/** The highlight the page draws over `element` now. */
export function highlightOf(element: Locator) {
  return async (): Promise<Highlight> => {
    const box = await element.boundingBox();
    return box
      ? element.page().evaluate(highlightAt, box)
      : { style: "none", color: "" };
  };
}

/** How the page outlines `element`: "dashed" hovered, "solid" selected, else "none". */
export function outline(element: Locator) {
  const read = highlightOf(element);
  return async () => (await read()).style;
}

/** The worker's Session, and its Tab as the test's own Playwright
 * connection to the Session's browser reaches it. */
type Worker = { session: AymeSession; tab: Page };

/**
 * Opens the Session's Inspector window in `page` and waits until it shows
 * `pageObject` of the Tab, failing with its own message, before any test
 * assertion, when it never does. Runs earlier tests on the Session made are
 * cleared from view, so each test reads its own.
 */
export async function openWindow(
  page: Page,
  session: AymeSession,
  pageObject: string
) {
  await page.goto(session.inspectorAddress);
  const inspector = new Inspector(page);
  await inspector.open();
  try {
    // The first page a cold CI container serves takes the Session a while
    // to build and probe.
    await expect
      .poll(() => inspector.navigator.page.objectPaths(), { timeout: 30_000 })
      .toContain(pageObject);
  } catch (cause) {
    throw new Error(
      `The Inspector window never showed ${pageObject} of the Session's Tab.`,
      { cause }
    );
  }
  // Clear is disabled while there is nothing to clear: the worker's first
  // test.
  if (await inspector.runs.clearButton.isEnabled())
    await inspector.runs.clear();
  return inspector;
}

export const test = base.extend<
  {
    fixturePath: FixturePage;
    /** The Session's Tab, on the fixture page. */
    app: Page;
    session: AymeSession;
    /** The Session's Inspector window, in the test's own page. */
    inspector: Inspector;
    listPage: ListPage;
  },
  { inspectorSelectors: void; worker: Worker }
>({
  // The window's panel lives in a closed shadow root; this engine is how the
  // page objects reach it on Playwright. Registered before any page.
  inspectorSelectors: [
    // Playwright reads a fixture's dependencies from this pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await registerInspectorSelectors(selectors);
      await use();
    },
    { scope: "worker", auto: true },
  ],
  // One Session per worker: starting one takes seconds, and each test loads
  // its fixture page afresh in the Session's one Tab.
  worker: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const session = await AymeSession.open(APP_PROJECT);
      try {
        const browser = await chromium.connectOverCDP(session.browserAddress);
        const [context] = browser.contexts();
        await context!.addInitScript(openHighlightOverlay);
        await use({ session, tab: context!.pages()[0]! });
        await browser.close();
      } finally {
        await session.close();
      }
    },
    { scope: "worker" },
  ],
  fixturePath: ["/", { option: true }],
  session: async ({ worker }, use) => {
    await use(worker.session);
  },
  app: async ({ worker, fixturePath, baseURL }, use) => {
    await worker.tab.goto(`${baseURL}${fixturePath}`);
    await use(worker.tab);
  },
  inspector: async ({ page, app, session, fixturePath }, use) => {
    // The Tab is on the fixture page before the window opens.
    void app;
    await use(await openWindow(page, session, FIXTURE_PAGES[fixturePath]));
  },
  listPage: async ({ app }, use) => {
    await use(new ListPage(app));
  },
});
