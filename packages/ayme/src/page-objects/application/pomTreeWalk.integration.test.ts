// @vitest-environment jsdom

import { afterEach, describe, expect, it } from "vitest";
import type { Locator } from "@playwright/test";

import { createPage } from "@ayme-dev/playwright-lite";
import type { PomComponentManifest, PomManifest } from "../../shared";
import { ayme } from "../domain/decorators";
import { rooted } from "../../../testing/pomRoot.testSupport";
import { rootTargetPath } from "../../shared";
import { observePageObject, resolveTargets } from "./pomTreeWalk";
import { inPage } from "../../in-page";
import { inPageDriver } from "../infrastructure/inPageDriver";

const page = createPage();
// The in-page module over Playwright Lite, in jsdom, which lays nothing out.
const litePageDriver = inPageDriver(() => inPage(page));

const locator = (memberName: string) =>
  ({
    memberName,
    kind: "locator",
    access: "field",
    collection: false,
  }) as const;
const component = (
  memberName: string,
  componentClassName: string,
  collection = false
) =>
  ({
    memberName,
    kind: "component",
    access: "field",
    componentClassName,
    collection,
  }) as const;
const action = (methodName: string) => ({
  methodName: methodName.split(".").at(-1)!,
  toolName: methodName,
  parameters: [],
});

// A file tree whose items hold items of their own class, at any depth.
const treeItem: PomComponentManifest = {
  className: "TreeItem",
  members: [
    locator("root"),
    component("children", "TreeItem", true),
    component("label", "Label"),
  ],
  tools: [action("TreeItem.expand")],
};
const label: PomComponentManifest = {
  className: "Label",
  members: [],
  tools: [action("Label.rename")],
};
const fileTree: PomManifest = {
  className: "FileTree",
  members: [component("items", "TreeItem", true)],
  tools: [],
  components: [treeItem, label],
};

/** A tree item at `selector`, holding `children` and a root-less label. */
function item(selector: string, children: object[] = []) {
  return rooted(page.locator(selector), {
    children,
    label: new Label(),
  });
}
class Label {}

