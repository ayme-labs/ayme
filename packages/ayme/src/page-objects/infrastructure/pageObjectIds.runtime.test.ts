import type { Page } from "@playwright/test";
import { describe, expect, it, vi } from "vitest";

import { observePageObjects } from "../../internal";
import { rooted } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageObjectTree,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// The Page Object ids a Node Host gives the Page Objects on a real page, as
// its Page Object Tree shows them and its tools take them.

useChromium();

const action = (methodName: string) => ({
  methodName: methodName.split(".").at(-1)!,
  toolName: methodName,
  description: methodName,
  parameters: [],
  returnPoms: [],
});

/** The `n` of the id `po<n>`. */
const numberOf = (id: string | undefined) => Number(id?.slice(2));

describe("Page Object ids on a real page", () => {
  /** A list whose every `li` is an `Item`, archived by the text it shows. */
  async function list(...texts: string[]) {
    const page = await pageShowing(
      `<ul>${texts.map((text) => `<li>${text}</li>`).join("")}</ul>`
    );
    const archived = vi.fn();
    class ItemsPage {
      constructor(readonly page: Page) {}
      async items() {
        const count = await this.page.locator("li").count();
        return Array.from({ length: count }, (_, index) => {
          const root = this.page.locator("li").nth(index);
          return rooted(root, {
            archive: async () => archived(await root.textContent()),
          });
        });
      }
    }
    compiled(ItemsPage, {
      className: "ItemsPage",
      tools: [],
      members: [
        {
          memberName: "items",
          kind: "component",
          access: "method",
          componentClassName: "Item",
          collection: true,
        },
      ],
      components: [
        {
          className: "Item",
          members: [
            {
              memberName: "root",
              kind: "locator",
              access: "field",
              collection: false,
            },
          ],
          tools: [action("Item.archive")],
        },
      ],
    });
    const host = await hostOn(page, [ItemsPage]);
    const archive = async (id: string) => {
      await observePageObjects(host);
      if (!host.tools.list().some(({ name }) => name === "Item.archive"))
        throw new Error("Expected Item.archive.");
      return host.tools.run("Item.archive", { id });
    };
    return { page, host, archived, archive };
  }

  /**
   * The id the Page Object Tree shows on each `Item`, by the text of its
   * `li`: the tree lists the items in the order the page shows them.
   */
  async function itemIds(
    page: Page,
    host: NodeHost
  ): Promise<Record<string, string>> {
    await observePageObjects(host);
    const ids = [...(await pageObjectTree(host)).matchAll(/Item (po\d+)/g)].map(
      (match) => match[1]!
    );
    const texts = await page.locator("li").allTextContents();
    return Object.fromEntries(texts.map((text, index) => [text, ids[index]!]));
  }

  it("gives each Page Object an id, numbered in the order the page shows them", async () => {
    const { page, host } = await list("Milk", "Eggs", "Tea");
    const ids = await itemIds(page, host);

    expect(Object.keys(ids)).toEqual(["Milk", "Eggs", "Tea"]);
    const first = numberOf(ids.Milk);
    expect(first).toBeGreaterThan(0);
    expect(ids).toEqual({
      Milk: `po${first}`,
      Eggs: `po${first + 1}`,
      Tea: `po${first + 2}`,
    });
  });

  it("runs a rooted tool on the Page Object an id names", async () => {
    const { page, host, archived, archive } = await list("Milk", "Eggs", "Tea");
    const ids = await itemIds(page, host);

    await archive(ids.Eggs!);

    expect(archived.mock.calls).toEqual([["Eggs"]]);
  });

  it("keeps a Page Object's id while its root stays on the page, and gives a new one a new id", async () => {
    const { page, host, archived, archive } = await list("Milk", "Eggs", "Tea");
    const before = await itemIds(page, host);
    // Milk leaves, the others move up, and Rice arrives first in the list.
    await page.locator("ul").evaluate((items) => {
      items.querySelector("li")!.remove();
      const rice = document.createElement("li");
      rice.textContent = "Rice";
      items.prepend(rice);
    });

    expect(await itemIds(page, host)).toEqual({
      Rice: `po${numberOf(before.Tea) + 1}`,
      Eggs: before.Eggs,
      Tea: before.Tea,
    });
    await archive(before.Tea!);
    expect(archived.mock.calls).toEqual([["Tea"]]);
  });

  it("fails a call by the id of a Page Object that is gone, and never gives its id to another", async () => {
    const { page, host, archived, archive } = await list("Milk", "Eggs");
    const before = await itemIds(page, host);
    // A new element takes the place Milk had in the list.
    await page.locator("ul").evaluate((items) => {
      items.querySelector("li")!.remove();
      const milk = document.createElement("li");
      milk.textContent = "Milk";
      items.prepend(milk);
    });

    await expect(archive(before.Milk!)).rejects.toMatchObject({
      name: "RefResolutionError",
      message: `Cannot call Item.archive on Page Object "${before.Milk}": it is not on the page.`,
    });
    expect(archived).not.toHaveBeenCalled();
    expect(await itemIds(page, host)).toEqual({
      Milk: `po${numberOf(before.Eggs) + 1}`,
      Eggs: before.Eggs,
    });
  });
});
