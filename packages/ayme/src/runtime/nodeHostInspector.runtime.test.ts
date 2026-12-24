// A Node Host's Inspector contract in Node, over real Playwright Chromium and
// against the built package, as a Session serves it to its Inspector window:
// what only this seam decides. The window, its Runs and its highlights are
// proved end to end in apps/mcp-fixture's inspectSession.spec.ts.
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { chromium, selectors, type Browser, type Page } from "@playwright/test";
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from "vitest";

import type * as Internal from "../internal";
import type * as Playwright from "../playwright";

const dist = join(dirname(fileURLToPath(import.meta.url)), "../../dist");

let built: typeof Playwright;
let internal: typeof Internal;
let browser: Browser;

// A test here drives a real Chromium beside the CI job's other suites, which can hold it past the default 5 s.
vi.setConfig({ testTimeout: 15_000 });

beforeAll(async () => {
  // The runtime Lane loads what ships, by path, as builtEntries.check.test.ts reads it.
  // eslint-disable-next-line no-restricted-syntax
  built = (await import(
    pathToFileURL(join(dist, "playwright.mjs")).href
  )) as typeof Playwright;
  // eslint-disable-next-line no-restricted-syntax
  internal = (await import(
    pathToFileURL(join(dist, "internal.mjs")).href
  )) as typeof Internal;
  browser = await chromium.launch();
}, 120_000);

afterAll(async () => {
  await browser?.close();
});

/** A Page Object Model of a counter whose `add` adds one. */
function counterModel() {
  class Counter {
    constructor(readonly page: Page) {}
    get root(): ReturnType<Page["locator"]> {
      return this.page.locator("#counter");
    }
    get output(): ReturnType<Page["locator"]> {
      return this.root.locator("output");
    }
    async add() {
      await this.root.getByRole("button").click();
    }
  }
  built.ayme({ root: (self: Counter) => self.root })(Counter);
  built.registerCompiledPom(Counter, {
    className: "Counter",
    members: [
      {
        memberName: "root",
        kind: "locator",
        access: "getter",
        collection: false,
      },
      {
        memberName: "output",
        kind: "locator",
        access: "getter",
        collection: false,
      },
    ],
    tools: [
      {
        methodName: "add",
        toolName: "Counter.add",
        description: "Add one",
        parameters: [],
      },
    ],
    components: [],
  });
  return Counter;
}

/** A started Node Host over a page with a counter, and its Inspector
 * contract as a window reaches it. */
async function counterHost() {
  const page = await browser.newPage();
  onTestFinished(() => page.close());
  await page.setContent(
    '<!doctype html><title>Counter</title><section id="counter"><output>0</output><button>Add</button></section>' +
      "<script>document.querySelector('button').onclick = () => document.querySelector('output').textContent = String(Number(document.querySelector('output').textContent) + 1)</script>"
  );
  const ayme = internal.createNodeHost(
    { page, pageObjects: [counterModel()] },
    selectors
  );
  onTestFinished(await ayme.start());
  // The Host gives the page its function at its first read of it. Playwright
  // 1.64 throws outside every promise when the page closes while that call is
  // under way, so a test that ends at once waits for it here, with a listing.
  await internal.pageObjectCallerOf(ayme, "ayme-command").listing();
  const port = internal.inspectorPortOf(ayme);
  return { page, ayme, port };
}

type State = {
  revision: number;
  tools: { name: string; group: string }[];
  pageObjects: { manifest: { className: string } }[];
  runs: {
    tool: string;
    by: string;
    status: string;
    input?: unknown;
    result?: unknown;
    error?: string;
  }[];
};

it("offers only the Page Object Tools: page_objects is not listed, and a call of it is refused in a failed Run", async () => {
  const { page, ayme, port } = await counterHost();
  await internal.pageObjectCallerOf(ayme, "ayme-command").listing();
  expect(ayme.tools.list().some(({ group }) => group === "agent")).toBe(true);

  const state = (await port.request("getState", undefined)) as State;
  const before = state.runs.length;
  const answer = (await port.request("runTool", {
    name: "page_objects",
    input: {},
    by: "inspector",
  })) as { state: State; error?: string };

  expect(new Set(state.tools.map(({ group }) => group))).toEqual(
    new Set(["pageObject"])
  );
  expect(answer.error).toBe('There is no tool "page_objects".');
  // The log records the refusal as the Caller got it, as for any tool
  // there is not.
  expect(
    answer.state.runs.slice(before).map(({ tool, status, error }) => ({
      tool,
      status,
      error,
    }))
  ).toEqual([
    {
      tool: "page_objects",
      status: "failed",
      error: 'RuntimeStateError: There is no tool "page_objects".',
    },
  ]);
  expect(await page.locator("output").textContent()).toBe("0");
});

