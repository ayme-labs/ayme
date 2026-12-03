import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { test as base, type Browser, type WebApp } from "@e2e-dev/web";
import { expect, type Locator, type Screen } from "e2e";
import { e2e as webmcp, type RecordingDriver } from "@ayme-dev/webmcp/testing";

import { counterPath, server } from "./config";

const {
  executePublishedTool,
  publishedToolNames,
  publishedToolSchema,
  recordPublishedTools,
} = webmcp;

// The e2e (e2e.com) port of `../tests.ts`. e2e gives a test no Playwright
// `Page` or `BrowserContext`, so what the Playwright builders do through
// them is done here in the page, by init scripts and `browser.evaluate`.

/** Where `recordPageErrors` keeps what it saw, across the tab's documents. */
const pageErrorsKey = "ayme-e2e:page-errors";

/**
 * In the page: keeps every uncaught exception, unhandled rejection, console
 * error and console message about hydration in the tab's sessionStorage,
 * which outlives a full page load. e2e reports no page events to a test, so
 * this stands in for Playwright's `pageerror` and `console` events. It sees
 * what the page's own code reports, not what the browser logs by itself,
 * such as a failed request.
 */
function recordPageErrors(key: string) {
  const record = (text: string) => {
    const errors = JSON.parse(sessionStorage.getItem(key) ?? "[]") as string[];
    errors.push(text);
    sessionStorage.setItem(key, JSON.stringify(errors));
  };
  const format = (values: unknown[]) =>
    values
      .map((value) =>
        value instanceof Error
          ? value.message
          : typeof value === "string"
            ? value
            : String(value)
      )
      .join(" ");
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    const original = console[level].bind(console);
    console[level] = (...values: unknown[]) => {
      const text = format(values);
      if (level === "error" || /hydrat/i.test(text)) record(text);
      original(...values);
    };
  }
  addEventListener("error", (event) => record(event.message));
  addEventListener("unhandledrejection", (event: PromiseRejectionEvent) =>
    record(format([event.reason]))
  );
}

export const exampleTest = base;

/**
 * `exampleTest`, failing any test whose page throws, logs a console error
 * or mentions hydration in a console message (`recordPageErrors`). An
 * example's own specs use it too.
 */
export const test = exampleTest.extend<{ failOnPageErrors: void }>({
  // Automatic because no test names this fixture.
  failOnPageErrors: [
    async ({ app, browser }, use) => {
      await browser.addInitScript(recordPageErrors, pageErrorsKey);
      await use();
      // A test that never opened the app has no page to read.
      if (!(await browser.url()).startsWith(app.baseUrl)) return;
      const errors = await browser.evaluate(
        (key: string) => JSON.parse(sessionStorage.getItem(key) ?? "[]"),
        pageErrorsKey
      );
      expect(
        errors,
        "page errors, console errors and hydration warnings"
      ).toEqual([]);
    },
    { auto: true },
  ],
});

const otherPage = (screen: Screen) =>
  screen.getByText("Other page without Page Objects.");

/** The counter's `output`, whose implicit role is `status`. */
const count = (screen: Screen) =>
  screen.getByRole("region", "Counter").getByRole("status");

/** The published tools of the counter's Page Objects, sorted. */
const counterTools = async (browser: Browser) =>
  (await publishedToolNames(browser))
    .filter((name) => /^(Sub)?CounterPage\./.test(name))
    .sort();

const allCounterTools = [
  "CounterPage.increment",
  "CounterPage.setMode",
  "SubCounterPage.increment",
  "SubCounterPage.setMode",
];

/** ayme's own tools, in publication order: every page that runs ayme has them. */
const aymeTools = [
  "snapshot",
  "page_objects",
  "click",
  "hover",
  "type",
  "fill",
  "check",
  "uncheck",
  "select_option",
  "fill_form",
  "press_key",
  "generate_locator",
  "navigate",
  "navigate_back",
  "navigate_forward",
  "reload",
];

type Fixtures = { app: WebApp; browser: Browser; screen: Screen };

/**
 * Opens the counter page with the recording driver and waits for publication.
 * `inspector` is when the app mounts the Inspector.
 */
async function openCounter(
  { app, browser, screen }: Fixtures,
  inspector: boolean | undefined
) {
  await recordPublishedTools(browser);
  // The test's whole budget, as Playwright's `goto` has it.
  const response = browser.waitForResponse(`${app.baseUrl}${counterPath()}`, {
    timeout: 60_000,
  });
  await browser.goto(counterPath(), { waitUntil: "networkidle" });
  expect((await response).status).toBe(200);
  // No warm-up before the run, unlike the Playwright config's global setup:
  // e2e has none, so the first test that opens the page on the dev server
  // pays for its first compile here.
  await expect(screen.getByRole("status", "Publication")).toHaveText(
    "Publication: active",
    { timeout: server === "dev" ? 45_000 : 15_000 }
  );
  // See `openCounter` in `../tests.ts`: the Inspector's import can hold the
  // main thread past a Page Object action's 1 s timeout until it mounts.
  if (inspector)
    await browser
      .locator("ayme-inspector")
      .waitFor({ state: "attached", timeout: 15_000 });
  await expect(count(screen)).toHaveText("0");
}

