import { test as base, type Browser, type WebApp } from "@e2e-dev/web";
import { expect, type Screen } from "e2e";

import {
  FIXTURE_PAGES,
  highlightAt,
  openHighlightOverlay,
  type FixturePage,
  type Highlight,
} from "../pageSide";
import type { AymeSession } from "../session";
import { currentSession } from "./aymeSessions";
import { Inspector } from "./pom/Inspector";
import { ListPage } from "./pom/ListPage";
import { Tab, type On } from "./tab";

export { AYME_COMMAND, INSPECTOR } from "../callers";

/**
 * Opens the fixture page as the Session's Tab, then the Session's Inspector
 * window in a tab of its own, and waits until the window shows the page's
 * Page Object, failing with its own message, before any test assertion,
 * when it never does. Runs earlier tests on the Session made are cleared
 * from view, so each test reads its own.
 */
async function openFixture(
  { app, browser, screen }: { app: WebApp; browser: Browser; screen: Screen },
  path: FixturePage
) {
  await browser.addInitScript(openHighlightOverlay);
  await app.open(path);
  const pageTab = browser.tabs().find((tab) => tab.isActive());
  if (!pageTab) throw new Error(`No tab is active after opening ${path}.`);
  const page = new Tab(screen, browser, pageTab);
  const session = await currentSession();

  const windowTab = new Tab(screen, browser, await browser.newTab());
  await browser.goto(session.inspectorAddress);
  const inspector = new Inspector(windowTab);
  await inspector.open();
  await expect
    .poll(() => inspector.navigator.page.object(FIXTURE_PAGES[path]).count(), {
      // The first page a Session serves takes it a while to build and probe.
      timeout: 30_000,
      message: `The Inspector window never showed ${FIXTURE_PAGES[path]} of the Session's Tab.`,
    })
    .toBeGreaterThan(0);
  // Clear is disabled while there is nothing to clear: the worker's first
  // test.
  if ((await inspector.runs.clearButton.getAttribute("disabled")) === null)
    await inspector.runs.clear();
  return { page, inspector, listPage: new ListPage(page), session };
}

/** Opens a fixture page on the worker's Session, and its Inspector window. */
export function testIn(path: FixturePage = "/") {
  return base
    .extend<{ opened: Awaited<ReturnType<typeof openFixture>> }>({
      opened: async ({ app, browser, screen }, use) => {
        await use(await openFixture({ app, browser, screen }, path));
      },
    })
    .extend<{
      inspector: Inspector;
      listPage: ListPage;
      session: AymeSession;
      /** The Session's Tab, on the fixture page. */
      page: Tab;
    }>({
      inspector: async ({ opened }, use) => use(opened.inspector),
      listPage: async ({ opened }, use) => use(opened.listPage),
      session: async ({ opened }, use) => use(opened.session),
      page: async ({ opened }, use) => use(opened.page),
    });
}

/** The highlight the page draws over `element` now. */
export function highlightOf(element: On, browser: Browser) {
  return async (): Promise<Highlight> => {
    const box = await (await element.front()).boundingBox();
    return box
      ? browser.evaluate(highlightAt, box)
      : { style: "none", color: "" };
  };
}

/** How the page outlines `element`: "dashed" hovered, "solid" selected, else "none". */
export function outline(element: On, browser: Browser) {
  const read = highlightOf(element, browser);
  return async () => (await read()).style;
}
