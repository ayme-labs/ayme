// The in-page module's contract in Node, over real Playwright Chromium and
// against the built package: real Playwright sends the install function's
// source into the page, so a function that closes over host state fails here.
// Beside it, a host in the page over Playwright Lite, as the playground hosts
// one, and a Node host share one document.
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  chromium,
  errors,
  selectors,
  type Browser,
  type Page,
} from "@playwright/test";
import { Rolldown } from "tsdown";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type * as Playwright from "../../playwright";
import { inPageContract } from "../../../testing/in-page/inPageContract.testSupport";

// Playwright's overlay keeps its shadow root closed unless it runs under its own
// tests; the contract reads the highlight boxes it draws.
vi.hoisted(() => {
  process.env.PWTEST_UNDER_TEST = "1";
});

const dist = join(dirname(fileURLToPath(import.meta.url)), "../../../dist");
const origin = "http://ayme.test";

let built: typeof Playwright;
let browser: Browser;
// The page's own host: the built package in the page, over Playwright Lite.
let pageRuntime: string;

// A test here drives a real Chromium beside the CI job's other suites, which can hold it past the default 5 s.
vi.setConfig({ testTimeout: 15_000 });

beforeAll(async () => {
  const entry = pathToFileURL(join(dist, "playwright.mjs")).href;
  // This test loads what ships, by path, as builtEntries.check.test.ts reads it.
  // eslint-disable-next-line no-restricted-syntax
  built = (await import(entry)) as typeof Playwright;
  pageRuntime = await bundlePageRuntime();
  await built.registerAymeRef(selectors);
  browser = await chromium.launch();
}, 120_000);

afterAll(async () => {
  await browser?.close();
});

/** A page of its own context, on an empty document that runs a host of its own. */
async function newPage(): Promise<Page> {
  const page = await browser.newPage();
  await page.route(`${origin}/**`, (route) =>
    route.request().url() === `${origin}/runtime.js`
      ? route.fulfill({ contentType: "text/javascript", body: pageRuntime })
      : route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><title>In-page module</title><script src="/runtime.js"></script>',
        })
  );
  await page.goto(`${origin}/`);
  return page;
}

/**
 * The built internal entry as a host in the page uses it over Playwright
 * Lite, in one script: it binds this document through
 * `aymePageRuntime.bound()`.
 */
async function bundlePageRuntime(): Promise<string> {
  const entry = "\0page-runtime";
  const { output } = await Rolldown.build({
    input: entry,
    platform: "browser",
    write: false,
    plugins: [
      {
        name: "page-runtime",
        resolveId: (id) => (id === entry ? entry : undefined),
        load: (id) =>
          id === entry
            ? [
                'import { createPage, selectors } from "@ayme-dev/playwright-lite";',
                `import { createNodeHost, inPage } from ${JSON.stringify(join(dist, "internal.mjs"))};`,
                "const page = createPage();",
                "window.aymePageRuntime = {",
                "  bound: () => inPage(page).bound(),",
                "  elementKeys: (refs) => inPage(page).elementKeys(refs),",
                "  async snapshots(selector) {",
                // Starting registers the engine a snapshot finds its element by.
                "    await createNodeHost({ page }, selectors).start();",
                "    return inPage(page).snapshots(page.locator(selector));",
                "  },",
                "};",
              ].join("\n")
            : undefined,
      },
    ],
    output: { format: "iife", codeSplitting: false },
  });
  return output[0].code;
}

type PageRuntime = {
  bound(): Promise<Playwright.Bound>;
  elementKeys: Playwright.InPage["elementKeys"];
  snapshots(selector: string): ReturnType<Playwright.InPage["snapshots"]>;
};

const pageRuntimeBound = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { aymePageRuntime: PageRuntime }
    ).aymePageRuntime.bound()
  );

describe("the in-page module over real Playwright, as built", () => {
  inPageContract({
    newPage,
    createHost: (_page, version) => built.createInPageHost(version),
    pageObjects: {
      get ayme() {
        return built.ayme;
      },
      get createPomRegistry() {
        return built.createPomRegistry;
      },
      get inPageDriver() {
        return built.inPageDriver;
      },
      get registerCompiledPom() {
        return built.registerCompiledPom;
      },
    },
    async reload(page) {
      await page.reload();
      return page;
    },
    async nextDocument(page) {
      await page.waitForEvent("load");
      return page;
    },
    async holdNextLoad(page, until) {
      await page.route(
        `${origin}/`,
        async (route) => {
          await until;
          await route.fallback();
        },
        { times: 1 }
      );
    },
    hostsOutliveLoads: true,
  });
});

