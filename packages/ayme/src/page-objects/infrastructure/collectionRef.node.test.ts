import { renderCompactStructuralNodeForest } from "@ayme-dev/core/structural-observation";
import type { Page } from "@playwright/test";
import { describe, expect, it, vi } from "vitest";

import { inspectorPortOf, observePageObjects } from "../../internal";
import type { InspectorLook, PomManifest } from "../../shared";
import { rooted } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageObjectTree,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// A collection item's tool as a Node Host runs it on the item a Page Object
// id names.

useChromium();

const action = (methodName: string, description: string) => ({
  methodName: methodName.split(".").at(-1)!,
  toolName: methodName,
  description,
  parameters: [],
  returnPoms: [],
});

/** An ItemsPage whose `items` collection of Item has `Item.archive`. */
const itemsManifest = (
  access: "field" | "getter" = "field",
  description = "Archive this item."
): PomManifest => ({
  className: "ItemsPage",
  tools: [],
  members: [
    {
      memberName: "items",
      kind: "component",
      access,
      componentClassName: "Item",
      collection: true,
    },
  ],
  components: [
    {
      className: "Item",
      members: [{ memberName: "root", kind: "locator", access: "field" }],
      tools: [action("Item.archive", description)],
    },
  ],
});

/** The id of the `index`th Page Object of class `className` in the Page Object Tree. */
async function idInTree(host: NodeHost, className: string, index = 0) {
  const tree = await pageObjectTree(host);
  const id = [
    ...tree.matchAll(new RegExp(`(?:^|\\s)${className} (po\\d+)`, "g")),
  ][index]?.[1];
  if (!id) throw new Error(`No id found for "${className}" in:\n${tree}`);
  return id;
}

/** The page state an agent reads, as the host's Inspector looks at it. */
async function pageStateText(host: NodeHost) {
  const look = (await inspectorPortOf(host).request(
    "look",
    undefined
  )) as InspectorLook;
  return renderCompactStructuralNodeForest(look.projected);
}

