import type { Locator, Page } from "@playwright/test";
import { createRequire } from "node:module";
import { expect, it, onTestFinished, vi } from "vitest";

import {
  observePageObjects,
  type PageObjectConstructor,
  type PomManifest,
} from "../../internal";
import { rooted } from "../../../testing/pomRoot.testSupport";
import {
  action,
  compiled,
  hostOn,
  idInTree,
  lookAtPage,
  pageObjectTree,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// Reading a Locator collection's items resolves the collection once, not
// once per item (#1021), and still reads a collection that changes meanwhile.

useChromium();

/** Called with each row's root the first time its name is read. */
let onFirstNameRead: ((page: Page) => Promise<void>) | undefined;

/** The name of each row and card a call acted on. */
const opened: (string | null)[] = [];
const open = (root: Locator) => async () => {
  opened.push(await root.locator("span").textContent());
};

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
        open: open(root),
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
const projectsManifest: PomManifest = {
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
      tools: [action("ProjectRow.open")],
    },
  ],
};
compiled(ProjectsPage, projectsManifest);

const row = (name: string) =>
  `<li><span>${name}</span><button>Move up</button></li>`;

const projectList = (count: number) =>
  `<h1>Projects</h1><ul aria-label="Projects">${Array.from(
    { length: count },
    (_, index) => row(`Project ${index}`)
  ).join("")}</ul>`;

/** The same rows, each made again by the calls that find it on every read. */
class FreshProjectsPage {
  constructor(readonly page: Page) {}
  async rows() {
    const row = (index: number) =>
      this.page
        .locator("li", undefined)
        .filter({
          hasText: /Project/,
          has: this.page.locator("span"),
          // Playwright's types take no null, but a Page Object in JavaScript may pass one, and Playwright reads it as left out.
          hasNotText: null as unknown as undefined,
        })
        .nth(index);
    return Array.from(
      { length: await this.page.locator("li").count() },
      (_, index) =>
        rooted(row(index), {
          get moveUp() {
            return row(index).getByRole("button");
          },
          get name() {
            return row(index).locator("span");
          },
          open: async () => {},
        })
    );
  }
}
compiled(FreshProjectsPage, {
  ...projectsManifest,
  className: "FreshProjectsPage",
});

async function projects(
  count: number,
  model: PageObjectConstructor = ProjectsPage
) {
  const page = await pageShowing(projectList(count));
  const ayme = await hostOn(page, [model]);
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
            rooted(card, { button: card.getByRole("button"), open: open(card) })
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
        { memberName: "button", kind: "locator", access: "field" },
      ],
      tools: [action("Card.open")],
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

/** Rows whose optional child Page Object is on none of them. */
class BadgePage {
  constructor(readonly page: Page) {}
  async rows() {
    return (await this.page.getByRole("listitem").all()).map((root) =>
      rooted(root, { badge: rooted(root.locator(".badge"), {}) })
    );
  }
}
compiled(BadgePage, {
  className: "BadgePage",
  tools: [],
  members: [
    {
      memberName: "rows",
      kind: "component",
      access: "method",
      componentClassName: "BadgeRow",
      collection: true,
    },
  ],
  components: [
    {
      className: "BadgeRow",
      members: [
        { memberName: "root", kind: "locator", access: "field" },
        {
          memberName: "badge",
          kind: "component",
          access: "field",
          componentClassName: "Badge",
          collection: false,
        },
      ],
      tools: [],
    },
    {
      className: "Badge",
      members: [{ memberName: "root", kind: "locator", access: "field" }],
      tools: [],
    },
  ],
});

async function badges(count: number) {
  const page = await pageShowing(projectList(count));
  const ayme = await hostOn(page, [BadgePage]);
  await observePageObjects(ayme);
  return { page, ayme };
}

/**
 * How many elements the page's `querySelectorAll` calls return during
 * `work`, such as reading the Page Objects again: the selector work, which
 * grows with it.
 */
async function selectorWork(
  { page, ayme }: Awaited<ReturnType<typeof projects>>,
  work: (ayme: NodeHost) => Promise<unknown> = observePageObjects
): Promise<number> {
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
  await work(ayme);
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
  [
    "rows whose Locators are made afresh on every read",
    (count: number) => projects(count, FreshProjectsPage),
  ],
  ["cards in each column of a board", board],
  ["table rows that read two cells by place", table],
  ["rows without their optional child", badges],
])("reads twice the %s with about twice the selector work", async (_, show) => {
  const twelve = await selectorWork(await show(12));
  const twentyFour = await selectorWork(await show(24));

  // Linear growth is 2×; resolving the collection again for each item made it 3.8×.
  expect(twentyFour / twelve).toBeLessThan(2.5);
});

