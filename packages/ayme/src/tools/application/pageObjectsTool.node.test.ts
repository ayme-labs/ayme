import type { Page } from "@playwright/test";
import { describe, expect, it, vi } from "vitest";

import { observePageObjects } from "../../internal";
import { ayme as decorate } from "../../page-objects/domain";
import { rooted, rootOf } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageObjectTree,
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";

// `page_objects` as a Node Host answers it on a real page.

useChromium();

const action = (toolName: string) => ({
  methodName: toolName.split(".").at(-1)!,
  toolName,
  description: `${toolName} does it.`,
  parameters: [],
  returnPoms: [],
});

describe("page_objects on a real page", () => {
  /**
   * A shopping list: its heading, an `Item` per row with its name, and a
   * search box, which is no Page Object Child.
   */
  async function shoppingList(...names: string[]) {
    const page = await pageShowing(`
      <h1>Groceries</h1>
      <input aria-label="Search" value="milk">
      <ul>${names.map((name) => `<li><span>${name}</span><button>Archive</button></li>`).join("")}</ul>
      <section aria-label="Totals"><p>${names.length} items</p></section>`);
    const archived = vi.fn();
    class ShoppingListPage {
      title;
      totals;
      constructor(readonly page: Page) {
        this.title = page.getByRole("heading");
        this.totals = page.getByRole("region", { name: "Totals" });
      }
      get items() {
        return names.map((_, index) => {
          const root = this.page.locator("li").nth(index);
          return rooted(root, {
            name: root.locator("span"),
            archive: async () =>
              archived(await root.locator("span").textContent()),
          });
        });
      }
    }
    compiled(ShoppingListPage, {
      className: "ShoppingListPage",
      tools: [],
      members: [
        {
          memberName: "title",
          kind: "locator",
          access: "field",
          collection: false,
        },
        {
          memberName: "totals",
          kind: "locator",
          access: "field",
          collection: false,
        },
        {
          memberName: "items",
          kind: "component",
          access: "getter",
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
            {
              memberName: "name",
              kind: "locator",
              access: "field",
              collection: false,
            },
          ],
          tools: [action("Item.archive")],
        },
      ],
    });
    return { ayme: await hostOn(page, [ShoppingListPage]), archived };
  }

  /** A host of one Page Object, `AccountPage`, whose `notes` are `selector`. */
  async function accountNotes(body: string, selector: string) {
    const page = await pageShowing(body);
    class AccountPage {
      notes;
      constructor(page: Page) {
        this.notes = page.locator(selector);
      }
    }
    compiled(AccountPage, {
      className: "AccountPage",
      tools: [],
      members: [
        {
          memberName: "notes",
          kind: "locator",
          access: "field",
          collection: true,
        },
      ],
      components: [],
    });
    return hostOn(page, [AccountPage]);
  }

  it("is listed as a tool with no parameters", async () => {
    const { ayme } = await shoppingList("Milk");
    // The host exposes its in-page module's binding as it starts. A page that
    // closes while Playwright exposes a function on it throws an uncaught
    // error, so the test ends after the host's first read.
    await observePageObjects(ayme);

    expect(
      ayme.tools.list().find(({ name }) => name === "page_objects")
    ).toMatchObject({
      name: "page_objects",
      inputSchema: { type: "object", properties: {} },
      available: true,
    });
  });

  it("answers the Page Objects as a tree: classes, declared children with their values, and ids", async () => {
    const { ayme } = await shoppingList("Milk", "Eggs");
    const text = await pageObjectTree(ayme);

    const [milk, eggs] = [...text.matchAll(/Item (po\d+)/g)].map(
      (match) => match[1]!
    );
    expect(text).toBe(
      [
        "ShoppingListPage",
        '  title: heading "Groceries" [level=1]',
        '  totals: region "Totals":',
        "    - paragraph: 2 items",
        "  items:",
        `    - Item ${milk}`,
        "        name: text: Milk",
        `    - Item ${eggs}`,
        "        name: text: Eggs",
      ].join("\n")
    );
    expect(text).not.toMatch(/archive|Search|"type"|e\d+/);
  });

  it("prints ids that the Page Object's tools accept", async () => {
    const { ayme, archived } = await shoppingList("Milk", "Eggs");
    const text = await pageObjectTree(ayme);
    const eggs = /Item (po\d+)\n {8}name: text: Eggs/.exec(text)?.[1];

    await ayme.tools.run("Item.archive", { id: eggs, args: {} } as never);

    expect(archived.mock.calls).toEqual([["Eggs"]]);
  });

  it("shows a present Page Object inside one that is not, in its place, with an id its tools accept", async () => {
    // The page's shell is gone; its dialog, portaled to the body, is not.
    const page = await pageShowing(`
      <div role="dialog" aria-label="Delete"><h2>Delete the list?</h2></div>`);
    const confirmed = vi.fn();
    class ShellPage {
      root;
      dialog;
      constructor(page: Page) {
        this.root = page.locator("main");
        this.dialog = rooted(page.getByRole("dialog"), {
          heading: page.getByRole("dialog").getByRole("heading"),
          confirm: async () => confirmed(),
        });
      }
    }
    decorate({ root: rootOf })(ShellPage);
    compiled(ShellPage, {
      className: "ShellPage",
      tools: [],
      members: [
        {
          memberName: "root",
          kind: "locator",
          access: "field",
          collection: false,
        },
        {
          memberName: "dialog",
          kind: "component",
          access: "field",
          componentClassName: "Dialog",
          collection: false,
        },
      ],
      components: [
        {
          className: "Dialog",
          members: [
            {
              memberName: "root",
              kind: "locator",
              access: "field",
              collection: false,
            },
            {
              memberName: "heading",
              kind: "locator",
              access: "field",
              collection: false,
            },
          ],
          tools: [action("Dialog.confirm")],
        },
      ],
    });
    const ayme = await hostOn(page, [ShellPage]);
    await expect
      .poll(async () => {
        await pageObjectTree(ayme);
        return ayme.tools.list().find(({ name }) => name === "Dialog.confirm")
          ?.available;
      })
      .toBe(true);
    const text = await pageObjectTree(ayme);
    const dialog = /^Dialog (po\d+)$/m.exec(text)?.[1];

    expect(text).toBe(
      [
        `Dialog ${dialog}`,
        '  heading: heading "Delete the list?" [level=2]',
      ].join("\n")
    );
    await ayme.tools.run("Dialog.confirm", { id: dialog, args: {} } as never);
    expect(confirmed).toHaveBeenCalledOnce();
  });

  it("reads a declared span of text whose parent took in its text, and one whose role is presentation or none", async () => {
    const ayme = await accountNotes(
      `
      <h1>Account</h1>
      <div><span class="note">Milk</span></div>
      <div><span class="note" role="presentation">Eggs</span></div>
      <div><span class="note" role="none">Tea</span></div>`,
      ".note"
    );

    expect(await pageObjectTree(ayme)).toBe(
      [
        "AccountPage",
        "  notes:",
        "    - text: Milk",
        "    - text: Eggs",
        "    - text: Tea",
      ].join("\n")
    );
  });

  it("leaves out a declared child's element in an excluded subtree", async () => {
    const ayme = await accountNotes(
      `
      <h1>Account</h1>
      <p><span>Visible note</span></p>
      <p data-ayme-exclude><span>Secret note</span></p>`,
      "p span"
    );

    expect(await pageObjectTree(ayme)).toBe(
      ["AccountPage", "  notes:", "    - text: Visible note"].join("\n")
    );
  });
});
