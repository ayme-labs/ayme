import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";

import { ModelLens } from "./ModelLens";
import { PageLens } from "./PageLens";
import { PanelPart } from "./PanelPart";
import { ToolsLens } from "./ToolsLens";

export type LensName = "Page" | "Model" | "Tools";

/**
 * The navigator: search, the active lens's control beside it, the lens
 * switcher and the active lens's tree. Each lens's own page object works
 * inside {@link Navigator.root}.
 */
export class Navigator extends PanelPart {
  /** The Page lens's tree, while that lens is shown. */
  @ayme.child
  get page(): PageLens {
    return new PageLens(this.root);
  }

  /** The Model lens's tree, while that lens is shown. */
  @ayme.child
  get model(): ModelLens {
    return new ModelLens(this.root);
  }

  /** The Tools lens's tree, while that lens is shown. */
  @ayme.child
  get tools(): ToolsLens {
    return new ToolsLens(this.root);
  }

  @ayme.child
  get searchBox(): Locator {
    return this.root.getByRole("searchbox");
  }

  @ayme.collection
  get searchResults(): Locator {
    return this.root
      .getByRole("list", { name: "Search results" })
      .getByRole("button");
  }

  @ayme.child
  get noResults(): Locator {
    return this.root.getByText("Nothing matches.");
  }

  lens(name: LensName): Locator {
    return this.root
      .getByRole("radiogroup", { name: "Lens" })
      .getByRole("radio", { name, exact: true });
  }

  @ayme.action({ description: "Shows a lens: Page, Model or Tools." })
  async showLens(name: LensName) {
    await this.lens(name).click();
  }

  @ayme.action({
    description:
      "Shows the page's structure: the Page lens's Page Structure tree, while WebMCP is on.",
  })
  async showStructure() {
    await this.showLens("Page");
    await this.page.showTree("Page Structure");
  }

  @ayme.action({
    description:
      "Shows the Page Objects on the page: the Page lens's Page Objects tree.",
  })
  async showObjects() {
    await this.showLens("Page");
    await this.page.showTree("Page Objects");
  }

  @ayme.action({ description: "Searches every lens." })
  async search(query: string) {
    await this.searchBox.fill(query);
  }

  /** A search result, by its label. */
  result(label: string): Locator {
    return this.searchResults.filter({ hasText: label });
  }

  /** An entry in the active lens's tree, by its text. */
  item(text: string): Locator {
    return this.root.getByRole("button", { name: text, exact: true });
  }
}
