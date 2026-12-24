import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";

/** One product of the shop's list. */
@ayme({ root: (self: ProductCard) => self.root })
export class ProductCard {
  constructor(readonly root: Locator) {}

  @ayme.child
  get name(): Locator {
    return this.root.getByRole("heading");
  }

  @ayme.child
  get price(): Locator {
    return this.root.getByTestId("price");
  }

  @ayme.action({ description: "Put this product in the basket." })
  async addToBasket(options: { times?: number } = {}) {
    for (let added = 0; added < (options.times ?? 1); added++)
      await this.root.getByRole("button", { name: "Add to basket" }).click();
  }
}
