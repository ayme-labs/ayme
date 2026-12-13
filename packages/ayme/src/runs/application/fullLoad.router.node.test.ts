// A Session's answer to a real click that starts a navigation, over real
// Playwright Chromium and against the built package. A real click is trusted,
// so microtasks run between the page's `navigate` listeners: an app's router
// that listens after ayme's in-page module intercepts only once ayme's own
// listener has returned.
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { chromium, selectors, type Browser, type Page } from "@playwright/test";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type * as Internal from "../../internal";
import type * as Playwright from "../../playwright";

const dist = join(dirname(fileURLToPath(import.meta.url)), "../../../dist");
const origin = "http://ayme.test";

/** How long the page waits at most for a Settled Page after an action. */
const SETTLED_PAGE_DEADLINE_MS = 2_000;

let built: typeof Playwright;
let internal: typeof Internal;
let browser: Browser;
const stops: (() => void)[] = [];

/** A Page Object whose actions click the fixture's links. */
class Links {
  constructor(readonly page: Page) {}
  /** The view's heading, which the router renders. */
  get heading() {
    return this.page.locator("main h1");
  }
  async route() {
    await this.page.locator("#route").click();
    return "routed";
  }
  async broken() {
    await this.page.locator("#broken").click();
  }
  async guarded() {
    await this.page.locator("#guarded").click();
  }
  async onward() {
    await this.page.locator("#onward").click();
  }
  async away() {
    await this.page.locator("#away").click();
  }
  /**
   * Follows the link to another document with the page's timers stopped, as
   * when the destination commits before the page's next task: the in-page
   * read waits a task and never runs, and neither does the Settled Page wait.
   */
  async leaveWithTimersStopped() {
    await this.page.evaluate(() => {
      window.setTimeout = (() => 0) as unknown as typeof window.setTimeout;
    });
    await this.page.locator("#elsewhere").click();
    return "left";
  }
}

beforeAll(async () => {
  // The Node lane loads what ships, by path, as builtEntries.test.ts reads it.
  // eslint-disable-next-line no-restricted-syntax
  built = (await import(
    pathToFileURL(join(dist, "playwright.mjs")).href
  )) as typeof Playwright;
  // eslint-disable-next-line no-restricted-syntax
  internal = (await import(
    pathToFileURL(join(dist, "internal.mjs")).href
  )) as typeof Internal;
  built.registerCompiledPom(Links, {
    className: "Links",
    members: [{ memberName: "heading", kind: "locator", access: "getter" }],
    tools: [
      "route",
      "broken",
      "guarded",
      "onward",
      "away",
      "leaveWithTimersStopped",
    ].map((methodName) => ({
      methodName,
      toolName: `Links.${methodName}`,
      description: `Follow ${methodName}.`,
      parameters: [],
    })),
    components: [],
  });
  browser = await chromium.launch();
}, 120_000);

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

afterAll(async () => {
  await browser?.close();
});

/**
 * The fixture on `/start`. The router intercepts `/route`, `/broken`,
 * `/guarded` and `/onward`; the app's own `navigatesuccess` listener, there since the page
 * loaded, then loads `/__no-content` after `/onward`. The router leaves
 * `/__no-content` and `/elsewhere` to the browser. The server answers
 * `/__no-content` with 204, so the load starts and is then dropped: the
 * document stays, and what the tool answered can be read.
 */
