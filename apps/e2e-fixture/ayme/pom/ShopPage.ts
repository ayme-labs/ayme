import { ayme } from "@ayme-dev/ayme";
import type { Locator, Screen } from "e2e";

import { ProductCard } from "./ProductCard";

@ayme
export class ShopPage {
  constructor(private readonly screen: Screen) {}

  @ayme.child
  get heading(): Locator {
    return this.screen.getByRole("heading", { level: 1 });
  }

  @ayme.child
  get search(): Locator {
    return this.screen.getByLabel("Search");
  }

  @ayme.collection({ description: "What the shop sells, as searched." })
  async products(): Promise<ProductCard[]> {
    const cards = this.screen
      .getByRole("list", "Products")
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
    await this.screen.getByRole("link", "Help").tap();
  }

  @ayme.action({ description: "Place the order; the shop asks first." })
  async order() {
    await this.screen.getByRole("button", "Order").tap();
  }
}
