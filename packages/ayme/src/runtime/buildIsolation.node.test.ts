// Which build's root declarations a Node Host reads when builds load beside
// each other, on builds compiled from source: each loaded as a Session loads
// its bundle, with a registration of its own, or, without a Session, with
// the shared one. Every wait is a signal a source gives once it got there.
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { expect, it } from "vitest";

import {
  IMPORTS,
  boardSource,
  cardPage,
  cardSource,
  cardTool,
  compiledProject,
  give,
  hostOn,
  imported,
  internal,
  signalled,
  tell,
  useBuilds,
  type PageObjectClass,
  waitFor,
} from "../../testing/compiledBuilds.testSupport";

useBuilds();

const rooted = { takesId: true, listsId: true, requiresId: true };
const rootless = { takesId: false, listsId: false, requiresId: false };

const boardOf = (build: string) =>
  imported<{ Board: PageObjectClass }>(build).then(({ Board }) => Board);

it("1a: a running build's lazy import of its rooted Card, while a rootless candidate waits, leaves the candidate rootless once swapped in, and the running build rooted until then", async () => {
  const project = await compiledProject();
  // The running build's Board reaches Card, whose module its entry imports
  // for the first time when the test asks, as an action that runs would.
  const running = await project.build({
    "Card.ts": IMPORTS + cardSource(true),
    "Board.ts": `${IMPORTS}import type { Card } from "./Card.js";
export const loaded: { Card?: typeof Card } = {};
@ayme
export class Board {
  constructor(private readonly page: Page) {}

  @ayme.child
  get card(): Card {
    return new loaded.Card!(this.page);
  }
}
`,
    "entry.ts": `import { loaded } from "./Board.js";
export { Board } from "./Board.js";
export const later = async () => {
  loaded.Card = (await import("./Card.js")).Card;
};
`,
  });
  const runningEntry = await imported<{
    Board: PageObjectClass;
    later: () => Promise<void>;
  }>(running);
  const host = await hostOn(await cardPage(), [runningEntry.Board]);
  const candidate = project.build({
    "Card.ts": IMPORTS + cardSource(false),
    "Board.ts": `${IMPORTS}import { Card } from "./Card.js";
${tell("candidate's Card registered")}
${waitFor("candidate")}
${boardSource()}`,
    "entry.ts": 'export { Board } from "./Board.js";\n',
  });
  const loading = candidate.then(boardOf);
  await signalled("candidate's Card registered");

  await runningEntry.later();
  // A read of the page, which finds Card there now.
  await host.tools.run("page_objects", {});
  const beforeSwap = await cardTool(host);
  give("candidate");
  internal.replacePageObjects(host, [runningEntry.Board], [await loading]);

  expect([beforeSwap, await cardTool(host)]).toEqual([rooted, rootless]);
});

/** A candidate whose entry fails while its rooted Card.ts waits for the
 * test, and the next build, rootless, whose Board registers after the test
 * lets the waiting Card go on when `boardLast`, and before otherwise. */
async function failedThenNext(boardLast: boolean) {
  const project = await compiledProject();
  const failed = await project.build({
    "Card.ts": IMPORTS + waitFor("slow") + cardSource(true),
    "entry.ts": `import("./Card.js").then(() => {
  ${tell("slow Card registered")}
});
await Promise.all([import("./Card.js"), Promise.reject(new Error("The candidate failed."))]);
`,
  });
  await expect(imported(failed)).rejects.toThrow("The candidate failed.");
  const next = await project.build({
    "Card.ts": IMPORTS + cardSource(false),
    "Board.ts": `${IMPORTS}import { Card } from "./Card.js";
${tell("next Card registered")}
${boardLast ? waitFor("next") : ""}
${boardSource()}`,
    "entry.ts": `export { Board } from "./Board.js";
${boardLast ? "" : `${tell("next Board registered")}\n${waitFor("next")}`}
`,
  });
  const loading = boardOf(next);
  await signalled(boardLast ? "next Card registered" : "next Board registered");
  give("slow");
  await signalled("slow Card registered");
  give("next");
  const host = await hostOn(await cardPage(), [await loading]);
  const first = await cardTool(host);
  // Another read of the page.
  await host.tools.run("page_objects", {});
  return [first, await cardTool(host)];
}

it("1b: a failed candidate's import that registers a rooted Card before the next build's Board registers leaves that build rootless", async () => {
  expect(await failedThenNext(true)).toEqual([rootless, rootless]);
});

it("1b′: a failed candidate's import that registers a rooted Card after the next build's Board registered leaves that build rootless", async () => {
  expect(await failedThenNext(false)).toEqual([rootless, rootless]);
});