/** The errands list a click pins to the top and Delete removes from. */
function errandsPage(errands: readonly string[]) {
  return (
    `<!doctype html><title>Errands</title><ul>${errands.map((errand) => `<li tabindex="0">${errand}</li>`).join("")}</ul>` +
    "<script>const list = document.querySelector('ul'); list.onclick = (event) => list.prepend(event.target.closest('li')); list.onkeydown = (event) => event.key === 'Delete' && event.target.closest('li').remove();</script>"
  );
}

/** A started Node Host on `page` whose Errands' calls act on the second
 * row, read from a collection, and the looks its Inspector contract answers. */
async function errandsHost(page: Page) {
  class Errands {
    constructor(readonly page: Page) {}
    get rows(): ReturnType<Page["locator"]> {
      return this.page.locator("li");
    }
    async pinSecond() {
      await this.rows.nth(1).click();
    }
    async removeSecond() {
      await this.rows.nth(1).press("Delete");
    }
  }
  built.ayme()(Errands);
  // The collection mark, applied as a Session's legacy-mode build applies it.
  const rows = Object.getOwnPropertyDescriptor(Errands.prototype, "rows")!;
  built.ayme.collection(Errands.prototype, "rows", rows);
  Object.defineProperty(Errands.prototype, "rows", rows);
  built.registerCompiledPom(Errands, {
    className: "Errands",
    members: [
      {
        memberName: "rows",
        kind: "locator",
        access: "getter",
        collection: true,
      },
    ],
    tools: ["pinSecond", "removeSecond"].map((methodName) => ({
      methodName,
      toolName: `Errands.${methodName}`,
      description: methodName,
      parameters: [],
    })),
    components: [],
  });
  const ayme = internal.createNodeHost(
    { page, pageObjects: [Errands] },
    selectors
  );
  onTestFinished(await ayme.start());
  const caller = internal.pageObjectCallerOf(ayme, "ayme-command");
  await caller.listing();
  const port = internal.inspectorPortOf(ayme);
  const look = async () =>
    (
      (await port.request("look", undefined)) as {
        interactionRefs: Record<string, string>;
      }
    ).interactionRefs;
  /** The step of each Errands Run, in the order they ran. */
  const steps = () =>
    ayme.runs
      .list()
      .filter(({ tool }) => tool.startsWith("Errands."))
      .map(({ interactions: [step] }) => step!);
  return { caller, look, steps };
}

it("names in each look the element a collection element's call acted on, wherever the Run moved it, and nothing once it is gone", async () => {
  const page = await browser.newPage();
  onTestFinished(() => page.close());
  await page.setContent(errandsPage(["Milk", "Eggs", "Bread"]));
  const { caller, look, steps } = await errandsHost(page);
  const textOf = (ref: string | undefined) =>
    page.locator(`ayme-ref=${ref}`).textContent();

  await caller.run("Errands.pinSecond", {});
  await caller.run("Errands.removeSecond", {});
  const [pinned, removed] = steps();

  expect(pinned).toMatchObject({ member: "Errands.rows[1]" });
  expect(removed).toMatchObject({ member: "Errands.rows[1]" });
  // Eggs, which the first Run pinned, is on top; Milk, then second, is gone.
  expect(await page.locator("li").allTextContents()).toEqual(["Eggs", "Bread"]);
  const now = await look();
  expect(await textOf(now[pinned!.elementKey!])).toBe("Eggs");
  expect(now[removed!.elementKey!]).toBeUndefined();
});

it("names nothing in a look after a navigation for the element a call acted on before it, though the new document gives its ref to another element", async () => {
  const page = await browser.newPage();
  onTestFinished(() => page.close());
  const at = (errands: readonly string[]) =>
    `data:text/html,${encodeURIComponent(errandsPage(errands))}`;
  await page.goto(at(["Milk", "Eggs", "Bread"]));
  const { caller, look, steps } = await errandsHost(page);
  const textOf = (ref: string | undefined) =>
    page.locator(`ayme-ref=${ref}`).textContent();
  await caller.run("Errands.pinSecond", {});
  expect(await textOf((await look())[steps()[0]!.elementKey!])).toBe("Eggs");

  // The new document names its elements afresh: the same call on its second
  // row gives that row the ref Eggs had.
  await page.goto(at(["Tea", "Rice", "Salt"]));
  await caller.run("Errands.pinSecond", {});
  const [before, after] = steps();
  const now = await look();

  expect(now[before!.elementKey!]).toBeUndefined();
  expect(await textOf(now[after!.elementKey!])).toBe("Rice");
});