it.each([
  ["Page Object Tree", pageObjectTree],
  ["Inspector's targets", lookAtPage],
])(
  "reads the %s of twice the rows with about twice the selector work",
  async (_, read) => {
    const twelve = await selectorWork(await projects(12), read);
    const twentyFour = await selectorWork(await projects(24), read);

    expect(twentyFour / twelve).toBeLessThan(2.5);
  }
);

it("calls a tool on the last of many rows with about the selector work of the first", async () => {
  const shown = await projects(24);
  const callOn = async (index: number) => {
    const id = await idInTree(shown.ayme, "ProjectRow", index);
    return selectorWork(shown, (ayme) =>
      ayme.tools.run("ProjectRow.open", { id, args: {} })
    );
  };
  const first = await callOn(0);
  const last = await callOn(23);

  // Resolving the collection for each row asked made it 2×.
  expect(last / first).toBeLessThan(1.5);
});

/**
 * Calls `tool` on `id` while `changes` change the page: each before or after
 * the call asks for the nth time whether a row is the one `id` names.
 */
async function callAsPageChanges(
  { page, ayme }: Awaited<ReturnType<typeof projects>>,
  tool: string,
  id: string,
  changes: { before?: number; after?: number; change: string }[]
): Promise<void> {
  const locators = Object.getPrototypeOf(page.locator("li")) as Locator;
  const evaluateAll = locators.evaluateAll;
  let asked = 0;
  const make = async (at: "before" | "after", ask: number) => {
    for (const each of changes)
      if (each[at] === ask) await page.evaluate(each.change);
  };
  const spy = vi
    .spyOn(locators, "evaluateAll")
    .mockImplementation(async function (this: Locator, ...args) {
      if ((args[1] as { name?: string }).name !== "names")
        return evaluateAll.apply(this, args as never);
      const ask = ++asked;
      await make("before", ask);
      const answer = await evaluateAll.apply(this, args as never);
      await make("after", ask);
      return answer;
    } as typeof evaluateAll);
  opened.length = 0;
  try {
    await ayme.tools.run(tool, { id, args: {} });
  } finally {
    spy.mockRestore();
  }
  // The page did change while the call looked for its row.
  expect(asked).toBeGreaterThan(1);
}

const list = 'document.querySelector("ul")';
const added = `${list}.insertAdjacentHTML("afterbegin", ${JSON.stringify(row("New"))})`;

it.each([
  ["a row is added above it", [{ before: 1, change: added }]],
  [
    "a row stands above it for a moment",
    [
      { before: 1, change: added },
      { after: 2, change: `${list}.firstElementChild.remove()` },
    ],
  ],
  [
    "it moves to the top",
    [{ before: 1, change: `${list}.prepend(${list}.children[2])` }],
  ],
])(
  "acts on the row its id names though %s while the call looks for it",
  async (_, changes) => {
    const shown = await projects(5);
    const id = await idInTree(shown.ayme, "ProjectRow", 2);

    await callAsPageChanges(shown, "ProjectRow.open", id, changes);

    expect(opened).toEqual(["Project 2"]);
  }
);

it("acts on the card its id names though the columns swap while the call looks for it", async () => {
  const page = await pageShowing(
    ["A", "B"]
      .map((column) => `<ul>${row(`${column}0`)}${row(`${column}1`)}</ul>`)
      .join("")
  );
  const ayme = await hostOn(page, [BoardPage]);
  await observePageObjects(ayme);
  const id = await idInTree(ayme, "Card", 1);

  await callAsPageChanges({ page, ayme }, "Card.open", id, [
    { before: 1, change: `${list}.before(${list}.nextElementSibling)` },
  ]);

  expect(opened).toEqual(["A1"]);
});

it("refuses a call whose row is replaced by one that looks the same while the call looks for it", async () => {
  const shown = await projects(5);
  const id = await idInTree(shown.ayme, "ProjectRow", 2);
  const old = `${list}.children[2]`;

  await expect(
    callAsPageChanges(shown, "ProjectRow.open", id, [
      { before: 1, change: `${old}.replaceWith(${old}.cloneNode(true))` },
    ])
  ).rejects.toThrow(id);
  expect(opened).toEqual([]);
});

it("reads every row again after the collection changed, as no pin outlives its read", async () => {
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