it("2: a rebuild that reuses an installed package's cached rooted Card keeps its ids once a candidate that builds Card from the package's edited source is refused, and once the package changes under the same URL", async () => {
  const project = await compiledProject();
  await project.installPackage("shelf", {
    "Card.ts": IMPORTS + cardSource(true),
  });
  const fromPackage = `${IMPORTS}import { Card } from "shelf/Card.js";\n${boardSource()}`;
  const ENTRY = 'export { Board } from "./Board.js";\n';
  const first = await boardOf(
    await project.build({ "Board.ts": fromPackage, "entry.ts": ENTRY })
  );
  const host = await hostOn(await cardPage(), [first]);
  const rebuilt = await boardOf(
    await project.build({ "Board.ts": fromPackage, "entry.ts": ENTRY })
  );
  internal.replacePageObjects(host, [first], [rebuilt]);
  const swapped = await cardTool(host);

  // The candidate compiles the package's source, edited to drop the root,
  // as a workspace package switched from its build to its source: the same
  // file, so the same class to ayme.
  await writeFile(
    join(project.dir, "vendor/shelf/src/Card.ts"),
    IMPORTS + cardSource(false)
  );
  await project.build({
    "Board.ts": `${IMPORTS}import { Card } from "../vendor/shelf/src/Card.js";\n${boardSource()}`,
    "entry.ts": ENTRY,
  });
  const refused = await cardTool(host);
  await project.installPackage("shelf", {
    "Card.ts": IMPORTS + cardSource(false),
  });
  const again = await boardOf(
    await project.build({ "Board.ts": fromPackage, "entry.ts": ENTRY })
  );
  internal.replacePageObjects(host, [rebuilt], [again]);

  expect([swapped, refused, await cardTool(host)]).toEqual([
    rooted,
    rooted,
    rooted,
  ]);
});

/** Two builds of Card.ts and Board.ts loaded without a Session, rooted and
 * then rootless, and a module that imports them in `order`, whose `Board`
 * export is the build's named by `exported`. */
async function sharedBuilds(order: string[], exported: "one" | "two") {
  const project = await compiledProject();
  const build = (cardRooted: boolean) =>
    project.build(
      {
        "Card.ts": IMPORTS + cardSource(cardRooted),
        "Board.ts": `${IMPORTS}import { Card } from "./Card.js";\n${boardSource()}`,
      },
      { shared: true }
    );
  const builds = { one: await build(true), two: await build(false) };
  const url = (spec: string) => {
    const [which, file] = spec.split(":") as ["one" | "two", string];
    return JSON.stringify(pathToFileURL(join(builds[which], file)).href);
  };
  const imports = order
    .map((spec) =>
      spec === `${exported}:Board.js`
        ? `export { Board } from ${url(spec)};`
        : `import ${url(spec)};`
    )
    .join("\n");
  const entry = await project.build({ "both.ts": imports }, { shared: true });
  const Board = (await imported<{ Board: PageObjectClass }>(entry, "both.js"))
    .Board;
  return cardTool(await hostOn(await cardPage(), [Board]));
}

// Known limit: without a Session, builds share one table, and the second Card registers before the first Board is read; a test runner loads one build per process.
it.fails(
  "3a: without a Session, two builds evaluated as Card1, Card2, Board1, Board2 leave the first build rooted",
  async () => {
    expect(
      await sharedBuilds(
        ["one:Card.js", "two:Card.js", "one:Board.js", "two:Board.js"],
        "one"
      )
    ).toEqual(rooted);
  }
);

it("3a′: without a Session, two builds evaluated as Card1, Card2, Board1, Board2 leave the second build rootless", async () => {
  expect(
    await sharedBuilds(
      ["one:Card.js", "two:Card.js", "one:Board.js", "two:Board.js"],
      "two"
    )
  ).toEqual(rootless);
});

it("3b: without a Session, an old rooted Card and then a new file that declares Board above Card leave the new build rootless", async () => {
  const project = await compiledProject();
  // The file before Board was added to it.
  const old = await project.build(
    { "Board.ts": IMPORTS + cardSource(true) },
    { shared: true }
  );
  const fresh = await project.build(
    { "Board.ts": IMPORTS + boardSource() + cardSource(false) },
    { shared: true }
  );
  const both = await project.build(
    {
      "both.ts": `import ${JSON.stringify(pathToFileURL(join(old, "Board.js")).href)};
export { Board } from ${JSON.stringify(pathToFileURL(join(fresh, "Board.js")).href)};
`,
    },
    { shared: true }
  );
  const Board = (await imported<{ Board: PageObjectClass }>(both, "both.js"))
    .Board;

  expect(await cardTool(await hostOn(await cardPage(), [Board]))).toEqual(
    rootless
  );
});
