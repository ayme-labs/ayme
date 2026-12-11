import { afterEach, describe, expect, it } from "vitest";
import type { Locator, Page } from "@playwright/test";

import type { PomManifest, ToolManifest } from "../../shared";
import { ayme as model } from "../../page-objects/domain";
import { registerCompiledPom } from "../../page-objects/application";
import { createAyme, createPage, type Ayme, type Run } from "../../index";
import { runtimeInspectorContract } from "../../runtime";
import { rootOf } from "../../../testing/pomRoot.testSupport";
import { idInTree, rootId } from "../../../testing/agentCalls.testSupport";

// Runtime object seam: each Interaction in `ayme.runs` names the Page
// Object member whose locator it acted on, as the member was read for the
// call, whatever the page shows afterwards.

const LIST = `
  <main>
    <ul>
      <li>Milk <button data-action="archive">Archive</button></li>
      <li>Eggs <button data-action="archive">Archive</button></li>
      <li>Bread <button data-action="archive">Archive</button></li>
    </ul>
    <button id="save">Save</button>
    <button id="clear">Clear</button>
  </main>
`;

/** Applies a child mark as legacy decorator mode, which a Session's build uses, calls it. */
function mark(
  Class: { prototype: object },
  key: string,
  marker: "child" | "collection"
) {
  const descriptor = Object.getOwnPropertyDescriptor(Class.prototype, key)!;
  model[marker](Class.prototype, key, descriptor);
  Object.defineProperty(Class.prototype, key, descriptor);
}

class Item {
  constructor(readonly root: Locator) {}
  get archiveButton() {
    return this.root.locator('[data-action="archive"]');
  }
  async archive() {
    await this.archiveButton.click();
  }
}
model({ root: rootOf })(Item);
mark(Item, "archiveButton", "child");

class ListPage {
  // A field: its decorator cannot reach it in legacy mode.
  readonly clearButton: Locator;
  constructor(readonly page: Page) {
    this.clearButton = page.locator("#clear");
  }
  get root() {
    return this.page.locator("main");
  }
  async items() {
    return (await this.page.locator("li").all()).map((row) => new Item(row));
  }
  get rows() {
    return this.page.locator("li");
  }
  get saveButton() {
    return this.page.locator("#save");
  }
  get submitButton() {
    return this.page.locator("#save");
  }
  async archiveSecond() {
    const items = await this.items();
    await items[1]!.archiveButton.click();
  }
  async pickSecondRow() {
    await this.rows.nth(1).click();
  }
  async save() {
    await this.saveButton.click();
  }
  async submit() {
    await this.submitButton.click();
  }
  async clear() {
    await this.clearButton.click();
  }
  async saveOnThePage() {
    await this.page.locator("#save").click();
  }
}
model({ root: rootOf })(ListPage);
mark(ListPage, "items", "collection");
mark(ListPage, "rows", "collection");
mark(ListPage, "saveButton", "child");
mark(ListPage, "submitButton", "child");

const locator = (memberName: string, collection = false) => ({
  memberName,
  kind: "locator" as const,
  access: "getter" as const,
  collection,
});

const LIST_TOOLS = [
  "archiveSecond",
  "pickSecondRow",
  "save",
  "submit",
  "clear",
  "saveOnThePage",
];

registerCompiledPom(ListPage, {
  className: "ListPage",
  members: [
    locator("root"),
    { memberName: "clearButton", kind: "locator", access: "field" },
    {
      memberName: "items",
      kind: "component",
      access: "method",
      componentClassName: "Item",
      collection: true,
    },
    locator("rows", true),
    locator("saveButton"),
    locator("submitButton"),
  ] as PomManifest["members"],
  tools: LIST_TOOLS.map((name) => tool(name, `ListPage.${name}`)),
  components: [
    {
      className: "Item",
      members: [
        { memberName: "root", kind: "locator", access: "field" },
        locator("archiveButton"),
      ],
      tools: [tool("archive", "Item.archive")],
    },
  ],
});

