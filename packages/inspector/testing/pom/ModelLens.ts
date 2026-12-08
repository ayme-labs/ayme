import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";

import { PanelPart } from "./PanelPart";

/** The Model lens's tree in the navigator: the Page Object Models the page knows. */
export class ModelLens extends PanelPart {
  constructor(root: Locator) {
    super(root);
  }

  /** The Page Object Model list. */
  @ayme.child
  get modelList(): Locator {
    return this.root.getByRole("list", { name: "Page object models" });
  }

  @ayme.collection
  get models(): Locator {
    return this.modelList.getByRole("button");
  }

  /** A Page Object Model in the list, by class name. */
  model(className: string): Locator {
    return this.modelList.getByRole("button", { name: className, exact: true });
  }

  /** The class names in the model list, in order. */
  async modelNames(): Promise<string[]> {
    const names = await Promise.all(
      (await this.models.all()).map((model) => model.getAttribute("aria-label"))
    );
    return names.map((name) => name ?? "");
  }

  /** Whether a model is marked as having no Page Object on the page. */
  async isNotOnPage(item: Locator) {
    return (await item.getAttribute("aria-description")) === "Not present";
  }
}