/** A Chromium with WebMCP on, as a Session starts it. */
let webMcpBrowser: Browser | undefined;
const withWebMcp = async () =>
  (webMcpBrowser ??= await chromium.launch({
    args: ["--enable-blink-features=WebMCP"],
  }));
afterAll(async () => {
  await webMcpBrowser?.close();
});

/** A trip planner, beside the counter, that registers its own WebMCP tools
 * as it loads, before any Inspector opens: `add_stop`, which an agent should
 * confirm, and `clear_trip`, which throws on an empty trip. */
const tripPlanner = `<!doctype html><title>Trip</title><section id="counter"><output>0</output><button>Add</button></section><script>
  const stops = [];
  document.modelContext.registerTool({
    name: "add_stop", description: "Add a stop to the trip.",
    inputSchema: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
    annotations: { consequentialHint: true },
    async execute({ city }) { stops.push(city); return JSON.stringify({ stops }); },
  });
  document.modelContext.registerTool({
    name: "clear_trip", description: "Remove every stop.",
    inputSchema: { type: "object", properties: {} },
    async execute() { if (!stops.length) throw new Error("The trip has no stops to remove."); stops.length = 0; return "Cleared."; },
  });
</script>`;

/** A started Node Host with the counter on the trip planner, and its
 * Inspector contract. The page is served on localhost: WebMCP is only in a
 * secure context. */
async function tripHost() {
  const page = await (await withWebMcp()).newPage();
  onTestFinished(() => page.close());
  await page.route("http://localhost:9/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: route.request().url().endsWith("/other")
        ? "<!doctype html><title>Other</title>"
        : tripPlanner,
    })
  );
  await page.goto("http://localhost:9/");
  const ayme = internal.createNodeHost(
    { page, pageObjects: [counterModel()] },
    selectors
  );
  onTestFinished(await ayme.start());
  await internal.pageObjectCallerOf(ayme, "ayme-command").listing();
  const port = internal.inspectorPortOf(ayme);
  const state = () => port.request("getState", undefined) as Promise<State>;
  /** The state once `holds` holds, read again on each state event. */
  const once = (holds: (state: State) => boolean) =>
    vi.waitUntil(
      async () => {
        const now = await state();
        return holds(now) && now;
      },
      { timeout: 5000 }
    );
  const webMcpTools = (now: State) =>
    now.tools.filter(({ group }) => group === "webmcp").map(({ name }) => name);
  return { page, port, state, once, webMcpTools };
}

it("lists the tools the page registered before the Inspector opened, after the Page Object Tools, and follows the page as it registers, unregisters and navigates", async () => {
  const { page, once, webMcpTools } = await tripHost();

  const opened = await once((now) => webMcpTools(now).length === 2);
  expect(opened.tools.map(({ name, group }) => [name, group])).toEqual([
    ["Counter.add", "pageObject"],
    ["add_stop", "webmcp"],
    ["clear_trip", "webmcp"],
  ]);
  expect(opened.tools.find(({ name }) => name === "add_stop")).toMatchObject({
    agentDescription: "Add a stop to the trip.",
    inputSchema: { required: ["city"] },
    destructive: true,
  });

  await page.evaluate(() => {
    const signal = ((window as { hotel?: AbortController }).hotel =
      new AbortController()).signal;
    return (
      document as unknown as {
        modelContext: {
          registerTool(tool: object, options: object): Promise<void>;
        };
      }
    ).modelContext.registerTool(
      { name: "book_hotel", description: "Book.", execute: () => "ok" },
      { signal }
    );
  });
  await once((now) => webMcpTools(now).includes("book_hotel"));
  await page.evaluate(() =>
    (window as { hotel?: AbortController }).hotel!.abort()
  );
  await once((now) => !webMcpTools(now).includes("book_hotel"));

  await page.goto("http://localhost:9/other");
  await once((now) => webMcpTools(now).length === 0);
  await page.goto("http://localhost:9/");
  await once((now) => webMcpTools(now).length === 2);
});