/** `page`, counting the calls that evaluate in it. */
function countingEvaluations(page: Page) {
  const counted = new Set<string | symbol>([
    "evaluate",
    "evaluateHandle",
    "$eval",
    "$$eval",
  ]);
  const evaluations: string[] = [];
  const counting = new Proxy(page, {
    get(target, property) {
      const member: unknown = Reflect.get(target, property);
      if (typeof member !== "function") return member;
      return (...args: unknown[]) => {
        if (counted.has(property)) evaluations.push(String(property));
        return (member as (...args: unknown[]) => unknown).apply(target, args);
      };
    },
  });
  return { page: counting, evaluations };
}

describe("an action in Node", () => {
  it("costs at most two evaluations: one before it, and one held through its settle", async () => {
    const raw = await newPage();
    await raw.evaluate(() => {
      document.body.innerHTML =
        '<button>Add</button><ul aria-label="Items"></ul>';
      document.querySelector("button")!.addEventListener("click", () => {
        for (let item = 1; item <= 3; item += 1)
          setTimeout(
            () =>
              document
                .querySelector("ul")!
                .insertAdjacentHTML("beforeend", `<li>Item ${item}</li>`),
            item * 100
          );
      });
    });
    const { page, evaluations } = countingEvaluations(raw);
    const node = built.createInPageHost().inPage(page);
    await node.bound();
    evaluations.length = 0;

    const action = await node.begin();
    const outcome = await action.perform(() => page.locator("button").click());

    expect(outcome).toMatchObject({ kind: "settled", stable: true });
    expect(await raw.locator("li").count()).toBe(3);
    expect(evaluations).toEqual(["evaluate", "evaluate"]);
  });

  it("answers a load it starts itself as a load of where the page went", async () => {
    const page = await newPage();
    const node = built.inPage(page);
    const before = await node.bound();

    const action = await node.begin();
    const outcome = await action.perform(() => page.goto(`${origin}/next`));

    expect(outcome).toMatchObject({ kind: "loading", url: `${origin}/next` });
    expect((await node.bound()).document).not.toBe(before.document);
  });

  it("answers a load that destroys the page's context while it settles as a load", async () => {
    const page = await newPage();
    await page.evaluate(() => {
      document.body.innerHTML = "<button>Busy</button>";
      // A second of activity, so the settle still waits when the load comes.
      document.querySelector("button")!.addEventListener("click", () => {
        const busy = setInterval(
          () => document.body.append(document.createElement("p")),
          50
        );
        setTimeout(() => clearInterval(busy), 1_000);
      });
    });
    const node = built.createInPageHost().inPage(page);
    const action = await node.begin();

    const outcome = await action.perform(async () => {
      await page.locator("button").click();
      setTimeout(() => void page.goto(`${origin}/next`).catch(() => {}), 200);
    });

    expect(outcome).toMatchObject({ kind: "loading" });
  });

  it("rejects a settle that fails for anything but a load", async () => {
    const page = await newPage();
    const node = built.createInPageHost().inPage(page);
    const action = await node.begin();

    // A closed page is no load: the settle's own error.
    await expect(action.perform(() => page.close())).rejects.toThrow(
      "page.evaluate"
    );
  });
});

/** `page`, whose `exposeFunction` fails with `error` for the name it is given. */
function exposingFails(page: Page, error: (name: string) => Error): Page {
  return new Proxy(page, {
    get(target, property) {
      if (property === "exposeFunction")
        return (name: string) => Promise.reject(error(name));
      const member: unknown = Reflect.get(target, property);
      return typeof member === "function" ? member.bind(target) : member;
    },
  });
}

