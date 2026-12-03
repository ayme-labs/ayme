import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";

import { PanelPart } from "./PanelPart";

/** The Page lens's two trees, as its switch names them. */
export type PageTreeName = "Page Objects" | "Page Structure";

/**
 * The Page lens in the navigator: the Page Objects on the page as a tree
 * under the page itself, or, while WebMCP is on, the page's structure, which
 * {@link Inspector.structure} reads. The switch beside search flips between
 * the two.
 */
export class PageLens extends PanelPart {
  constructor(root: Locator) {
    super(root);
  }

  /** The object tree. */
  @ayme.child
  get objectTree(): Locator {
    return this.root.getByRole("tree", { name: "Page objects" });
  }

  /** The switch between the two trees; there is none while WebMCP is off. */
  @ayme.child
  get treeSwitch(): Locator {
    return this.root.getByRole("button", { name: /^View: / });
  }

  /** The tree that shows, as the switch names it. */
  async shownTree(): Promise<PageTreeName> {
    const name = (await this.treeSwitch.getAttribute("aria-label")) ?? "";
    return name.startsWith("View: Page Structure.")
      ? "Page Structure"
      : "Page Objects";
  }

  @ayme.action({
    description:
      "Shows one of the Page lens's trees: Page Objects or Page Structure.",
  })
  async showTree(name: PageTreeName) {
    // Without the switch, while WebMCP is off, the Page Objects show.
    if (name === "Page Objects" && (await this.treeSwitch.count()) === 0)
      return;
    if ((await this.shownTree()) !== name) await this.treeSwitch.click();
  }

  /** An object in the tree, by its path, e.g. "ListPage.items[1]", or "Page /" for the page. */
  object(path: string): Locator {
    return this.objectTree.getByRole("treeitem", { name: path, exact: true });
  }

  /** Whether an object shows its children; null when it has none. */
  async isOpen(path: string): Promise<boolean | null> {
    const expanded = await this.object(path).getAttribute("aria-expanded");
    return expanded === null ? null : expanded === "true";
  }

  /** The paths of the objects the tree shows, in order. */
  async objectPaths(): Promise<string[]> {
    const items = await this.objectTree.getByRole("treeitem").all();
    const paths = await Promise.all(
      items.map((item) => item.getAttribute("aria-label"))
    );
    return paths.map((path) => path ?? "");
  }

  /** Whether an object's row has keyboard focus. */
  async hasFocus(path: string): Promise<boolean> {
    return this.object(path).evaluate(
      (row) => (row.getRootNode() as Document).activeElement === row
    );
  }

  @ayme.action({
    description: "Opens or closes an object in the tree with its chevron.",
  })
  async toggleObject(path: string) {
    await this.object(path).locator("[data-toggle]").click();
  }

  @ayme.action({
    description: "Presses a key on an object in the tree, e.g. ArrowRight.",
  })
  async pressOnObject(path: string, key: string) {
    await this.object(path).press(key);
  }

  /** Whether an object is marked as not on the page. */
  async isNotOnPage(item: Locator) {
    return (await item.getAttribute("aria-description")) === "Not present";
  }
}
