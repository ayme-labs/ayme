import { expect as expectOnPage, type Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { observePageObjects } from "../../internal";
import type { PomManifest, ToolManifest } from "../../shared";
import { callers } from "../../shared";
import { ayme as model } from "../../page-objects/domain";
import type { Run } from "./runLog";
import { rootOf } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  type NodeHost,
  idInTree,
} from "../../../testing/nodeHost.testSupport";

// Each Run in a Node Host's `ayme.runs` lists the Interactions it performed
// itself on the host's Page.

useChromium();

const FORM = `
  <main>
    <label>Item <input id="item"></label>
    <button id="add">Add</button>
    <button id="save">Save</button>
  </main>
`;

/** A Page Object whose tools fill the item field and press its buttons. */
class ListPage {
  constructor(readonly page: Page) {}
  get root() {
    return this.page.locator("main");
  }
  get item() {
    return this.page.locator("#item");
  }
  get addButton() {
    return this.page.locator("#add");
  }
  get saveButton() {
    return this.page.locator("#save");
  }
  async add(value: string) {
    await this.item.fill(value);
    await this.addButton.click();
  }
  async save() {
    await this.saveButton.click();
  }
  /** Waits for, scrolls to, focuses and checks the item before it saves. */
  async check() {
    await this.item.waitFor();
    await this.item.scrollIntoViewIfNeeded();
    await this.item.focus();
    await expectOnPage(this.item).toBeVisible();
    await this.item.blur();
    await this.saveButton.click();
  }
}
model({ root: rootOf })(ListPage);

compiled(ListPage, {
  className: "ListPage",
  members: ["root", "item", "addButton", "saveButton"].map((memberName) => ({
    memberName,
    kind: "locator",
    access: "getter",
  })) as PomManifest["members"],
  tools: [
    tool("add", "ListPage.add", [
      { name: "value", optional: false, schema: { type: "string" } },
    ]),
    tool("save", "ListPage.save"),
    tool("check", "ListPage.check"),
  ],
  components: [],
});

const GRID = `
  <table><tbody><tr id="launch"><td>A</td><td>B</td></tr></tbody></table>
  <input id="name">
`;

/** A Page Object whose tools each make one call, most through `within()`. */
class GridPage {
  constructor(readonly page: Page) {}
  get cells() {
    return this.page.locator("td");
  }
  get row() {
    return this.page.locator("#launch");
  }
  async openCell() {
    await this.cells.nth(1).click();
  }
  async openNested() {
    await this.row.locator(this.cells).nth(1).click();
  }
  async openWithin() {
    await this.cells.nth(1).within(this.row).click();
  }
  async openWithinTwice() {
    const table = this.page.locator("table");
    await this.cells.nth(1).within(this.row).within(table).click();
  }
  async fillWithin() {
    await this.page
      .locator("#name")
      .within(this.page.locator("body"))
      .fill("Ada");
  }
}
const gridCalls = [
  "openCell",
  "openNested",
  "openWithin",
  "openWithinTwice",
  "fillWithin",
] as const;

compiled(GridPage, {
  className: "GridPage",
  members: [],
  tools: gridCalls.map((call) => tool(call, `GridPage.${call}`)),
  components: [],
});

const ITEM = "locator('#item')";
const ADD = "locator('#add')";
const SAVE = "locator('#save')";

describe("a Run's Interactions", () => {
  let ayme: NodeHost;
  /** ListPage's id, as the Page Object Tree shows it. */
  let id: string;

  /** Starts a Node Host on the form with ListPage registered and live. */
  async function start() {
    ayme = await hostOn(await pageShowing(FORM), [ListPage]);
    await observePageObjects(ayme);
    id = await idInTree(ayme, "ListPage");
  }

  /** The Runs this test started, past the ones earlier tests left. */
  function runsSince(before: readonly Run[]): readonly Run[] {
    const earlier = new Set(before.map((run) => run.id));
    return ayme.runs.list().filter((run) => !earlier.has(run.id));
  }

  it("lists the fills and clicks a Page Object Tool Run made, in order, with their locators", async () => {
    await start();
    const before = ayme.runs.list();

    await ayme.tools.run("ListPage.add", {
      id: id,
      args: { value: "Milk" },
    });

    expect(runsSince(before)).toEqual([
      expect.objectContaining({
        tool: "ListPage.add",
        interactions: [
          { operation: "fill", locator: ITEM, value: "Milk" },
          { operation: "click", locator: ADD },
        ],
      }),
    ]);
  });

  it("lists only the inputs a Run gave the page as its Interactions, not its waits, checks, scrolls or focus changes", async () => {
    await start();
    const before = ayme.runs.list();

    await ayme.tools.run("ListPage.check", {
      id: id,
      args: {},
    });

    expect(runsSince(before)).toEqual([
      expect.objectContaining({
        tool: "ListPage.check",
        interactions: [{ operation: "click", locator: SAVE }],
      }),
    ]);
  });

  it("lists only each Run's own Interactions when two Runs start at the same moment", async () => {
    await start();
    const before = ayme.runs.list();

    await Promise.all([
      ayme.tools.run(
        "ListPage.add" as string,
        { id: id, args: { value: "Eggs" } },
        { by: "assistant" }
      ),
      ayme.tools.run(
        "ListPage.save",
        { id: id, args: {} },
        { by: callers.inspector }
      ),
    ]);

    expect(runsSince(before)).toEqual([
      expect.objectContaining({
        by: "assistant",
        interactions: [
          { operation: "fill", locator: ITEM, value: "Eggs" },
          { operation: "click", locator: ADD },
        ],
      }),
      expect.objectContaining({
        by: callers.inspector,
        interactions: [{ operation: "click", locator: SAVE }],
      }),
    ]);
  });

  it("lists a call on item.within(container) once, however often it is taken within another", async ({
    skip,
  }) => {
    const page = await pageShowing(GRID);
    skip(
      !("within" in page.locator("td")),
      "Playwright before 1.64 has no Locator.within()"
    );
    ayme = await hostOn(page, [GridPage]);
    await observePageObjects(ayme);

    const recorded: Record<string, string[]> = {};
    for (const call of gridCalls) {
      const before = ayme.runs.list();
      await ayme.tools.run(`GridPage.${call}`, {});
      recorded[call] = runsSince(before).flatMap((run) =>
        run.interactions.map(({ operation }) => operation)
      );
    }

    expect(recorded).toEqual({
      openCell: ["click"],
      openNested: ["click"],
      openWithin: ["click"],
      openWithinTwice: ["click"],
      fillWithin: ["fill"],
    });
  });

  it("tells subscribers each time a Run gains an Interaction", async () => {
    await start();
    const before = ayme.runs.list();
    const heard: [string, number][] = [];
    const unsubscribe = ayme.runs.subscribe(() => {
      const [run] = runsSince(before);
      heard.push([run!.status, run!.interactions.length]);
    });

    await ayme.tools.run("ListPage.add", {
      id: id,
      args: { value: "Milk" },
    });
    unsubscribe();

    expect(heard).toEqual([
      ["running", 0],
      ["running", 1],
      ["running", 2],
      ["succeeded", 2],
    ]);
  });
});

function tool(
  methodName: string,
  toolName: string,
  parameters: ToolManifest["parameters"] = []
): ToolManifest {
  return {
    methodName,
    toolName,
    description: methodName,
    parameters,
  };
}
