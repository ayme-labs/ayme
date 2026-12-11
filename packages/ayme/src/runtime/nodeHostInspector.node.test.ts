// A Node Host's Inspector contract in Node, over real Playwright Chromium and
// against the built package, as a Session serves it to its Inspector window:
// what only this seam decides. The window, its Runs and its highlights are
// proved end to end in apps/mcp-fixture's inspectSession.spec.ts.
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { chromium, selectors, type Browser, type Page } from "@playwright/test";
import { afterAll, beforeAll, expect, it, onTestFinished } from "vitest";

import type * as Internal from "../internal";
import type * as Playwright from "../playwright";

const dist = join(dirname(fileURLToPath(import.meta.url)), "../../dist");

let built: typeof Playwright;
let internal: typeof Internal;
let browser: Browser;

beforeAll(async () => {
  // The Node lane loads what ships, by path, as builtEntries.check.test.ts reads it.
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
      { memberName: "root", kind: "locator", access: "getter" },
      { memberName: "output", kind: "locator", access: "getter" },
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
  runs: { tool: string; by: string; status: string; error?: string }[];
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

it("names in each look the element a collection element's call acted on, wherever the Run moved it, and nothing once it is gone", async () => {
  const page = await browser.newPage();
  onTestFinished(() => page.close());
  // A click pins a row to the top; Delete removes it.
  await page.setContent(
    '<!doctype html><title>Errands</title><ul><li tabindex="0">Milk</li><li tabindex="0">Eggs</li><li tabindex="0">Bread</li></ul>' +
      "<script>const list = document.querySelector('ul'); list.onclick = (event) => list.prepend(event.target.closest('li')); list.onkeydown = (event) => event.key === 'Delete' && event.target.closest('li').remove();</script>"
  );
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
  const textOf = (ref: string | undefined) =>
    page.locator(`ayme-ref=${ref}`).textContent();

  await caller.run("Errands.pinSecond", {});
  await caller.run("Errands.removeSecond", {});
  const [pinned, removed] = ayme.runs
    .list()
    .filter(({ tool }) => tool.startsWith("Errands."))
    .map(({ interactions: [step] }) => step!);

  expect(pinned).toMatchObject({ member: "Errands.rows[1]" });
  expect(removed).toMatchObject({ member: "Errands.rows[1]" });
  // Eggs, which the first Run pinned, is on top; Milk, then second, is gone.
  expect(await page.locator("li").allTextContents()).toEqual(["Eggs", "Bread"]);
  const now = await look();
  expect(await textOf(now[pinned!.ref!])).toBe("Eggs");
  expect(now[removed!.ref!]).toBeUndefined();
});
