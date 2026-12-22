import type { Locator, Page } from "@playwright/test";
import { createRequire } from "node:module";
import { expect, it, onTestFinished } from "vitest";

import { observePageObjects } from "../../internal";
import { rooted } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageObjectTree,
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";

// Reading a Locator collection's items resolves the collection once, not
// once per item (#1021), and still reads a collection that changes meanwhile.

useChromium();

/** Called with each row's root the first time its name is read. */
let onFirstNameRead: ((page: Page) => Promise<void>) | undefined;

class ProjectsPage {
  constructor(readonly page: Page) {}
  async rows() {
    const rows = await this.page
      .getByRole("list", { name: "Projects" })
      .locator(":scope > li")
      .all();
    const page = this.page;
    return rows.map((root: Locator) =>
      rooted(root, {
        moveUp: root.getByRole("button"),
        get name() {
          const read = onFirstNameRead;
          onFirstNameRead = undefined;
          return (read?.(page) ?? Promise.resolve()).then(() =>
            root.locator("span")
          );
        },
      })
    );
  }
}
compiled(ProjectsPage, {
  className: "ProjectsPage",
  tools: [],
  members: [
    {
      memberName: "rows",
      kind: "component",
      access: "method",
      componentClassName: "ProjectRow",
      collection: true,
    },
  ],
  components: [
    {
      className: "ProjectRow",
      members: [
        { memberName: "root", kind: "locator", access: "field" },
        { memberName: "moveUp", kind: "locator", access: "field" },
        { memberName: "name", kind: "locator", access: "getter" },
      ],
      tools: [],
    },
  ],
});

const row = (name: string) =>
  `<li><span>${name}</span><button>Move up</button></li>`;

const projectList = (count: number) =>
  `<h1>Projects</h1><ul aria-label="Projects">${Array.from(
    { length: count },
    (_, index) => row(`Project ${index}`)
  ).join("")}</ul>`;

async function projects(count: number) {
  const page = await pageShowing(projectList(count));
  const ayme = await hostOn(page, [ProjectsPage]);
  await observePageObjects(ayme);
  return { page, ayme };
}

/** Columns that each hold a collection of cards of their own. */
class BoardPage {
  constructor(readonly page: Page) {}
  async columns() {
    return (await this.page.getByRole("list").all()).map((root) =>
      rooted(root, {
        cards: async () =>
          (await root.getByRole("listitem").all()).map((card) =>
            rooted(card, { open: card.getByRole("button") })
          ),
      })
    );
  }
}
compiled(BoardPage, {
  className: "BoardPage",
  tools: [],
  members: [
    {
      memberName: "columns",
      kind: "component",
      access: "method",
      componentClassName: "Column",
      collection: true,
    },
  ],
  components: [
    {
      className: "Column",
      members: [
        { memberName: "root", kind: "locator", access: "field" },
        {
          memberName: "cards",
          kind: "component",
          access: "method",
          componentClassName: "Card",
          collection: true,
        },
      ],
      tools: [],
    },
    {
      className: "Card",
      members: [
        { memberName: "root", kind: "locator", access: "field" },
        { memberName: "open", kind: "locator", access: "field" },
      ],
      tools: [],
    },
  ],
});

/** A board of two columns with `count` cards each. */
async function board(count: number) {
  const page = await pageShowing(
    `<ul>${row("Card").repeat(count)}</ul>`.repeat(2)
  );
  const ayme = await hostOn(page, [BoardPage]);
  await observePageObjects(ayme);
  return { page, ayme };
}

/** Rows that each read two cells by their place, a collection of their own. */
class TablePage {
  constructor(readonly page: Page) {}
  async rows() {
    return (await this.page.getByRole("row").all()).map((root) =>
      rooted(root, {
        name: root.locator("td").nth(0),
        status: root.locator("td").nth(1),
      })
    );
  }
}
compiled(TablePage, {
  className: "TablePage",
  tools: [],
  members: [
    {
      memberName: "rows",
      kind: "component",
      access: "method",
      componentClassName: "TableRow",
      collection: true,
    },
  ],
  components: [
    {
      className: "TableRow",
      members: [
        { memberName: "root", kind: "locator", access: "field" },
        { memberName: "name", kind: "locator", access: "field" },
        { memberName: "status", kind: "locator", access: "field" },
      ],
      tools: [],
    },
  ],
});

async function table(count: number) {
  const page = await pageShowing(
    `<table>${"<tr><td>Name</td><td>Done</td></tr>".repeat(count)}</table>`
  );
  const ayme = await hostOn(page, [TablePage]);
  await observePageObjects(ayme);
  return { page, ayme };
}

/**
 * How many elements the page's `querySelectorAll` calls return while the
 * Page Objects are read again: the selector work, which grows with it.
 */
async function selectorWork({
  page,
  ayme,
}: Awaited<ReturnType<typeof projects>>): Promise<number> {
  await page.evaluate(() => {
    const found = { elements: 0 };
    for (const prototype of [
      Document.prototype,
      Element.prototype,
      DocumentFragment.prototype,
    ]) {
      const querySelectorAll = prototype.querySelectorAll;
      prototype.querySelectorAll = function (
        this: ParentNode,
        selectors: string
      ) {
        const elements = querySelectorAll.call(this, selectors);
        found.elements += elements.length;
        return elements;
      } as typeof querySelectorAll;
    }
    (window as { found?: typeof found }).found = found;
  });
  await observePageObjects(ayme);
  return page.evaluate(
    () => (window as { found?: { elements: number } }).found!.elements
  );
}

/** Playwright loaded a second time, as a project with two installs of it has it. */
function anotherPlaywright(): typeof import("@playwright/test") {
  const require = createRequire(import.meta.url);
  const loaded = { ...require.cache };
  for (const file of Object.keys(loaded))
    if (/[\\/]playwright(-core)?[\\/]/.test(file)) delete require.cache[file];
  try {
    return require("playwright");
  } finally {
    Object.assign(require.cache, loaded);
  }
}

const names = (tree: string) =>
  [...tree.matchAll(/name: text: (.+)/g)].map(([, name]) => name);

it.each([
  ["rows", projects],
  ["cards in each column of a board", board],
  ["table rows that read two cells by place", table],
])("reads twice the %s with about twice the selector work", async (_, show) => {
  const twelve = await selectorWork(await show(12));
  const twentyFour = await selectorWork(await show(24));

  // Linear growth is 2×; resolving the collection again for each item made it 3.8×.
  expect(twentyFour / twelve).toBeLessThan(2.5);
});

it("reads every row of a collection that changes while a row is read", async () => {
  const { page, ayme } = await projects(3);
  onFirstNameRead = (page) =>
    page
      .getByRole("list")
      .evaluate(
        (list, row) => list.insertAdjacentHTML("afterbegin", row),
        row("New")
      );

  await page
    .getByRole("list")
    .evaluate(
      (list, row) => list.insertAdjacentHTML("beforeend", row),
      row("Project 3")
    );
  await observePageObjects(ayme);

  expect(names(await pageObjectTree(ayme))).toEqual([
    "New",
    "Project 0",
    "Project 1",
    "Project 2",
    "Project 3",
  ]);
});

it("reads every row of a Page from another copy of Playwright, which has no ayme-ref engine", async () => {
  const browser = await anotherPlaywright().chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(projectList(3));
  // The host registers the engine with this copy's `selectors`.
  const ayme = await hostOn(page, [ProjectsPage]);
  await observePageObjects(ayme);

  expect(names(await pageObjectTree(ayme))).toEqual([
    "Project 0",
    "Project 1",
    "Project 2",
  ]);
});
