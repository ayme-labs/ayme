import { selectors, type Locator, type Page } from "@playwright/test";
import { createRequire } from "node:module";
import { expect, it, onTestFinished } from "vitest";

import { ayme as decorators } from "../domain";
import { observePageObjects, type PomManifest } from "../../internal";
import { RootedComponent } from "../../../testing/pomRoot.testSupport";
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
import { inPage, registerAymeRef } from "../../in-page";
import { instrumentedPage } from "../../runs/infrastructure";
import { inPageDriver } from "./inPageDriver";

// The Page Object Tree and the target list resolve a Locator collection once,
// not once per item (#1021), and a call never reads through that.

useChromium();

/** The name of each row a call opened. */
const opened: (string | null)[] = [];

/** Called when a row's `available` was asked and before it answers. */
let onAvailable: (() => Promise<void>) | undefined;

class ProjectRow extends RootedComponent {
  readonly moveUp = this.root.getByRole("button");
  readonly name = this.root.locator("span");
  async open() {
    opened.push(await this.name.textContent());
  }
}
decorators.action({
  available: async (self: ProjectRow) => {
    const locked = (await self.root.getAttribute("class")) === "locked";
    await onAvailable?.();
    return locked ? "It is locked" : true;
  },
} as never)(
  ProjectRow.prototype as never,
  "open" as never,
  Object.getOwnPropertyDescriptor(ProjectRow.prototype, "open") as never
);

class ProjectsPage {
  constructor(readonly page: Page) {}
  async rows() {
    return (await this.page.locator("li").all()).map(
      (root) => new ProjectRow(root)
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
        { memberName: "name", kind: "locator", access: "field" },
      ],
      tools: [action("ProjectRow.open")],
    },
  ],
} satisfies PomManifest);

const row = (name: string) =>
  `<li><span>${name}</span><button>Move up</button></li>`;
const projectList = (count: number) =>
  `<ul>${Array.from({ length: count }, (_, at) => row(`Project ${at}`)).join("")}</ul>`;

async function projects(count: number) {
  const page = await pageShowing(projectList(count));
  const ayme = await hostOn(page, [ProjectsPage]);
  await observePageObjects(ayme);
  return { page, ayme };
}

const names = (tree: string) =>
  [...tree.matchAll(/name: text: (.+)/g)].map(([, name]) => name);

/** How many elements the page's `querySelectorAll` calls return during `work`. */
async function selectorWork(
  page: Page,
  work: () => Promise<unknown>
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
  await work();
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

const each = (count: number) => Array.from({ length: count }, (_, at) => at);

it.each<
  [string, (count: number) => string, (page: Page, at: number) => Locator[]]
>([
  [
    "rows whose Locators are made afresh for each member",
    projectList,
    (page, at) => {
      const row = () =>
        page
          .locator("li", undefined)
          .filter({
            hasText: /Project/,
            has: page.locator("span"),
            // Playwright's types take no null, but a Page Object in JavaScript may pass one, and Playwright reads it as left out.
            hasNotText: null as unknown as undefined,
          })
          .nth(at);
      return [row().getByRole("button"), row().locator("span")];
    },
  ],
  [
    "cards in each column of a board",
    (count) => projectList(count).repeat(2),
    (page, at) =>
      [0, 1].map((column) =>
        page
          .getByRole("list")
          .nth(column)
          .getByRole("listitem")
          .nth(at)
          .getByRole("button")
      ),
  ],
  [
    "table rows that read two cells by place",
    (count) =>
      `<table>${"<tr><td>Name</td><td>Done</td></tr>".repeat(count)}</table>`,
    (page, at) =>
      [0, 1].map((cell) =>
        page.getByRole("row").nth(at).locator("td").nth(cell)
      ),
  ],
  [
    "rows without their optional child",
    projectList,
    (page, at) => [page.getByRole("listitem").nth(at).locator(".badge")],
  ],
])(
  "resolves twice the %s with about twice the selector work",
  async (_, html, membersOf) => {
    await registerAymeRef(selectors);
    const workOf = async (count: number) => {
      const page = await pageShowing(html(count));
      const reading = inPageDriver(() => inPage(page)).reading();
      const wrapped = instrumentedPage(page, undefined);
      const members = each(count).flatMap((at) => membersOf(wrapped, at));
      return selectorWork(page, () =>
        Promise.all(members.map((member) => reading.refs(member)))
      );
    };

    // Linear growth is 2×; resolving the collection again for each item makes it 4×.
    expect((await workOf(24)) / (await workOf(12))).toBeLessThan(2.5);
  }
);

it.each<[string, number, (ayme: NodeHost) => Promise<unknown>]>([
  ["Page Object Tree", 2, pageObjectTree],
  ["Inspector's targets", 1, lookAtPage],
])(
  "reads the %s of twice the rows with about twice the selector work, beside the %i probe runs it waits for",
  async (_, probeRuns, read) => {
    const workOf = async (count: number) => {
      const { page, ayme } = await projects(count);
      const probeRun = await selectorWork(page, () => observePageObjects(ayme));
      return (
        (await selectorWork(page, () => read(ayme))) - probeRuns * probeRun
      );
    };

    expect((await workOf(24)) / (await workOf(12))).toBeLessThan(2.5);
  }
);

it("reads every row again after the collection changed, as no pin outlives its read", async () => {
  const { page, ayme } = await projects(3);
  expect(names(await pageObjectTree(ayme))).toHaveLength(3);

  await page
    .locator("ul")
    .evaluate(
      (list, row) => list.insertAdjacentHTML("afterbegin", row),
      row("New")
    );

  expect(names(await pageObjectTree(ayme))).toEqual([
    "New",
    "Project 0",
    "Project 1",
    "Project 2",
  ]);
});

it("runs no action a row says is unavailable though another row stands above it while its probe run asks, as no pin feeds a call", async () => {
  const { page, ayme } = await projects(4);
  await page
    .locator("li")
    .nth(2)
    .evaluate((row) => row.setAttribute("class", "locked"));
  const id = await idInTree(ayme, "ProjectRow", 2);
  let asked = 0;
  // Row by row: on top from after row 1 is read until row 3 is. A root read
  // through a pin would be row 2's own, and its answer the neighbour's.
  onAvailable = async () => {
    const at = asked++ % 4;
    if (at === 1)
      await page.evaluate(
        `document.querySelector("ul").insertAdjacentHTML("afterbegin", ${JSON.stringify(row("New"))})`
      );
    if (at === 3) await page.evaluate('document.querySelector("li").remove()');
  };
  onTestFinished(() => (onAvailable = undefined));

  await expect(
    ayme.tools.run("ProjectRow.open", { id, args: {} })
  ).rejects.toThrow(id);
  expect(opened).toEqual([]);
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