describe("collection instances targeted by Page Object id", () => {
  it("runs the current instance when a re-render replaces the model on the same root", async () => {
    const page = await pageShowing(
      '<ul><li id="item"><button>Archive</button></li></ul>'
    );
    const oldArchive = vi.fn();
    const currentArchive = vi.fn();
    let archive = oldArchive;
    class ItemsPage {
      constructor(readonly page: Page) {}
      get items() {
        return [rooted(this.page.locator("#item"), { archive })];
      }
    }
    compiled(ItemsPage, itemsManifest("getter", "Archive"));
    const host = await hostOn(page, [ItemsPage]);
    await observePageObjects(host);
    expect(host.tools.list().map((tool) => tool.name)).toContain(
      "Item.archive"
    );
    const id = await idInTree(host, "Item");
    archive = currentArchive;
    await page
      .locator("button")
      .evaluate((button) => (button.textContent = "Archive current"));
    await host.tools.run("Item.archive", { id });
    expect(currentArchive).toHaveBeenCalledOnce();
    expect(oldArchive).not.toHaveBeenCalled();
  });

  /** Three items, each with its own archive spy, on a started host. */
  async function threeItems(count = 3) {
    const page = await pageShowing(`
      <ul>
        ${Array.from(
          { length: count },
          (_, i) => `<li id="item-${i}"><button>Archive item-${i}</button></li>`
        ).join("")}
      </ul>
    `);
    const archiveFns = Array.from({ length: count }, () => vi.fn());
    class ItemsPage {
      readonly items;
      constructor(page: Page) {
        this.items = archiveFns.map((archive, i) =>
          rooted(page.locator(`#item-${i}`), { archive })
        );
      }
    }
    compiled(ItemsPage, itemsManifest());
    const host = await hostOn(page, [ItemsPage]);
    await observePageObjects(host);
    if (!host.tools.list().some((tool) => tool.name === "Item.archive"))
      throw new Error("Expected archive tool.");
    return { page, host, archiveFns };
  }

  it("targets the second of three instances by id", async () => {
    const { host, archiveFns } = await threeItems();
    const id = await idInTree(host, "Item", 1);

    await host.tools.run("Item.archive", { id });

    expect(archiveFns[0]).not.toHaveBeenCalled();
    expect(archiveFns[1]).toHaveBeenCalledOnce();
    expect(archiveFns[2]).not.toHaveBeenCalled();
  });

  it("resolves an earlier id after a re-render removes the first instance", async () => {
    const { page, host, archiveFns } = await threeItems();
    const id = await idInTree(host, "Item", 1);

    // Remove item-0 (the first instance) between look and act.
    await page.locator("#item-0").evaluate((item) => item.remove());

    // The earlier id should still resolve to item-1's element (ADR-0028).
    await host.tools.run("Item.archive", { id });

    expect(archiveFns[0]).not.toHaveBeenCalled();
    expect(archiveFns[1]).toHaveBeenCalledOnce();
    expect(archiveFns[2]).not.toHaveBeenCalled();
  });

  it("fails with a clear error for an id whose instance was removed", async () => {
    const { page, host, archiveFns } = await threeItems(2);
    const id = await idInTree(host, "Item", 1);

    await page.locator("#item-1").evaluate((item) => item.remove());

    await expect(host.tools.run("Item.archive", { id })).rejects.toThrow(
      `Cannot call Item.archive on Page Object "${id}": it is not on the page.`
    );

    expect(archiveFns[0]).not.toHaveBeenCalled();
    expect(archiveFns[1]).not.toHaveBeenCalled();
  });

  it("refuses an id that is not a Page Object id, the item's Structural Ref among them, and the id of no Page Object", async () => {
    const page = await pageShowing(`
      <h1>Items</h1>
      <ul>
        <li id="item-0"><button>Archive item-0</button></li>
      </ul>
    `);
    const archive = vi.fn();
    class ItemsPage {
      readonly items;
      constructor(page: Page) {
        this.items = [rooted(page.locator("#item-0"), { archive })];
      }
    }
    compiled(ItemsPage, itemsManifest());
    const host = await hostOn(page, [ItemsPage]);
    await observePageObjects(host);
    if (!host.tools.list().some((tool) => tool.name === "Item.archive"))
      throw new Error("Expected archive tool.");

    await expect(
      host.tools.run("Item.archive", { id: "button.save" })
    ).rejects.toThrow(
      'Input property id is not a Page Object id, written po<n>: "button.save".'
    );
    const itemRef = (await pageStateText(host)).match(/(e\d+) Item/)?.[1];
    expect(itemRef).toBeDefined();
    await expect(
      host.tools.run("Item.archive", { id: itemRef })
    ).rejects.toThrow(
      `Input property id is not a Page Object id, written po<n>: "${itemRef}".`
    );
    await expect(
      host.tools.run("Item.archive", { id: "po999999" })
    ).rejects.toThrow(
      'Cannot call Item.archive on Page Object "po999999": it is not on the page.'
    );

    expect(archive).not.toHaveBeenCalled();
  });

  it("targets an instance whose root has a synthetic ref", async () => {
    const page = await pageShowing(`
      <main><div id="item-0" role="none"><button>Archive item-0</button></div></main>
    `);
    const archive = vi.fn();
    class ItemsPage {
      readonly items;
      constructor(page: Page) {
        this.items = [rooted(page.locator("#item-0"), { archive })];
      }
    }
    compiled(ItemsPage, itemsManifest());
    const host = await hostOn(page, [ItemsPage]);
    await observePageObjects(host);
    if (!host.tools.list().some((tool) => tool.name === "Item.archive"))
      throw new Error("Expected archive tool.");

    expect(await pageStateText(host)).toMatch(/s_\w+ Item/);
    const id = await idInTree(host, "Item");

    await host.tools.run("Item.archive", { id });
    expect(archive).toHaveBeenCalledOnce();
  });

  it("targets an instance in a nested collection with a single id", async () => {
    const page = await pageShowing(`
      <div id="group-0">
        <ul>
          <li id="item-0-0"><button>Action</button></li>
          <li id="item-0-1"><button>Action</button></li>
        </ul>
      </div>
      <div id="group-1">
        <ul>
          <li id="item-1-0"><button>Action</button></li>
        </ul>
      </div>
    `);
    const actionFns = [[vi.fn(), vi.fn()], [vi.fn()]];
    class GroupsPage {
      readonly groups;
      constructor(page: Page) {
        this.groups = [0, 1].map((g) =>
          rooted(page.locator(`#group-${g}`), {
            items: [0, ...(g === 0 ? [1] : [])].map((i) =>
              rooted(page.locator(`#item-${g}-${i}`), {
                doAction: actionFns[g]![i]!,
              })
            ),
          })
        );
      }
    }
    compiled(GroupsPage, {
      className: "GroupsPage",
      tools: [],
      members: [
        {
          memberName: "groups",
          kind: "component",
          access: "field",
          componentClassName: "Group",
          collection: true,
        },
      ],
      components: [
        {
          className: "Group",
          members: [
            { memberName: "root", kind: "locator", access: "field" },
            {
              memberName: "items",
              kind: "component",
              access: "field",
              componentClassName: "Item",
              collection: true,
            },
          ],
          tools: [],
        },
        {
          className: "Item",
          members: [{ memberName: "root", kind: "locator", access: "field" }],
          tools: [action("Item.doAction", "Perform action.")],
        },
      ],
    });
    const host = await hostOn(page, [GroupsPage]);
    await observePageObjects(host);
    if (!host.tools.list().some((tool) => tool.name === "Item.doAction"))
      throw new Error("Expected doAction tool.");

    // The id of the second item in the first group.
    const id = await idInTree(host, "Item", 1);

    await host.tools.run("Item.doAction", { id });

    expect(actionFns[0]![0]).not.toHaveBeenCalled();
    expect(actionFns[0]![1]).toHaveBeenCalledOnce();
    expect(actionFns[1]![0]).not.toHaveBeenCalled();
  });

  it("resolves a collection → singular-child tool path", async () => {
    const page = await pageShowing(`
      <div id="item-0"><button id="child-0">Open</button></div>
      <div id="item-1"><button id="child-1">Open</button></div>
    `);
    const openFns = [vi.fn(), vi.fn()];
    class ItemsPage {
      readonly items;
      constructor(page: Page) {
        this.items = [0, 1].map((i) =>
          rooted(page.locator(`#item-${i}`), {
            child: rooted(page.locator(`#child-${i}`), {
              open: openFns[i]!,
            }),
          })
        );
      }
    }
    compiled(ItemsPage, {
      className: "ItemsPage",
      tools: [],
      members: [
        {
          memberName: "items",
          kind: "component",
          access: "field",
          componentClassName: "Item",
          collection: true,
        },
      ],
      components: [
        {
          className: "Item",
          members: [
            { memberName: "root", kind: "locator", access: "field" },
            {
              memberName: "child",
              kind: "component",
              access: "field",
              componentClassName: "Child",
              collection: false,
            },
          ],
          tools: [],
        },
        {
          className: "Child",
          members: [{ memberName: "root", kind: "locator", access: "field" }],
          tools: [action("Child.open", "Open this child.")],
        },
      ],
    });
    const host = await hostOn(page, [ItemsPage]);
    await observePageObjects(host);
    if (!host.tools.list().some((tool) => tool.name === "Child.open"))
      throw new Error("Expected open tool.");

    const id = await idInTree(host, "Child", 1);

    await host.tools.run("Child.open", { id });

    expect(openFns[0]).not.toHaveBeenCalled();
    expect(openFns[1]).toHaveBeenCalledOnce();
  });
});