async function fixturePage(): Promise<Page> {
  const page = await browser.newPage();
  await page.route(`${origin}/**`, (route) =>
    route.request().url() === `${origin}/__no-content`
      ? route.fulfill({ status: 204 })
      : route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><title>Router</title><main>
            <h1>Start</h1>
            <a id="route" href="/route">Route</a>
            <a id="broken" href="/broken">Broken</a>
            <a id="guarded" href="/guarded">Guarded</a>
            <a id="onward" href="/onward">Onward</a>
            <a id="away" href="/__no-content">Away</a>
            <a id="elsewhere" href="/elsewhere">Elsewhere</a>
          </main>
          <script>
            navigation.addEventListener("navigatesuccess", () => {
              if (location.pathname === "/onward") location.href = "/__no-content";
            });
          </script>`,
        })
  );
  await page.goto(`${origin}/start`);
  return page;
}

/**
 * Mounts the app's router, which renders a view after `renderMs`, fails to
 * render `/broken`, and refuses `/guarded` before it commits, as a guard that
 * cancels the navigation. It mounts after ayme's in-page module is installed, so its
 * `navigate` listener runs after the module's.
 */
async function mountRouter(page: Page, renderMs: number): Promise<void> {
  await page.evaluate((renderMs) => {
    navigation.addEventListener("navigate", (event) => {
      const { pathname } = new URL(event.destination.url);
      if (!["/route", "/broken", "/guarded", "/onward"].includes(pathname))
        return;
      const wait = () =>
        new Promise((resolve) => setTimeout(resolve, renderMs));
      if (pathname === "/guarded") {
        // A precommit handler is newer than the DOM types here.
        event.intercept({
          async precommitHandler() {
            if (renderMs) await wait();
            throw new Error("Not allowed");
          },
        } as NavigationInterceptOptions);
        return;
      }
      event.intercept({
        async handler() {
          if (renderMs) await wait();
          if (pathname === "/broken") throw new Error("No such view");
          document.querySelector("main h1")!.textContent = "Routed page";
        },
      });
    });
  }, renderMs);
}

describe("a Session's answer to a real click that starts a navigation", () => {
  let page: Page;
  let run: (toolName: string) => Promise<unknown>;

  async function startOn(renderMs: number) {
    page = await fixturePage();
    const ayme = internal.createNodeHost(
      { page, pageObjects: [Links] },
      selectors
    );
    stops.push(await ayme.start());
    const caller = internal.pageObjectCallerOf(ayme, "ayme-command");
    run = (toolName) => caller.run(toolName, {});
    // Reading the Page Object Tree installs the in-page module in the document.
    await ayme.tools.run("page_objects", {});
    await mountRouter(page, renderMs);
  }

  afterEach(async () => {
    await page?.close();
  });

  // A router that renders at once finishes its navigation within the click;
  // a slower one is still in transition a task later.
  it.each([0, 50])(
    "settles on a navigation a router intercepts and renders in %i ms",
    async (renderMs) => {
      await startOn(renderMs);

      await expect(run("Links.route")).resolves.toEqual({
        settled: true,
        result: "routed",
        changes: [
          "Links",
          "  heading:",
          '    - heading "Start" [level=1] (removed)',
          '    + - heading "Routed page" [level=1]',
        ].join("\n"),
        url: `${origin}/route`,
      });
    }
  );

  it.each([0, 50])(
    "settles on a navigation a router intercepts and then fails to render in %i ms",
    async (renderMs) => {
      await startOn(renderMs);

      await expect(run("Links.broken")).resolves.toEqual({
        settled: true,
        url: `${origin}/broken`,
      });
    }
  );

  it.each([0, 50])(
    "settles on a navigation a router's precommit handler refuses in %i ms",
    async (renderMs) => {
      await startOn(renderMs);

      await expect(run("Links.guarded")).resolves.toEqual({ settled: true });
    }
  );

  it("answers a load the app starts once the router's navigation succeeded with the URL it loads", async () => {
    await startOn(0);

    await expect(run("Links.onward")).resolves.toEqual({
      settled: false,
      url: `${origin}/__no-content`,
    });
  });

  it("answers a click on a link the router leaves to the browser with the URL it loads", async () => {
    await startOn(0);

    await expect(run("Links.away")).resolves.toEqual({
      settled: false,
      url: `${origin}/__no-content`,
    });
  });

  it("answers a load whose destination commits before the page's next task with the URL it loads, as the old document goes", async () => {
    await startOn(0);
    const started = Date.now();

    const answer = await run("Links.leaveWithTimersStopped");

    expect(answer).toEqual({
      settled: false,
      result: "left",
      url: `${origin}/elsewhere`,
    });
    expect(Date.now() - started).toBeLessThan(SETTLED_PAGE_DEADLINE_MS);
  });
});
