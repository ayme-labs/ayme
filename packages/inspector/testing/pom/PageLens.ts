import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";

import { LensPart } from "./LensPart";

/** The Page lens in the navigator: the Page Objects on the page as a tree under the page itself. */
export class PageLens extends LensPart {
  readonly lens = "Page";

  /** The object tree. */
  @ayme.child
  get objectTree(): Locator {
    return this.root.getByRole("tree", { name: "Page objects" });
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
    return (
      (await item.getAttribute("aria-description"))?.startsWith(
        "Not present"
      ) ?? false
    );
  }

  /**
   * What an object not on the page says when pointed at: "Not present", and
   * why when Page Object Code threw.
   */
  async notOnPageText(item: Locator) {
    return item.getAttribute("aria-description");
  }
}