describe("the member an Interaction acted on, in Chromium", () => {
  let ayme: Ayme;
  let stop: (() => void) | undefined;
  // An archive button removes its row, as the app's would.
  const archive = (event: Event) => {
    const button = event.target as HTMLElement;
    if (button.dataset.action === "archive") button.closest("li")!.remove();
  };

  afterEach(() => {
    document.removeEventListener("click", archive);
    ayme.pom.unregister(ListPage);
    stop?.();
    stop = undefined;
    document.body.innerHTML = "";
  });

  async function start() {
    document.body.innerHTML = LIST;
    document.addEventListener("click", archive);
    ayme = createAyme({ pageFactory: () => createPage() });
    stop = ayme.start();
    ayme.pom.register(ListPage);
  }

  /** Runs the ListPage action `name` and answers its Interactions. */
  async function interactionsOf(name: string, input?: object) {
    const before = new Set(ayme.runs.list().map((run) => run.id));
    await ayme.tools.run(
      name,
      input ?? { id: await rootId("ListPage"), args: {} }
    );
    const [run] = ayme.runs
      .list()
      .filter((run: Run) => !before.has(run.id) && run.tool === name);
    return run!.interactions;
  }

  it("names a collection element's member at its place when the call ran, after the Run removed it", async () => {
    await start();

    expect(await interactionsOf("ListPage.archiveSecond")).toEqual([
      {
        operation: "click",
        locator: `locator('li').nth(1).locator('[data-action="archive"]')`,
        member: "ListPage.items[1].archiveButton",
        elementKey: expect.any(String),
      },
    ]);
    // Bread is the second item now; the same call names the same place.
    expect(document.body.textContent).not.toContain("Eggs");
    expect(await interactionsOf("ListPage.archiveSecond")).toEqual([
      expect.objectContaining({ member: "ListPage.items[1].archiveButton" }),
    ]);
  });

  it("names the member of the collection element a rooted tool ran on", async () => {
    await start();

    expect(
      await interactionsOf("Item.archive", {
        id: await idInTree("Item", 2),
        args: {},
      })
    ).toEqual([
      expect.objectContaining({ member: "ListPage.items[2].archiveButton" }),
    ]);
  });

  it("names an element taken from a Locator collection at its index", async () => {
    await start();

    expect(await interactionsOf("ListPage.pickSecondRow")).toEqual([
      {
        operation: "click",
        locator: "locator('li').nth(1)",
        member: "ListPage.rows[1]",
        elementKey: expect.any(String),
      },
    ]);
  });

  it("names the element a collection element's call acted on, which a look finds wherever the Run moved it, and nothing once it is gone", async () => {
    await start();
    // A click on a row moves it to the top, as pinning it would.
    const pin = (event: Event) => {
      const row = (event.target as HTMLElement).closest("li");
      if (row && row === event.target) row.parentElement!.prepend(row);
    };
    document.addEventListener("click", pin);
    const contract = runtimeInspectorContract();
    const textNow = async (elementKey: string | undefined) => {
      const now = (await contract.look()).interactionRefs[elementKey!];
      return now === undefined
        ? undefined
        : createPage()
            .locator(`ayme-ref=${now}`)
            .evaluate((element) => element.textContent);
    };
    try {
      const [picked] = await interactionsOf("ListPage.pickSecondRow");
      // Eggs moved to the top, and Milk is the second row now.
      expect(document.querySelector("li")!.textContent).toContain("Eggs");
      expect(await textNow(picked!.elementKey)).toContain("Eggs");

      const [archived] = await interactionsOf("ListPage.archiveSecond");
      // The archive button of Milk, the second row then, left with its row;
      // the second row's button now is Bread's.
      expect(document.body.textContent).not.toContain("Milk");
      expect(archived!.elementKey).toEqual(expect.any(String));
      expect(await textNow(archived!.elementKey)).toBeUndefined();
    } finally {
      document.removeEventListener("click", pin);
    }
  });

  it("names each of two members that share a locator by its own name", async () => {
    await start();

    expect(await interactionsOf("ListPage.save")).toEqual([
      expect.objectContaining({ member: "ListPage.saveButton" }),
    ]);
    expect(await interactionsOf("ListPage.submit")).toEqual([
      expect.objectContaining({ member: "ListPage.submitButton" }),
    ]);
  });

  it("names a field its decorator cannot reach", async () => {
    await start();

    expect(await interactionsOf("ListPage.clear")).toEqual([
      expect.objectContaining({ member: "ListPage.clearButton" }),
    ]);
  });

  it("names no member for a locator the action built from the page", async () => {
    await start();

    expect(await interactionsOf("ListPage.saveOnThePage")).toEqual([
      { operation: "click", locator: "locator('#save')" },
    ]);
  });
});

function tool(methodName: string, toolName: string): ToolManifest {
  return { methodName, toolName, description: methodName, parameters: [] };
}
