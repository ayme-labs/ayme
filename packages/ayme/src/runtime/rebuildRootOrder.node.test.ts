// A rebuild swapped into a Node Host, over real Playwright Chromium and
// against the built package, as a Session loads and swaps it: whether a Page
// Object Tool takes a Page Object Id agrees with the listing, in whichever
// order the rebuilt file registers its classes. The registry's tests cover
// the other root edits and a candidate that is loaded and refused.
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
  // The Node lane loads what ships, by path, as builtEntries.test.ts reads it.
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

/** One build of src/Board.ts: Board, then Card, registered in `order`. */
function build(cardRooted: boolean, order: "board-first" | "card-first") {
  class Card {
    constructor(readonly page: Page) {}
    get root() {
      return this.page.locator("#card");
    }
    async open() {
      await this.root.getByRole("button").click();
    }
  }
  if (cardRooted) built.ayme({ root: (self: Card) => self.root })(Card);
  else built.ayme()(Card);
  class Board {
    constructor(readonly page: Page) {}
    get card() {
      return new Card(this.page);
    }
  }
  built.ayme()(Board);
  const card = {
    className: "Card",
    file: "src/Board.ts",
    members: [
      {
        memberName: "root",
        kind: "locator" as const,
        access: "getter" as const,
      },
    ],
    tools: [
      {
        methodName: "open",
        toolName: "Card.open",
        description: "Open",
        parameters: [],
      },
    ],
  };
  const board = {
    className: "Board",
    file: "src/Board.ts",
    members: [
      {
        memberName: "card",
        kind: "component" as const,
        access: "getter" as const,
        componentClassName: "Card",
      },
    ],
    tools: [],
    components: [card],
  };
  const registerCard = () =>
    built.registerCompiledPom(Card, { ...card, components: [] });
  if (order === "card-first") registerCard();
  built.registerCompiledPom(Board, board);
  if (order === "board-first") registerCard();
  return Board;
}

async function rebuiltHost(order: "board-first" | "card-first") {
  const page = await browser.newPage();
  onTestFinished(() => page.close());
  await page.setContent(
    '<main><section id="card"><button>Open</button></section></main>'
  );
  const first = build(false, order);
  const ayme = internal.createNodeHost(
    { page, pageObjects: [first] },
    selectors
  );
  onTestFinished(await ayme.start());
  const caller = internal.pageObjectCallerOf(ayme, "ayme-command");
  await caller.listing();
  // The rebuild gives Card a root; the Session swaps it in.
  internal.replacePageObjects(ayme, [first], [build(true, order)]);
  return { ayme, caller };
}

it.each(["board-first", "card-first"] as const)(
  "a rebuild that gives Card a root makes its tools take an id (%s)",
  async (order) => {
    const { ayme, caller } = await rebuiltHost(order);
    const { pageObjectTree } = await caller.listing();
    expect({
      takesId: internal.pageObjectToolTakesId(ayme, "Card.open"),
      pageObjectTree,
    }).toEqual({
      takesId: true,
      pageObjectTree: expect.stringContaining("Card po1"),
    });
  },
  60_000
);
