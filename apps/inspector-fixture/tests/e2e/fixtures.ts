import { test as base, type Browser, type WebApp } from "@e2e-dev/web";
import { expect, type JsonValue, type Screen } from "e2e";
import { e2e as webmcp } from "@ayme-dev/webmcp/testing";

import { toolAnswer, type Agent as FixtureAgent } from "../agent";
import type { FixturePage } from "../fixtures";
import { settledPillName } from "../settledPill";
import { AppView } from "./appView";
import { Inspector } from "./pom/Inspector";
import { ListPage } from "./pom/ListPage";
import { Tab, type On } from "./tab";

export { callAsAgent, INSPECTOR } from "../agent";

export type Agent = FixtureAgent<Record<string, JsonValue>>;

// The e2e counterpart of ../fixtures.ts uses init scripts and browser.evaluate
// because the runner gives tests its own browser API.

/**
 * A check e2e counts, so it saves the goals' recordings: e2e saves an
 * `agent.act` recording only once a later check of that kind passes (its
 * docs/cache.mdx, "When a recording is written"), and polls and checks on
 * read values don't count. It checks nothing itself: any URL matches.
 */
export async function confirmGoalRecordings(browser: Browser) {
  await browser.waitForURL(/^/);
}

/**
 * Moves the pointer onto `element`, off what it hovered. Plain code in every
 * arm, never a goal: it resets the pointer between steps, which no user step
 * asks for.
 */
export async function movePointerTo(element: On) {
  await element.hover();
}

/**
 * The start every test gets: after what the panel shows on its own after the
 * page opens, as `settledStart` of `../fixtures.ts` waits for and says why.
 * In plain code, never a goal: no test is about where it starts.
 */
async function settledStart(page: Tab, inspector: Inspector) {
  await expect
    .poll(async () =>
      (
        await inspector.panel
          .within((panel) =>
            panel
              .getByRole("tree", { name: /^Page (objects|structure)$/ })
              .getByRole("treeitem")
          )
          .front()
      ).count()
    )
    .toBeGreaterThan(1);
  const publication = async () => {
    await page.front();
    return page.browser.evaluate(
      () => window.fixtureAyme!.webMCP.publicationStatus.state
    );
  };
  await expect.poll(publication).not.toBe("waiting");
  const settled = settledPillName(await publication());
  await expect
    .poll(() => inspector.header.connections.pill.getAttribute("aria-label"))
    .toBe(settled);
}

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

type Fixtures = { app: WebApp; browser: Browser; screen: Screen };

/**
 * The browsers whose documents get the fixture's init script already: a test
 * that opens a second fixture page must not install it twice.
 */
const prepared = new WeakSet<Browser>();

/**
 * The browsers whose documents get the recording WebMCP driver: its
 * `document.modelContext` can be defined only once.
 */
const recording = new WeakSet<Browser>();

/** An attribute of the fixture page's `<html>`, read now. */
const rootAttribute = (browser: Browser, name: string) =>
  browser.evaluate(
    (name: string) => document.documentElement.getAttribute(name),
    name
  );

/**
 * Waits until the fixture page in the active tab ran its script and the
 * runtime listed its tools, failing with its own message, before any test
 * assertion, when either never happens.
 */
async function fixtureReady(browser: Browser, path: FixturePage) {
  await expect
    .poll(() => rootAttribute(browser, "data-fixture"), {
      timeout: 10_000,
      message: `The fixture page ${path} never ran its script.`,
    })
    .not.toBe(null);
  const fixture = await rootAttribute(browser, "data-fixture");
  if (fixture !== "ready")
    throw new Error(
      `The fixture page ${path} failed to start: ${await rootAttribute(browser, "data-fixture-error")}`
    );

  // The first page of a cold CI container has listed its tools just after a
  // 10 s wait gave up, so the runtime gets longer than the script did.
  await expect
    .poll(
      () =>
        browser.evaluate(() => window.fixtureAyme?.tools.list().length ?? 0),
      {
        timeout: 30_000,
        message: `The ayme runtime of ${path} never listed its tools.`,
      }
    )
    .toBeGreaterThan(0);
}

/** Reloads the fixture page and waits for it as `openFixture` does. */
export async function reloadFixture(
  page: Tab,
  path: FixturePage,
  inspector: Inspector
) {
  await page.front();
  await page.browser.reload();
  await fixtureReady(page.browser, path);
  await settledStart(page, inspector);
}

/**
 * Opens the page and, for agent tests, waits for its WebMCP publication.
 * Every test starts as `settledStart` says.
 */
export async function openFixture(
  { app, browser, screen }: Fixtures,
  path: FixturePage,
  { connected = false } = {}
) {
  if (!prepared.has(browser)) {
    await browser.addInitScript(openHighlightOverlay);
    prepared.add(browser);
  }
  if (connected && !recording.has(browser)) {
    await webmcp.recordPublishedTools(browser);
    recording.add(browser);
  }
  await app.open(path);
  const pageTab = browser.tabs().find((tab) => tab.isActive());
  if (!pageTab) throw new Error(`No tab is active after opening ${path}.`);
  await fixtureReady(browser, path);
  const page = new Tab(screen, browser, pageTab);
  const agent: Agent | undefined = connected
    ? {
        toolNames: () => webmcp.publishedToolNames(browser),
        tool: (name) => webmcp.publishedToolSchema(browser, name),
        async call(name, input) {
          return toolAnswer(
            await webmcp.executePublishedTool(browser, name, input)
          );
        },
      }
    : undefined;
  if (agent)
    await expect.poll(() => agent.toolNames()).toContain("page_objects");
  const inspector = new Inspector(page);
  await settledStart(page, inspector);
  return { agent, page, inspector, listPage: new ListPage(page) };
}

/** Opens an in-page Inspector fixture on demand, like the Playwright fixtures. */
export function testIn(path: FixturePage = "/", { connected = false } = {}) {
  return base
    .extend<{ opened: Awaited<ReturnType<typeof openFixture>> }>({
      opened: async ({ app, browser, screen }, use) => {
        await use(
          await openFixture({ app, browser, screen }, path, { connected })
        );
      },
    })
    .extend<{
      webMcp: Agent | undefined;
      inspector: Inspector;
      listPage: ListPage;
      appView: AppView;
      page: Tab;
    }>({
      // e2e reserves `agent` for its model-driven fixture.
      webMcp: async ({ opened }, use) => use(opened.agent),
      inspector: async ({ opened }, use) => use(opened.inspector),
      listPage: async ({ opened }, use) => use(opened.listPage),
      appView: async ({ opened }, use) => use(new AppView(opened.page)),
      page: async ({ opened }, use) => use(opened.page),
    });
}

/**
 * How the page outlines `element` now, by the highlight Playwright draws over
 * it: "dashed" hovered, "solid" selected, else "none". The page's own
 * elements carry no mark for it. e2e's locators run no code on their element,
 * so its box is read before and after the overlay; a box that moved in
 * between gives "moving", which no check expects, and a poll reads again.
 */
export function outline(element: On, browser: Browser) {
  const boxOf = async () => (await element.front()).boundingBox();
  return async () => {
    const box = await boxOf();
    if (!box) return "none";
    const seen = await browser.evaluate((rect) => {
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
      return hit ? hit.style.outlineStyle : "none";
    }, box);
    const after = await boxOf();
    const held =
      after !== null &&
      (["x", "y", "width", "height"] as const).every(
        (side) => Math.abs(after[side] - box[side]) < 1
      );
    return held ? seen : "moving";
  };
}
