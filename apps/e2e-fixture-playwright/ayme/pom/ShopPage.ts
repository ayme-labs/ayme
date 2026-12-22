import { ayme } from "@ayme-dev/ayme";
import type { Locator, Page } from "@playwright/test";

import { ProductCard } from "./ProductCard";

@ayme
export class ShopPage {
  constructor(private readonly page: Page) {}

  @ayme.child
  get heading(): Locator {
    return this.page.getByRole("heading", { level: 1 });
  }

  @ayme.child
  get search(): Locator {
    return this.page.getByLabel("Search");
  }

  @ayme.collection({ description: "What the shop sells, as searched." })
  async products(): Promise<ProductCard[]> {
    const cards = this.page
      .getByRole("list", { name: "Products" })
      .getByRole("listitem");
    return (await cards.all()).map((card) => new ProductCard(card));
  }

  @ayme.action({
    description: "Show only the products whose name has the text.",
  })
  async searchFor(text: string) {
    await this.search.fill(text);
  }

  @ayme.action({ description: "Open the help page, in a tab of its own." })
  async openHelp() {
    await this.page.getByRole("link", { name: "Help" }).click();
  }

  @ayme.action({ description: "Place the order; the shop asks first." })
  async order() {
    await this.page.getByRole("button", { name: "Order" }).click();
  }
}
