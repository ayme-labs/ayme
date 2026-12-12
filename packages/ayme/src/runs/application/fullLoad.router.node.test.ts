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

let built: typeof Playwright;
let internal: typeof Internal;
let browser: Browser;
const stops: (() => void)[] = [];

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
    members: [],
    tools: ["route", "broken", "away"].map((methodName) => ({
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

/** A Page Object whose actions click the fixture's links. */
class Links {
  constructor(readonly page: Page) {}
  async route() {
    await this.page.locator("#route").click();
  }
  async broken() {
    await this.page.locator("#broken").click();
  }
  async away() {
    await this.page.locator("#away").click();
  }
}

/**
 * The fixture on `/start`: links to `/route` and `/broken`, which the router
 * intercepts, and to `/__no-content`, which it leaves to the browser. The
 * server answers that one with 204, so the load starts and is then dropped:
 * the document stays, and what the tool answered can be read.
 */
async function fixturePage(): Promise<Page> {
  const page = await browser.newPage();
  await page.route(`${origin}/**`, (route) =>
    route.request().url() === `${origin}/__no-content`
      ? route.fulfill({ status: 204 })
      : route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><title>Router</title><main>
            <a id="route" href="/route">Route</a>
            <a id="broken" href="/broken">Broken</a>
            <a id="away" href="/__no-content">Away</a>
          </main>`,
        })
  );
  await page.goto(`${origin}/start`);
  return page;
}

/**
 * Mounts the app's router, which renders `/route` after `renderMs` and fails
 * to render `/broken`. It mounts after ayme's in-page module is installed, so
 * its `navigate` listener runs after the module's.
 */
async function mountRouter(page: Page, renderMs: number): Promise<void> {
  await page.evaluate((renderMs) => {
    navigation.addEventListener("navigate", (event) => {
      const { pathname } = new URL(event.destination.url);
      if (pathname !== "/route" && pathname !== "/broken") return;
      event.intercept({
        async handler() {
          if (renderMs)
            await new Promise((resolve) => setTimeout(resolve, renderMs));
          if (pathname === "/broken") throw new Error("No such view");
          document.querySelector("main")!.append("Routed page");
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

      const answer = await run("Links.route");

      expect(answer).toEqual({ settled: true, url: `${origin}/route` });
      expect(await page.locator("main").textContent()).toContain("Routed page");
    }
  );

  it("settles on a navigation a router intercepts and then fails to render", async () => {
    await startOn(50);

    await expect(run("Links.broken")).resolves.toEqual({
      settled: true,
      url: `${origin}/broken`,
    });
  });

  it("answers a click on a link the router leaves to the browser with the URL it loads", async () => {
    await startOn(0);

    await expect(run("Links.away")).resolves.toEqual({
      settled: false,
      url: `${origin}/__no-content`,
    });
  });
});