describe("one observation of a Page Object", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("follows a class that repeats to every depth and keeps each concrete path", async () => {
    document.body.innerHTML = `
      <ul>
        <li id="src">src
          <ul><li id="lib">lib<ul><li id="util">util.ts</li></ul></li></ul>
        </li>
      </ul>
    `;
    const tree = {
      items: [item("#src", [item("#lib", [item("#util")])])],
    };

    const { instances } = await observePageObject(
      litePageDriver,
      tree,
      fileTree
    );

    expect(instances.map(({ path, className }) => [path, className])).toEqual([
      ["", "FileTree"],
      ["items[0]", "TreeItem"],
      ["items[0].children[0]", "TreeItem"],
      ["items[0].children[0].children[0]", "TreeItem"],
      ["items[0].children[0].children[0].label", "Label"],
      ["items[0].children[0].label", "Label"],
      ["items[0].label", "Label"],
    ]);
  });

  it("leaves a Page Object whose read throws absent, and names it with the error", async () => {
    const driver = {
      ...litePageDriver,
      probe: () => Promise.reject(new Error("the read was cut off")),
    };

    const observed = await observePageObject(
      driver,
      rooted(page.locator("main"), {}),
      { className: "Shell", members: [], tools: [], components: [] }
    );

    expect(observed).toEqual({
      instances: [],
      memberObservations: [
        {
          memberName: "root",
          kind: "component-root",
          count: 0,
          error: "Shell: the read was cut off",
          diagnostic: true,
        },
      ],
      targetSources: [],
      rootMemberPaths: new Set(),
    });
  });

  it("observes a nested instance whose root answers no locator", async () => {
    document.body.innerHTML = '<ul><li id="src">src</li></ul>';
    // The nested item's root predicate answers no locator.
    const nested = rooted(undefined as unknown as Locator, {
      children: [],
      label: new Label(),
    });
    const tree = { items: [item("#src", [nested])] };

    const { instances, memberObservations } = await observePageObject(
      litePageDriver,
      tree,
      fileTree
    );

    const found = instances.find(({ path }) => path === "items[0].children[0]");
    expect(found?.className).toBe("TreeItem");
    expect(found?.present).toBe(false);
    expect(memberObservations).toContainEqual({
      memberName: "items[0].children[0].root",
      diagnostic: true,
      kind: "component-root",
      count: 0,
      error:
        "TreeItem at FileTree.items[0].children[0]: its root is not a browser locator.",
    });
  });

  it("observes a class that repeats without a collection", async () => {
    document.body.innerHTML =
      '<section id="outer"><section id="inner"></section></section>';
    class Node {
      constructor(
        readonly root: Locator,
        readonly child?: Node
      ) {}
    }
    ayme({ root: (self: Node) => self.root })(Node);
    const manifest: PomManifest = {
      className: "Page",
      members: [component("node", "Node")],
      tools: [],
      components: [
        {
          className: "Node",
          members: [locator("root"), component("child", "Node")],
          tools: [action("Node.open")],
        },
      ],
    };
    const root = new Node(
      page.locator("#outer"),
      new Node(page.locator("#inner"))
    );

    const { instances } = await observePageObject(
      litePageDriver,
      { node: root },
      manifest
    );

    expect(instances.map(({ path, className }) => [path, className])).toEqual([
      ["", "Page"],
      ["node", "Node"],
      ["node.child", "Node"],
    ]);
  });

  it("stops at an object it has already walked on the way down", async () => {
    document.body.innerHTML = '<ul><li id="src">src</li></ul>';
    const src = item("#src");
    src.children.push(src);

    const { instances } = await observePageObject(
      litePageDriver,
      { items: [src] },
      fileTree
    );

    expect(instances.map(({ path }) => path)).toEqual([
      "",
      "items[0]",
      "items[0].children[0]",
      "items[0].label",
    ]);
  });

  describe("of a class that a getter builds anew inside itself", () => {
    // Deeper than any page here, so a walk that does not end fails its test.
    const TOO_DEEP = 12;
    const child = (memberName: string, componentClassName: string) =>
      ({
        ...component(memberName, componentClassName),
        access: "getter",
      }) as const;
    const model = (className: string, ...members: PomManifest["members"]) => ({
      className,
      members,
      tools: [],
    });
    const pathsOf = async (instance: object, manifest: PomManifest) =>
      (
        await observePageObject(litePageDriver, instance, manifest)
      ).instances.map(({ path }) => path);

    class Menu {
      constructor(
        readonly root: Locator,
        readonly depth = 1
      ) {
        if (depth > TOO_DEEP) throw new Error("The walk went too deep.");
      }
      get submenu() {
        return new Menu(
          this.root.locator("> li > [role=menu]"),
          this.depth + 1
        );
      }
    }
    ayme({ root: (self: Menu) => self.root })(Menu);
    const menuPage: PomManifest = {
      ...model("Page", child("menu", "Menu")),
      components: [model("Menu", child("submenu", "Menu"))],
    };

    it("ends at the second one in a row that is not on the page", async () => {
      const paths = await pathsOf(
        { menu: new Menu(page.locator("#menu")) },
        menuPage
      );

      expect(paths).toEqual(["", "menu", "menu.submenu"]);
    });

    it("reads every one that is on the page, however deep", async () => {
      document.body.innerHTML = `
        <ul role="menu" id="menu"><li>File
          <ul role="menu"><li>Share
            <ul role="menu"><li>By mail</li></ul></li></ul></li></ul>
      `;

      const { instances } = await observePageObject(
        litePageDriver,
        { menu: new Menu(page.locator("#menu")) },
        menuPage
      );

      const found = instances.filter(({ rootCount }) => rootCount === 1);
      expect(found.map(({ path }) => path)).toEqual([
        "menu",
        "menu.submenu",
        "menu.submenu.submenu",
      ]);
    });

    it("reads every one whose root matches several elements, however many match the same number", async () => {
      document.body.innerHTML = `
        <p class="a"></p><p class="a"></p>
        <p class="b"></p><p class="b"></p>
        <p class="c"></p>
      `;
      const chain = ["a", "b", "c", "none"];
      class Item {
        constructor(readonly level = 0) {}
        get root() {
          return page.locator(`.${chain[this.level]}`);
        }
        get next() {
          return new Item(Math.min(this.level + 1, chain.length - 1));
        }
      }
      ayme({ root: (self: Item) => self.root })(Item);

      const paths = await pathsOf(
        { item: new Item() },
        {
          ...model("Page", child("item", "Item")),
          components: [model("Item", child("next", "Item"))],
        }
      );

      expect(paths.at(-1)).toBe("item.next.next.next.next");
    });

    it("ends when a root that matches several elements narrows itself and still matches them", async () => {
      document.body.innerHTML = "<p>One</p><p>Two</p>";
      class Rows {
        constructor(
          readonly root = page.locator("p"),
          readonly depth = 1
        ) {
          if (depth > TOO_DEEP) throw new Error("The walk went too deep.");
        }
        get worded() {
          return new Rows(this.root.filter({ hasText: /\w/ }), this.depth + 1);
        }
      }
      ayme({ root: (self: Rows) => self.root })(Rows);

      const paths = await pathsOf(
        { rows: new Rows() },
        {
          ...model("Page", child("rows", "Rows")),
          components: [model("Rows", child("worded", "Rows"))],
        }
      );

      expect(paths).toEqual(["", "rows", "rows.worded"]);
    });

    it("ends when the getter keeps its answer in a field of its own name", async () => {
      class Lazy extends Menu {
        override get submenu() {
          const value = new Lazy(this.root.locator("ul"), this.depth + 1);
          Object.defineProperty(this, "submenu", { value });
          return value;
        }
      }

      const paths = await pathsOf(
        { menu: new Lazy(page.locator("#menu")) },
        menuPage
      );

      expect(paths).toEqual(["", "menu", "menu.submenu"]);
    });

    it("ends where two that hold each other come back to an element", async () => {
      document.body.innerHTML = '<div id="card"></div><div id="dialog"></div>';
      let built = 0;
      class Card {
        root = page.locator("#card");
        constructor() {
          if (++built > TOO_DEEP) throw new Error("The walk went too deep.");
        }
        get dialog() {
          return new Dialog();
        }
      }
      class Dialog {
        root = page.locator("#dialog");
        get card() {
          return new Card();
        }
      }
      ayme({ root: (self: Card) => self.root })(Card);
      ayme({ root: (self: Dialog) => self.root })(Dialog);

      const paths = await pathsOf(
        { card: new Card() },
        {
          ...model("Page", child("card", "Card")),
          components: [
            model("Card", child("dialog", "Dialog")),
            model("Dialog", child("card", "Card")),
          ],
        }
      );

      expect(paths).toEqual(["", "card", "card.dialog", "card.dialog.card"]);
    });

    it("ends at a root-less one, which sits where the one around it does", async () => {
      let built = 0;
      class Shell {
        constructor() {
          if (++built > TOO_DEEP) throw new Error("The walk went too deep.");
        }
        get shell() {
          return new Shell();
        }
      }

      const paths = await pathsOf(new Shell(), {
        ...model("Shell", child("shell", "Shell")),
        components: [model("Shell", child("shell", "Shell"))],
      });

      expect(paths).toEqual(["", "shell"]);
    });

    it("reads on through a root-less class that repeats between elements, and one of another class at the same element", async () => {
      document.body.innerHTML =
        '<div id="a"><div id="b"><div id="c"></div></div></div>';
      const ids = ["a", "b", "c"];
      class Folder {
        constructor(readonly level = 0) {}
        get root() {
          return page.locator(`#${ids[this.level]}`);
        }
        get header() {
          return rooted(this.root, { label: new Label() });
        }
        get body() {
          return new Body(this.level);
        }
      }
      class Body {
        constructor(readonly level: number) {}
        get folders() {
          return this.level + 1 < ids.length
            ? [new Folder(this.level + 1)]
            : [];
        }
      }
      ayme({ root: (self: Folder) => self.root })(Folder);

      const paths = await pathsOf(
        { folder: new Folder() },
        {
          ...model("Page", child("folder", "Folder")),
          components: [
            model("Folder", child("header", "Header"), child("body", "Body")),
            model("Header", child("label", "Label")),
            model("Body", { ...child("folders", "Folder"), collection: true }),
            label,
          ],
        }
      );

      expect(paths).toContain("folder.header.label");
      expect(paths).toContain(
        "folder.body.folders[0].body.folders[0].header.label"
      );
    });
  });

  it("reads every one of a class that its fields hold, a present one below two that are not on the page included", async () => {
    document.body.innerHTML = '<p id="third"></p>';
    const step = (selector: string, next?: object) =>
      rooted(page.locator(selector), { next });
    const first = step("#first", step("#second", step("#third")));

    const { instances } = await observePageObject(
      litePageDriver,
      { first },
      {
        className: "Wizard",
        members: [component("first", "Step")],
        tools: [],
        components: [
          {
            className: "Step",
            members: [component("next", "Step")],
            tools: [],
          },
        ],
      }
    );

    expect(instances.map(({ path }) => path)).toContain("first.next.next");
  });

  it("lists the roots and members of every instance it walks as targets", async () => {
    document.body.innerHTML = `
      <ul><li id="src">src<ul><li id="lib">lib</li></ul></li></ul>
    `;
    const tree = { items: [item("#src", [item("#lib")])] };

    const { targetSources } = await observePageObject(
      litePageDriver,
      tree,
      fileTree
    );

    const targets = await resolveTargets(litePageDriver, targetSources);
    expect(targets.map(({ path }) => path)).toEqual([
      rootTargetPath("FileTree.items[0]"),
      rootTargetPath("FileTree.items[0].children[0]"),
    ]);
    // Each target's ref names the element the member holds.
    expect(
      await Promise.all(
        targets.map(({ ref }, index) =>
          litePageDriver.names(page.locator(index === 0 ? "#src" : "#lib"), ref)
        )
      )
    ).toEqual([true, true]);
  });
});