/**
 * Calls the published tool `name` with `input` as an agent, for a call that
 * starts a full page load, and resolves with its answer once `loaded` shows
 * on the new page. See `answerAcrossFullLoad` in `../tests.ts`.
 */
async function answerAcrossFullLoad(
  browser: Browser,
  name: string,
  input: Record<string, string>,
  loaded: Locator
): Promise<unknown> {
  await browser.evaluate(
    ({ name, input }: { name: string; input: Record<string, string> }) => {
      const { modelContext } = document as unknown as {
        modelContext: RecordingDriver;
      };
      const tool = modelContext.tools.find((tool) => tool.name === name);
      if (!tool) throw new Error(`Tool ${name} was not published.`);
      setTimeout(() => {
        void tool
          .execute(input)
          .then((answer) =>
            sessionStorage.setItem("full-load-answer", JSON.stringify(answer))
          );
      });
      return null;
    },
    { name, input }
  );
  await expect(loaded).toBeVisible();
  const answer = await browser.evaluate(() =>
    sessionStorage.getItem("full-load-answer")
  );
  return JSON.parse(answer ?? "null");
}

/** The schemas the compiler derives from the counter's Page Object Model. */
const counterSchemas = (pom: string) => [
  {
    name: `${pom}.increment`,
    description: "Run increment.",
    inputSchema: {
      type: "object",
      properties: {},
      required: [],
      additionalProperties: false,
    },
  },
  {
    name: `${pom}.setMode`,
    description: "Set counter mode metadata.",
    inputSchema: {
      type: "object",
      properties: { mode: { type: "string", enum: ["single", "double"] } },
      required: ["mode"],
      additionalProperties: false,
    },
  },
];

/**
 * The counter page in the browser: publication, the compiled tools, the ways
 * to call the Page Object, and registration following the counter's
 * lifetime. The Playwright builder's "runs the same Page Object Model
 * through Playwright" has no counterpart: it runs the app's own Page Object
 * on a Playwright `Page`, which e2e does not hand a test.
 */
export function counterTests({
  navigation,
  inspector,
}: {
  /** Whether this page mounts the Inspector. The tests wait for it to mount. */
  inspector?: boolean;
  navigation?: { away: string; awayText: string; back: string };
}) {
  test.describe("counter", () => {
    test.beforeEach(({ app, browser, screen }) =>
      openCounter({ app, browser, screen }, inspector)
    );

    test("publishes the Page Object's tools with their compiled schemas", async ({
      browser,
    }) => {
      for (const schema of counterSchemas("CounterPage"))
        await expect
          .poll(() => publishedToolSchema(browser, schema.name))
          .toEqual(schema);
    });

    test("publishes an undecorated subclass of a Page Object Model", async ({
      browser,
    }) => {
      for (const schema of counterSchemas("SubCounterPage"))
        await expect
          .poll(() => publishedToolSchema(browser, schema.name))
          .toEqual(schema);
    });

    test("publishes ayme's own tools", async ({ browser }) => {
      await expect
        .poll(() => publishedToolNames(browser))
        .toContain("CounterPage.increment");
      // Every published name without a Page Object's dot.
      expect(
        (await publishedToolNames(browser)).filter(
          (name) => !name.includes(".")
        )
      ).toEqual(aymeTools);
    });

    test("runs the Page Object's action when the app calls it", async ({
      screen,
    }) => {
      await screen.getByRole("button", "Call Page Object").click();
      await expect(count(screen)).toHaveText("1");
    });

    test("lets an agent reach the Page Object Tools through WebMCP publication", async ({
      browser,
      screen,
    }) => {
      expect(await executePublishedTool(browser, "page_objects")).toEqual(
        expect.stringContaining("CounterPage")
      );
      expect(
        await executePublishedTool(browser, "CounterPage.increment")
      ).toEqual({
        settled: true,
        changes: expect.stringContaining("incrementButton"),
      });
      await expect(count(screen)).toHaveText("1");
    });

    test("removes the tools on unmount and restores them on remount", async ({
      browser,
      screen,
    }) => {
      await screen.getByRole("button", "Unmount counter").click();
      await expect(screen.getByRole("region", "Counter")).toHaveCount(0);
      await expect.poll(() => counterTools(browser)).toEqual([]);
      await screen.getByRole("button", "Mount counter").click();
      await expect.poll(() => counterTools(browser)).toEqual(allCounterTools);
      // The Page Object acts on the remounted counter.
      await expect(count(screen)).toHaveText("0");
      await screen.getByRole("button", "Call Page Object").click();
      await expect(count(screen)).toHaveText("1");
    });

    test("answers a click on a full page load link before the new page loads", async ({
      browser,
      screen,
    }) => {
      const loading = new URL("/other", await browser.url()).href;
      const answer = await answerAcrossFullLoad(
        browser,
        "click",
        { target: "role=link[name='Full page load']" },
        otherPage(screen)
      );
      expect(await browser.url()).toBe(loading);
      expect(answer).toEqual({
        page_changed: true,
        settled: false,
        changes: expect.stringContaining('link "Full page load"'),
        loading,
        next: `The page is loading ${loading}. Call snapshot next to read the new page.`,
      });
    });

    test("answers navigate to the other page before it loads, and the other page publishes its tools", async ({
      browser,
      screen,
    }) => {
      const loading = new URL("/other", await browser.url()).href;
      const answer = await answerAcrossFullLoad(
        browser,
        "navigate",
        { url: "/other" },
        otherPage(screen)
      );
      expect(await browser.url()).toBe(loading);
      expect(answer).toMatchObject({
        settled: false,
        loading,
        next: `The page is loading ${loading}. Call snapshot next to read the new page.`,
      });
      await expect.poll(() => publishedToolNames(browser)).toEqual(aymeTools);
    });

    test("answers navigate_back to the previous document before it loads", async ({
      browser,
      screen,
    }) => {
      const loading = await browser.url();
      await screen.getByRole("link", "Full page load").click();
      await expect.poll(() => publishedToolNames(browser)).toEqual(aymeTools);
      const answer = await answerAcrossFullLoad(
        browser,
        "navigate_back",
        {},
        count(screen)
      );
      expect(await browser.url()).toBe(loading);
      expect(answer).toMatchObject({
        settled: false,
        loading,
        next: `The page is loading ${loading}. Call snapshot next to read the new page.`,
      });
    });

    test("answers reload before the page loads anew", async ({
      browser,
      screen,
    }) => {
      await screen.getByRole("button", "Increment").click();
      await expect(count(screen)).toHaveText("1");
      const loading = await browser.url();
      const answer = await answerAcrossFullLoad(
        browser,
        "reload",
        {},
        count(screen).filter({ hasText: /^0$/ })
      );
      expect(await browser.url()).toBe(loading);
      expect(answer).toMatchObject({
        settled: false,
        loading,
        next: `The page is loading ${loading}. Call snapshot next to read the new page.`,
      });
    });

    test("removes the page's tools on navigation and restores them on return", async ({
      browser,
      screen,
    }) => {
      if (!navigation) return test.skip(true, "The app has one page.");
      await screen.getByRole("link", navigation.away).click();
      await expect(screen.getByText(navigation.awayText)).toBeVisible();
      await expect.poll(() => counterTools(browser)).toEqual([]);
      await screen.getByRole("link", navigation.back).click();
      await expect.poll(() => counterTools(browser)).toEqual(allCounterTools);
      await expect(screen.getByRole("status", "Publication")).toHaveText(
        "Publication: active"
      );
      await screen.getByRole("button", "Call Page Object").click();
      await expect(count(screen)).toHaveText("1");
    });
  });
}

