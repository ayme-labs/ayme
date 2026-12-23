import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { observePageObjects } from "../internal";
import { ayme as aymeModel } from "../page-objects/domain";
import { rooted } from "../../testing/pomRoot.testSupport";
import { callers, errorText } from "../shared";
import {
  agentCall,
  compiled,
  hostOn,
  type NodeHost,
  pageObjectTree,
  pageShowing,
  useChromium,
} from "../../testing/nodeHost.testSupport";

// A Page Object Tool as an agent calls it through a Session's caller of a
// Node Host, and as application code calls it.

useChromium();

const action = (toolName: string) => ({
  methodName: toolName.split(".").at(-1)!,
  toolName,
  parameters: [],
  returnPoms: [],
});

describe("a Page Object Tool's answer to an agent", () => {
  /**
   * A shopping list whose `add` adds a row, `archive` removes its own and
   * `rename` fails, on a started Node Host.
   */
  async function shoppingList(...names: string[]) {
    const page = await pageShowing(
      `<h1>Groceries</h1><ul>${names
        .map((name) => `<li><span>${name}</span></li>`)
        .join("")}</ul>`
    );
    const rows = [...names];
    class ShoppingListPage {
      title;
      constructor(readonly page: Page) {
        this.title = page.getByRole("heading");
      }
      get items() {
        return rows.map((_, index) => {
          const root = this.page.locator("li").nth(index);
          return rooted(root, {
            name: root.locator("span"),
            archive: async () => {
              rows.splice(index, 1);
              await root.evaluate((row) => row.remove());
            },
          });
        });
      }
      async add(name: string) {
        rows.push(name);
        await this.page
          .locator("ul")
          .evaluate(
            (list, name) =>
              list.insertAdjacentHTML(
                "beforeend",
                `<li><span>${name}</span></li>`
              ),
            name
          );
        return rows.length;
      }
      async rename() {
        await this.page
          .locator("h1")
          .evaluate((heading) => (heading.textContent = "Errands"));
        throw new Error("The list cannot be renamed.");
      }
    }
    compiled(ShoppingListPage, {
      className: "ShoppingListPage",
      tools: [
        {
          ...action("ShoppingListPage.add"),
          parameters: [
            { name: "name", optional: false, schema: { type: "string" } },
          ],
        },
        action("ShoppingListPage.rename"),
      ],
      members: [
        {
          memberName: "title",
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
    const ayme = await hostOn(page, [ShoppingListPage]);
    await observePageObjects(ayme);
    return { page, ayme };
  }

  /** The id `page_objects` shows for the row named `name`. */
  async function idOf(ayme: NodeHost, name: string) {
    const tree = await pageObjectTree(ayme);
    const id = new RegExp(`Item (po\\d+)\\n +name: text: ${name}`).exec(
      tree
    )?.[1];
    if (!id) throw new Error(`No id for ${name} in:\n${tree}`);
    return id;
  }

  it("is the short answer: settled, the result, and the Page Object that appeared in full with its id", async () => {
    const { ayme } = await shoppingList("Milk");

    const first = await agentCall(ayme, "ShoppingListPage.add", {
      name: "Eggs",
    });
    const eggs = await idOf(ayme, "Eggs");
    const second = await agentCall(ayme, "ShoppingListPage.add", {
      name: "Bread",
    });
    const bread = await idOf(ayme, "Bread");

    const added = (id: string, name: string, count: number) => ({
      settled: true,
      result: count,
      changes: [
        "ShoppingListPage",
        "  items:",
        `    + Item ${id}`,
        `        name: text: ${name}`,
      ].join("\n"),
    });
    expect(first).toEqual(added(eggs, "Eggs", 2));
    expect(second).toEqual(added(bread, "Bread", 3));
  });

  it("marks a Page Object that went away, and leaves out the URL and loading while neither changed", async () => {
    const { ayme } = await shoppingList("Milk", "Eggs", "Tea");
    const milk = await idOf(ayme, "Milk");
    const eggs = await idOf(ayme, "Eggs");

    const answers = [
      await agentCall(ayme, "Item.archive", { id: milk }),
      await agentCall(ayme, "Item.archive", { id: eggs }),
    ];

    expect(answers).toEqual([
      {
        settled: true,
        changes: `ShoppingListPage\n  items:\n    - Item ${milk} (removed)`,
      },
      {
        settled: true,
        changes: `ShoppingListPage\n  items:\n    - Item ${eggs} (removed)`,
      },
    ]);
  });

  it("refuses with the reason alone, and fails with what failed and how the Page Object Tree changed while it ran", async () => {
    const { page, ayme } = await shoppingList("Milk", "Eggs");
    const milk = await idOf(ayme, "Milk");
    await ayme.tools.run("Item.archive", { id: milk } as never);
    const failureOf = (call: Promise<unknown>) =>
      call.then(
        () => {
          throw new Error("Expected the call to fail.");
        },
        (error: unknown) => errorText(error)
      );

    const gone = await failureOf(agentCall(ayme, "Item.archive", { id: milk }));
    expect(gone).toMatch(new RegExp(`${milk}`));
    expect(gone).not.toMatch(/changes|snapshot|page_objects|\n/);

    await page
      .locator("h1")
      .evaluate((heading) => (heading.textContent = "Groceries"));
    const failure: unknown = await agentCall(
      ayme,
      "ShoppingListPage.rename",
      {}
    ).then(
      () => {
        throw new Error("Expected the call to fail.");
      },
      (error: unknown) => error
    );
    const changes = [
      "ShoppingListPage",
      '  title: heading "Groceries" [level=1] → heading "Errands" [level=1]',
    ].join("\n");
    expect(errorText(failure)).toBe("The list cannot be renamed.");
    expect({ ...(failure as object) }).toEqual({ changes });
    // The Run log records what the agent got: the refusal alone, and the
    // failure with how the Page Object Tree changed.
    const [refused, failed] = ayme.runs
      .list()
      .slice(-2)
      .map(({ tool, status, error, changes }) => ({
        tool,
        status,
        error,
        changes,
      }));
    expect(refused).toEqual({
      tool: "Item.archive",
      status: "failed",
      error: gone,
      changes: undefined,
    });
    expect(failed).toEqual({
      tool: "ShoppingListPage.rename",
      status: "failed",
      error: "The list cannot be renamed.",
      changes,
    });
  });

  it("shows only what an action changed inside an element child, by each node's identity", async () => {
    const page = await pageShowing(
      '<ul aria-label="Notes"><li>a</li><li>b</li><li>c</li></ul>'
    );
    class NotesPage {
      notes;
      constructor(readonly page: Page) {
        this.notes = page.getByRole("list", { name: "Notes" });
      }
      async edit() {
        await this.page.evaluate(() => {
          const [, second, third] = document.querySelectorAll("li");
          second!.textContent = "b2";
          third!.remove();
          document
            .querySelector("ul")!
            .insertAdjacentHTML("beforeend", "<li>d</li>");
        });
      }
    }
    compiled(NotesPage, {
      className: "NotesPage",
      tools: [action("NotesPage.edit")],
      members: [
        {
          memberName: "notes",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
      components: [],
    });
    const ayme = await hostOn(page, [NotesPage]);

    expect(await pageObjectTree(ayme)).toBe(
      [
        "NotesPage",
        '  notes: list "Notes":',
        "    - listitem: a",
        "    - listitem: b",
        "    - listitem: c",
      ].join("\n")
    );
    expect(await agentCall(ayme, "NotesPage.edit", {})).toEqual({
      settled: true,
      changes: [
        "NotesPage",
        "  notes:",
        "    - listitem: b → b2",
        "    + - listitem: d",
        "    - listitem: c (removed)",
      ].join("\n"),
    });
  });

  it("lists the present Page Objects inside an absent one, and marks the one that went away by its id", async () => {
    // The shell is gone; the two panels it holds, portaled to the body, are not.
    const page = await pageShowing(
      ["A", "B"]
        .map(
          (name) =>
            `<div role="dialog" aria-label="${name}"><h2>${name}</h2></div>`
        )
        .join("")
    );
    const panel = (page: Page, name: string) => {
      const root = page.getByRole("dialog", { name });
      return rooted(root, {
        heading: root.getByRole("heading"),
        close: async () => root.evaluate((dialog) => dialog.remove()),
      });
    };
    class ShellPage {
      shell;
      constructor(page: Page) {
        this.shell = rooted(page.locator("main"), {
          first: panel(page, "A"),
          second: panel(page, "B"),
        });
      }
    }
    const panelMember = (memberName: string) => ({
      memberName,
      kind: "component" as const,
      access: "field" as const,
      componentClassName: "Panel",
      collection: false,
    });
    const locatorMember = (memberName: string) => ({
      memberName,
      kind: "locator" as const,
      access: "field" as const,
      collection: false,
    });
    compiled(ShellPage, {
      className: "ShellPage",
      tools: [],
      members: [
        {
          memberName: "shell",
          kind: "component",
          access: "field",
          componentClassName: "Shell",
          collection: false,
        },
      ],
      components: [
        {
          className: "Shell",
          members: [
            locatorMember("root"),
            panelMember("first"),
            panelMember("second"),
          ],
          tools: [],
        },
        {
          className: "Panel",
          members: [locatorMember("root"), locatorMember("heading")],
          tools: [action("Panel.close")],
        },
      ],
    });
    const ayme = await hostOn(page, [ShellPage]);
    await observePageObjects(ayme);
    expect(
      ayme.tools.list().find(({ name }) => name === "Panel.close")?.available
    ).toBe(true);
    const tree = await pageObjectTree(ayme);
    const [a, b] = [...tree.matchAll(/Panel (po\d+)/g)].map(([, id]) => id!);

    expect(tree).toBe(
      [
        "ShellPage",
        "  shell:",
        `    - Panel ${a}`,
        '        heading: heading "A" [level=2]',
        `    - Panel ${b}`,
        '        heading: heading "B" [level=2]',
      ].join("\n")
    );
    expect(await agentCall(ayme, "Panel.close", { id: b })).toEqual({
      settled: true,
      changes: `ShellPage\n  shell:\n    - Panel ${b} (removed)`,
    });
  });

  it("answers application code as it answers an agent, and records that answer as the Run's result", async () => {
    const { ayme } = await shoppingList("Milk");

    const app = await ayme.tools.run("ShoppingListPage.add", {
      name: "Eggs",
    } as never);
    const eggs = await idOf(ayme, "Eggs");
    const answer = await agentCall(ayme, "ShoppingListPage.add", {
      name: "Tea",
    });
    const tea = await idOf(ayme, "Tea");

    const added = (id: string, name: string, count: number) => ({
      settled: true,
      result: count,
      changes: [
        "ShoppingListPage",
        "  items:",
        `    + Item ${id}`,
        `        name: text: ${name}`,
      ].join("\n"),
    });
    expect(app).toEqual(added(eggs, "Eggs", 2));
    expect(answer).toEqual(added(tea, "Tea", 3));
    const recorded = ayme.runs
      .list()
      .filter(({ tool }) => tool === "ShoppingListPage.add")
      .slice(-2)
      .map(({ by, result }) => ({ by, result }));
    expect(recorded).toEqual([
      { by: callers.app, result: app },
      { by: "ayme-command", result: answer },
    ]);
  });

  it("looks the tool up by the last observation for application code, and by the page as the Run's first read finds it for an agent", async () => {
    class ListPage {
      onPage = true;
      opened = 0;
      open() {
        this.opened += 1;
      }
    }
    aymeModel({ present: (self: ListPage) => self.onPage })(ListPage);
    compiled(ListPage, {
      className: "ListPage",
      members: [],
      tools: [action("ListPage.open")],
      components: [],
    });
    const ayme = await hostOn(await pageShowing(""), [ListPage]);
    const list = ayme.pom.get(ListPage);
    await observePageObjects(ayme);

    // The page does not change, so no observation runs when the predicate
    // changes its mind: application code's call goes by the last one.
    list.onPage = false;
    await ayme.tools.run("ListPage.open", {});
    expect(list.opened).toBe(1);

    // That Run's reads observed it absent; an agent's call reads first.
    list.onPage = true;
    await agentCall(ayme, "ListPage.open", {});
    expect(list.opened).toBe(2);
  });
});

describe("a declared element the action renamed in place", () => {
  it("reads old → new, beside an element that joined a collection after it", async () => {
    const page = await pageShowing(
      "<h1>Shop</h1><button>Cart (1)</button><ul><li>Tea</li></ul>"
    );
    class CartPage {
      constructor(readonly page: Page) {}
      get title() {
        return this.page.getByRole("heading");
      }
      get cart() {
        return this.page.getByRole("button");
      }
      get items() {
        return this.page.getByRole("listitem");
      }
      async add() {
        await this.page.evaluate(() => {
          document.querySelector("button")!.textContent = "Cart (2)";
          document
            .querySelector("ul")!
            .insertAdjacentHTML("beforeend", "<li>Milk</li>");
        });
      }
    }
    const locator = (memberName: string, collection: boolean) =>
      ({ memberName, kind: "locator", access: "getter", collection }) as const;
    compiled(CartPage, {
      className: "CartPage",
      tools: [action("CartPage.add")],
      members: [
        locator("title", false),
        locator("cart", false),
        locator("items", true),
      ],
      components: [],
    });
    const ayme = await hostOn(page, [CartPage]);
    await observePageObjects(ayme);

    expect(await agentCall(ayme, "CartPage.add", {})).toEqual({
      settled: true,
      changes: [
        "CartPage",
        '  cart: button "Cart (1)" → button "Cart (2)"',
        "  items:",
        "    + - listitem: Milk",
      ].join("\n"),
    });
  });

  it("reads old → new for the text of an element that takes no pointer events", async () => {
    const page = await pageShowing(
      '<p style="pointer-events: none">3 saved</p><button>Save</button>'
    );
    class DraftPage {
      constructor(readonly page: Page) {}
      get status() {
        return this.page.locator("p");
      }
      async save() {
        await this.page.evaluate(() => {
          document.querySelector("p")!.textContent = "4 saved";
        });
      }
    }
    compiled(DraftPage, {
      className: "DraftPage",
      tools: [action("DraftPage.save")],
      members: [
        {
          memberName: "status",
          kind: "locator",
          access: "getter",
          collection: false,
        },
      ],
      components: [],
    });
    const ayme = await hostOn(page, [DraftPage]);
    await observePageObjects(ayme);

    expect(await agentCall(ayme, "DraftPage.save", {})).toEqual({
      settled: true,
      changes: "DraftPage\n  status: paragraph: 3 saved → 4 saved",
    });
  });
});
