import { test as base, type Browser, type WebApp } from "@e2e-dev/web";
import { expect, type Screen } from "e2e";

import type { AymeSession } from "../session";
import { currentSession } from "./aymeSessions";
import { Inspector } from "./pom/Inspector";
import { ListPage } from "./pom/ListPage";
import { Tab, type On } from "./tab";

export { AYME_COMMAND, INSPECTOR } from "../callers";

// The e2e counterpart of ../fixtures.ts uses init scripts and
// browser.evaluate because the runner gives tests its own browser API.

/**
 * In the page: Playwright draws the Inspector's highlights in an overlay
 * under `<html>` whose shadow root is closed. Opens it, before the page's
 * scripts run, so `outline` can read the boxes.
 */
function openHighlightOverlay() {
  const attachShadow = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    return attachShadow.call(
      this,
      this.localName === "x-pw-glass" ? { ...init, mode: "open" } : init
    );
  };
}

/** A fixture page, and the Page Object the Inspector shows on it. */
const FIXTURE_PAGES = { "/": "ListPage", "/models.html": "TodoPage" } as const;
export type FixturePage = keyof typeof FIXTURE_PAGES;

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

/**
 * The highlight Playwright draws over `element` now: its outline style
 * ("dashed" for what is hovered, "solid" for the selection) and colour, or
 * none. The page's own elements carry no mark for it.
 */
export function highlightOf(element: On, browser: Browser) {
  return async () => {
    const box = await (await element.front()).boundingBox();
    if (!box) return { style: "none", color: "" };
    return browser.evaluate((rect) => {
      const boxes = [...document.querySelectorAll("x-pw-glass")].flatMap(
        (glass) => [
          ...(glass.shadowRoot?.querySelectorAll("x-pw-highlight") ?? []),
        ]
      ) as HTMLElement[];
      const near = (a: number, b: number) => Math.abs(a - b) < 1;
      const hit = boxes.find((candidate) => {
        const at = candidate.getBoundingClientRect();
        return (
          candidate.style.display === "block" &&
          near(at.x, rect.x) &&
          near(at.y, rect.y) &&
          near(at.width, rect.width) &&
          near(at.height, rect.height)
        );
      });
      return hit
        ? { style: hit.style.outlineStyle, color: hit.style.outlineColor }
        : { style: "none", color: "" };
    }, box);
  };
}

/** How the page outlines `element`: "dashed" hovered, "solid" selected, else "none". */
export function outline(element: On, browser: Browser) {
  const read = highlightOf(element, browser);
  return async () => (await read()).style;
}