/**
 * The schema of `CounterPage.setMode` once a document has published it. The
 * dev server can reload the page at any moment, so a read that a navigation
 * cuts short is read again, in the new document, until one has published it.
 */
async function publishedModeSchema(browser: Browser) {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const schema = await browser
      .evaluate(() => {
        const { modelContext } = document as unknown as {
          modelContext?: RecordingDriver;
        };
        const tool = modelContext?.tools.find(
          (candidate) => candidate.name === "CounterPage.setMode"
        );
        return tool ? JSON.stringify(tool.inputSchema) : "";
      })
      .catch(() => "");
    if (schema) return schema;
    if (Date.now() > deadline)
      throw new Error("No document published CounterPage.setMode in 30 s.");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/**
 * On the dev server, editing a type the Page Object Model imports rebuilds
 * its published schema without a restart. `counterModePath` is the app's
 * `CounterMode.ts`, as a path or a URL.
 */
export function devRebuildTests({
  counterModePath,
}: {
  counterModePath: string | URL;
}) {
  const counterModeFile =
    typeof counterModePath === "string"
      ? counterModePath
      : fileURLToPath(counterModePath);
  // `exampleTest`, not `test`: the dev server's own reloads may log errors.
  exampleTest.describe("dev rebuild", () => {
    let original: string | undefined;
    // A hook, unlike a `finally` in the test, also runs after a timeout.
    exampleTest.afterEach(async () => {
      if (original !== undefined) await writeFile(counterModeFile, original);
    });

    exampleTest(
      "rebuilds the published schema when an imported type changes",
      async ({ browser }) => {
        exampleTest.skip(server !== "dev", "Production builds do not rebuild.");
        original = await readFile(counterModeFile, "utf8");
        const changed = original.replace('"double"', '"triple"');
        expect(changed).not.toBe(original);
        await recordPublishedTools(browser);

        await browser.goto(counterPath());
        expect(await publishedModeSchema(browser)).toContain('"double"');

        await writeFile(counterModeFile, changed);
        // A hot update may replace the edited module without reloading the
        // page, so the page is reloaded until it publishes the rebuilt
        // schema. When one of the dev server's own reloads aborts ours, it
        // reloads the page all the same.
        while (!(await publishedModeSchema(browser)).includes('"triple"'))
          await browser.reload().catch(() => {});
      }
    );
  });
}

/** The sessionStorage key only the page client's code contains. */