it("runs a WebMCP tool on the page as a Run of its Caller, with the tool's own answer, and its own reason when it throws", async () => {
  const { port, once, webMcpTools } = await tripHost();
  await once((now) => webMcpTools(now).length === 2);
  const run = (name: string, input: object) =>
    port.request("runTool", { name, input, by: "inspector" }) as Promise<{
      error?: string;
      state: State;
    }>;

  await run("add_stop", { city: "Lisbon" });
  await run("clear_trip", {});
  const failed = await run("clear_trip", {});

  expect(failed.error).toBe("The trip has no stops to remove.");
  // The browser tells of the Inspector's own calls too: none is taken for
  // another agent's.
  expect(failed.state.runs.filter(({ by }) => by === "webmcp")).toEqual([]);
  expect(
    failed.state.runs
      .filter(({ by }) => by === "inspector")
      .map(({ tool, status, result, error }) => ({
        tool,
        status,
        result,
        error,
      }))
  ).toEqual([
    {
      tool: "add_stop",
      status: "succeeded",
      result: { stops: ["Lisbon"] },
      error: undefined,
    },
    {
      tool: "clear_trip",
      status: "succeeded",
      result: "Cleared.",
      error: undefined,
    },
    {
      tool: "clear_trip",
      status: "failed",
      result: undefined,
      error: "The trip has no stops to remove.",
    },
  ]);
});

it("records a call another agent makes on the page as a Run of the Caller webmcp, with its input and the tool's answer", async () => {
  const { page, once, webMcpTools } = await tripHost();
  await once((now) => webMcpTools(now).length === 2);

  await page.evaluate(async () => {
    const { modelContext } = document as unknown as {
      modelContext: {
        getTools(): Promise<{ name: string }[]>;
        executeTool(tool: object, input: object): Promise<unknown>;
      };
    };
    const tool = (await modelContext.getTools()).find(
      ({ name }) => name === "add_stop"
    )!;
    return modelContext.executeTool(tool, { city: "Porto" });
  });

  const after = await once((now) =>
    now.runs.some(({ by, status }) => by === "webmcp" && status === "succeeded")
  );
  expect(after.runs.filter(({ by }) => by === "webmcp")).toMatchObject([
    {
      tool: "add_stop",
      by: "webmcp",
      input: { city: "Porto" },
      status: "succeeded",
      result: { stops: ["Porto"] },
    },
  ]);
});

it("ends a Run of a WebMCP tool failed when the page navigates before the tool answers", async () => {
  const { page, port, once, webMcpTools } = await tripHost();
  await page.evaluate(() =>
    (
      document as unknown as {
        modelContext: { registerTool(tool: object): Promise<void> };
      }
    ).modelContext.registerTool({
      name: "wait_forever",
      description: "Never answers.",
      execute: () => {
        (window as { waiting?: boolean }).waiting = true;
        return new Promise(() => {});
      },
    })
  );
  await once((now) => webMcpTools(now).includes("wait_forever"));

  const running = port.request("runTool", {
    name: "wait_forever",
    input: {},
    by: "inspector",
  }) as Promise<{ error?: string }>;
  await once((now) =>
    now.runs.some(
      ({ tool, status }) => tool === "wait_forever" && status === "running"
    )
  );
  // The log says "running" before the call reaches the page, and Chromium
  // crashes a page that navigates between taking a DevTools call and running
  // its tool (seen on 160), so the reload waits for the tool itself.
  await page.waitForFunction(
    () => (window as { waiting?: boolean }).waiting === true
  );
  await page.reload();

  expect((await running).error).toBe(
    "The page navigated before the tool answered."
  );
  await once((now) => webMcpTools(now).length === 2);
});

it("lists a WebMCP tool named like a Page Object Tool only as the Page Object Tool, which a run of that name reaches", async () => {
  const { page, port, once } = await tripHost();
  await page.evaluate(() =>
    (
      document as unknown as {
        modelContext: { registerTool(tool: object): Promise<void> };
      }
    ).modelContext.registerTool({
      name: "Counter.add",
      description: "The page's own.",
      execute: () => "the page's own",
    })
  );
  // The page's tool has come once add_stop and clear_trip are joined by it
  // in the browser's own list.
  await vi.waitUntil(
    () =>
      page.evaluate(
        async () =>
          (
            await (
              document as unknown as {
                modelContext: { getTools(): Promise<unknown[]> };
              }
            ).modelContext.getTools()
          ).length === 3
      ),
    { timeout: 5000 }
  );

  const now = await once(() => true);
  const ran = (await port.request("runTool", {
    name: "Counter.add",
    input: {},
    by: "inspector",
  })) as { error?: string };
  // The Page Object Tool's own check answers: the page's tool, which takes
  // no id, would have run.
  expect(ran.error).toBe("Input property id is required.");

  expect(
    now.tools
      .filter(({ name }) => name === "Counter.add")
      .map(({ group }) => group)
  ).toEqual(["pageObject"]);
});