describe("a snapshot Playwright does not take in time", () => {
  /** A page of two paragraphs, and a snapshot that runs into its timeout, after `meanwhile`. */
  async function slowPage(meanwhile?: (page: Page) => Promise<void>) {
    const page = await newPage();
    await page.setContent("<p>One</p><p>Two</p>");
    const items = page.locator("p");
    const taken = vi.spyOn(
      Object.getPrototypeOf(items) as typeof items,
      "ariaSnapshot"
    );
    const timesOut = async () => {
      await meanwhile?.(page);
      throw new errors.TimeoutError("Timeout 1000ms exceeded.");
    };
    const texts = async () =>
      (await built.inPage(page).snapshots(items)).map(({ yaml }) => yaml);
    return { taken, timesOut, texts };
  }
  afterEach(() => vi.restoreAllMocks());

  it("is taken again while the element is there, since an empty one says it is not", async () => {
    const { taken, timesOut, texts } = await slowPage();
    taken.mockImplementationOnce(timesOut);

    expect(await texts()).toEqual([
      expect.stringContaining("One"),
      expect.stringContaining("Two"),
    ]);
  });

  it("is empty once the element left", async () => {
    const { taken, timesOut, texts } = await slowPage((page) =>
      page.evaluate(() => document.querySelector("p")!.remove())
    );
    taken.mockImplementationOnce(timesOut);

    expect(await texts()).toEqual(["", expect.stringContaining("Two")]);
  });

  it("fails the read when no attempt is in time and the element is still there", async () => {
    const { taken, timesOut, texts } = await slowPage();
    taken.mockImplementation(timesOut);

    await expect(texts()).rejects.toThrow("Timeout 1000ms exceeded.");
  });
});

describe("a host's binding in Node", () => {
  it("is shared by a second Page object of one page, which finds it already registered", async () => {
    const raw = await newPage();
    const host = built.createInPageHost();
    const first = await host.inPage(raw).bound();
    const sameName = exposingFails(
      raw,
      (name) => new Error(`Function "${name}" has been already registered`)
    );

    expect(await host.inPage(sameName).bound()).toEqual(first);
  });

  it("lets any other failure to expose it through", async () => {
    const page = exposingFails(
      await newPage(),
      () => new Error("Target page, context or browser has been closed")
    );

    await expect(built.createInPageHost().inPage(page).bound()).rejects.toThrow(
      "Target page, context or browser has been closed"
    );
  });
});

describe("a host in the page and a Node host on one document", () => {
  it("the Node host binds to the module the page's host installed", async () => {
    const page = await newPage();

    const runtime = await pageRuntimeBound(page);
    const node = await built.inPage(page).bound();

    expect(runtime.installedBy).toBe(runtime.host);
    expect(node.document).toBe(runtime.document);
    expect(node.installedBy).toBe(runtime.host);
    expect(node.host).not.toBe(runtime.host);
  });

  it("the page's host binds to the module a Node host installed", async () => {
    const page = await newPage();

    const node = await built.inPage(page).bound();
    const runtime = await pageRuntimeBound(page);

    expect(node.installedBy).toBe(node.host);
    expect(runtime.document).toBe(node.document);
    expect(runtime.installedBy).toBe(node.host);
  });

  it("the page's host and a Node host get one key for one element", async () => {
    const page = await newPage();
    await page.evaluate(() => {
      document.body.innerHTML = "<button>Save</button>";
    });
    const node = built.inPage(page);
    const refs = await node.mint(page.locator("button"));

    const fromRuntime = await page.evaluate(
      (refs) =>
        (
          window as unknown as { aymePageRuntime: PageRuntime }
        ).aymePageRuntime.elementKeys(refs),
      refs
    );

    expect(fromRuntime).toEqual(await node.elementKeys(refs));
    expect(fromRuntime[0]).toEqual(expect.any(String));
  });

  it("a Node host of another version gets a version error from the page's module", async () => {
    const page = await newPage();
    const runtime = await pageRuntimeBound(page);

    await expect(
      built.createInPageHost("0.0.0-other").inPage(page).bound()
    ).rejects.toThrow(
      `This document runs ayme's in-page module ${runtime.version}; this host is 0.0.0-other.`
    );
    expect((await built.inPage(page).bound()).installedBy).toBe(runtime.host);
  });

  it("the page's host, over Playwright Lite, and a Node host read the same snapshot of an element by one ref", async () => {
    const page = await newPage();
    await page.evaluate(() => {
      document.body.innerHTML =
        "<ul><li>One <button>Add</button></li><li>Two</li></ul>";
    });
    const node = built.inPage(page);

    const fromRuntime = await page.evaluate(
      (selector) =>
        (
          window as unknown as { aymePageRuntime: PageRuntime }
        ).aymePageRuntime.snapshots(selector),
      "li"
    );
    const fromNode = await node.snapshots(page.locator("li"));

    const withoutRefs = (
      found: Awaited<ReturnType<Playwright.InPage["snapshots"]>>
    ) => found.map(({ ref, yaml }) => [ref, yaml.replace(/ \[ref=\w+\]/g, "")]);
    expect(withoutRefs(fromRuntime)).toEqual(withoutRefs(fromNode));
    expect(fromRuntime.map(({ yaml }) => yaml).join("\n")).toContain(
      'button "Add"'
    );
  });
});
