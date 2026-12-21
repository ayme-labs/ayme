// #1722's two failures, on builds compiled from source and loaded as a
// Session loads them: a rebuild swapped into a Node Host whose Card gains or
// loses a root, in whichever order its file declares Board and Card, and a
// candidate the Session loads and refuses, which must leave the running
// build as it was.
import { expect, it } from "vitest";

import {
  IMPORTS,
  boardSource,
  cardId,
  cardPage,
  cardSource,
  cardTool,
  compiledProject,
  hostOn,
  imported,
  internal,
  useBuilds,
  type PageObjectClass,
} from "../../testing/runtime/compiledBuilds.testSupport";

useBuilds();

const rooted = { takesId: true, listsId: true, requiresId: true };
const rootless = { takesId: false, listsId: false, requiresId: false };

/** Board.ts declaring Board and Card in `order`, Card rooted when
 * `cardRooted`. */
const boardFile = (cardRooted: boolean, order: "board-first" | "card-first") =>
  order === "board-first"
    ? IMPORTS + boardSource() + cardSource(cardRooted)
    : IMPORTS + cardSource(cardRooted) + boardSource();

const ENTRY = 'export { Board } from "./Board.js";\n';

it.each([
  ["board-first", true],
  ["card-first", true],
  ["board-first", false],
  ["card-first", false],
] as const)(
  "a rebuild swapped in makes Card's tool take an id as the rebuild declares its root, at once (%s, root added: %s)",
  async (order, rootAdded) => {
    const project = await compiledProject();
    const build = (cardRooted: boolean) =>
      project
        .build({ "Board.ts": boardFile(cardRooted, order), "entry.ts": ENTRY })
        .then((out) => imported<{ Board: PageObjectClass }>(out))
        .then(({ Board }) => Board);
    const running = await build(!rootAdded);
    const page = await cardPage();
    const host = await hostOn(page, [running]);
    expect(await cardTool(host)).toEqual(rootAdded ? rootless : rooted);

    internal.replacePageObjects(host, [running], [await build(rootAdded)]);

    // Before any read of the page.
    expect(internal.pageObjectToolTakesId(host, "Card.open")).toBe(rootAdded);
    expect(await cardTool(host)).toEqual(rootAdded ? rooted : rootless);
    const id = await cardId(host);
    await host.tools.run("Card.open", (rootAdded ? { id } : {}) as never);
    expect(await page.locator("output").textContent()).toBe("opened");
    if (rootAdded)
      await expect(
        host.tools.run("Card.open", { id: "po99" } as never)
      ).rejects.toThrow(/po99/);
    else
      await expect(
        host.tools.run("Card.open", { id: "po1" } as never)
      ).rejects.toThrow(/id/);
  }
);

it.each([
  ["board-first", true],
  ["card-first", true],
  ["board-first", false],
  ["card-first", false],
] as const)(
  "a candidate loaded and refused leaves the running build's Card tool as it declares Card's root (%s, rooted: %s)",
  async (order, cardRooted) => {
    const project = await compiledProject();
    const build = (cardRoot: boolean) =>
      project
        .build({ "Board.ts": boardFile(cardRoot, order), "entry.ts": ENTRY })
        .then((out) => imported<{ Board: PageObjectClass }>(out))
        .then(({ Board }) => Board);
    const host = await hostOn(await cardPage(), [await build(cardRooted)]);
    expect(await cardTool(host)).toEqual(cardRooted ? rooted : rootless);

    // The Session loads the candidate, then refuses it: no Swap.
    await build(!cardRooted);

    expect(await cardTool(host)).toEqual(cardRooted ? rooted : rootless);
  }
);

/** How a build's Board.ts reaches Card.ts, which registers first. */
const graphs = {
  // Board.ts waits at its top level after Card.ts registered.
  "a top-level await": {
    board: 'import { Card } from "./Card.js";\nawait Promise.resolve();\n',
    card: "",
  },
  // Board.ts imports Card.ts when it runs, not when it is linked.
  "a dynamic import": {
    board: 'const { Card } = await import("./Card.js");\n',
    card: "",
  },
  // Card.ts imports Board.ts back, and Board.ts waits at its top level.
  "an import cycle": {
    board: 'import { Card } from "./Card.js";\nawait Promise.resolve();\n',
    card: 'import "./Board.js";\n',
  },
};

it.each(
  Object.keys(graphs).flatMap((graph) =>
    [true, false].map((cardRooted) => [graph, cardRooted] as const)
  ) as [keyof typeof graphs, boolean][]
)(
  "a candidate loaded and refused leaves the running build's Card tool as it declares Card's root, Board.ts reaching Card.ts through %s (rooted: %s)",
  async (graph, cardRooted) => {
    const project = await compiledProject();
    const build = (cardRoot: boolean) =>
      project
        .build({
          "Card.ts": IMPORTS + graphs[graph].card + cardSource(cardRoot),
          "Board.ts": IMPORTS + graphs[graph].board + boardSource(),
          "entry.ts": ENTRY,
        })
        .then((out) => imported<{ Board: PageObjectClass }>(out))
        .then(({ Board }) => Board);
    const host = await hostOn(await cardPage(), [await build(cardRooted)]);
    expect(await cardTool(host)).toEqual(cardRooted ? rooted : rootless);

    // The Session loads the candidate, then refuses it: no Swap.
    await build(!cardRooted);

    expect(await cardTool(host)).toEqual(cardRooted ? rooted : rootless);
  }
);
