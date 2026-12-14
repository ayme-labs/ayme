// A rebuild swapped into a Node Host, over real Playwright Chromium and
// against the built package, as a Session loads and swaps it: whether a Page
// Object Tool takes a Page Object Id agrees with the listing, in whichever
// order the rebuilt file registers its classes, and whatever a candidate the
// Session loads and refuses declares. The registry's tests cover the other
// root edits.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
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
        collection: false,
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

/** How a build's Board.ts reaches Card.ts, which registers first. */
const graphs = {
  // Board.ts waits at its top level after Card.ts registered.
  "a top-level await": {
    board:
      'import { Card } from "./card.mjs";\nawait new Promise((done) => setTimeout(done));',
    card: "",
  },
  // Board.ts imports Card.ts when it runs, not when it is linked.
  "a dynamic import": {
    board: 'const { Card } = await import("./card.mjs");',
    card: "",
  },
  // Card.ts imports Board.ts back, and Board.ts waits at its top level.
  "an import cycle": {
    board:
      'import { Card } from "./card.mjs";\nawait new Promise((done) => setTimeout(done));',
    card: 'import "./board.mjs";',
  },
};

/** Writes one build of Board.ts and Card.ts as modules that import the
 * built package, as a Session's bundle does, and loads it as a Session
 * does. */
async function loadBuild(
  graph: keyof typeof graphs,
  cardRooted: boolean
): Promise<new (page: Page) => object> {
  const dir = await mkdtemp(join(tmpdir(), "ayme-rebuild-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const internalUrl = JSON.stringify(
    pathToFileURL(join(dist, "internal.mjs")).href
  );
  const playwrightUrl = JSON.stringify(
    pathToFileURL(join(dist, "playwright.mjs")).href
  );
  const card = {
    className: "Card",
    file: "src/Card.ts",
    members: [{ memberName: "root", kind: "locator", access: "getter" }],
    tools: [
      {
        methodName: "open",
        toolName: "Card.open",
        description: "Open",
        parameters: [],
      },
    ],
    components: [],
  };
  const board = {
    className: "Board",
    file: "src/Board.ts",
    members: [
      {
        memberName: "card",
        kind: "component",
        access: "getter",
        componentClassName: "Card",
      },
    ],
    tools: [],
    components: [card],
  };
  const imports = `import { ayme } from ${playwrightUrl};\nimport { registerCompiledPom } from ${internalUrl};`;
  await writeFile(
    join(dir, "card.mjs"),
    `${imports}
${graphs[graph].card}
export class Card {
  constructor(page) { this.page = page; }
  get root() { return this.page.locator("#card"); }
  async open() { await this.root.getByRole("button").click(); }
}
ayme(${cardRooted ? "{ root: (self) => self.root }" : ""})(Card);
registerCompiledPom(Card, ${JSON.stringify(card)});
`
  );
  await writeFile(
    join(dir, "board.mjs"),
    `${imports}
${graphs[graph].board}
export class Board {
  constructor(page) { this.page = page; }
  get card() { return new Card(this.page); }
}
ayme()(Board);
registerCompiledPom(Board, ${JSON.stringify(board)});
`
  );
  await writeFile(
    join(dir, "entry.mjs"),
    'export { Board } from "./board.mjs";\n'
  );
  const entry = pathToFileURL(join(dir, "entry.mjs")).href;
  const loaded = (await internal.loadingPageObjects(
    // eslint-disable-next-line no-restricted-syntax
    () => import(entry)
  )) as { Board: new (page: Page) => object };
  return loaded.Board;
}

it.each(
  Object.keys(graphs).flatMap((graph) =>
    [true, false].map((rooted) => [graph as keyof typeof graphs, rooted])
  ) as [keyof typeof graphs, boolean][]
)(
  "keeps the running build's tools as it declares Card's root once a candidate is loaded and refused (%s, rooted: %s)",
  async (graph, rooted) => {
    const page = await browser.newPage();
    onTestFinished(() => page.close());
    await page.setContent(
      '<main><section id="card"><button>Open</button></section></main>'
    );
    const running = await loadBuild(graph, rooted);
    const ayme = internal.createNodeHost(
      { page, pageObjects: [running] },
      selectors
    );
    onTestFinished(await ayme.start());
    const caller = internal.pageObjectCallerOf(ayme, "ayme-command");
    await caller.listing();

    // The Session loads the candidate, then refuses it: no Swap.
    await loadBuild(graph, !rooted);

    const { pageObjectTree } = await caller.listing();
    expect({
      takesId: internal.pageObjectToolTakesId(ayme, "Card.open"),
      listsId: pageObjectTree.includes("Card po1"),
    }).toEqual({ takesId: rooted, listsId: rooted });
  },
  60_000
);
