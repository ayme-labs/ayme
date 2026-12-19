import type { Locator, Page } from "@playwright/test";
import { expect, it } from "vitest";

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

async function projects(count: number) {
  const page = await pageShowing(
    `<h1>Projects</h1><ul aria-label="Projects">${Array.from(
      { length: count },
      (_, index) => row(`Project ${index}`)
    ).join("")}</ul>`
  );
  const ayme = await hostOn(page, [ProjectsPage]);
  await observePageObjects(ayme);
  return { page, ayme };
}

/**
 * How many elements the page's `querySelectorAll` calls return while the
 * Page Objects are read again: the selector work, which grows with it.
 */
async function selectorWork(count: number): Promise<number> {
  const { page, ayme } = await projects(count);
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

const names = (tree: string) =>
  [...tree.matchAll(/name: text: (.+)/g)].map(([, name]) => name);

it("reads twice the rows with about twice the selector work", async () => {
  const [twelve, twentyFour] = [await selectorWork(12), await selectorWork(24)];

  // Linear growth is 2×; resolving the collection again for each row made it 3.8×.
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
