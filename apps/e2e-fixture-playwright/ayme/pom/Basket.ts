import { ayme } from "@ayme-dev/ayme";
import type { Locator, Page } from "@playwright/test";

const canClear = async (self: Basket) =>
  (await self.lines.count()) > 0 || "The basket is empty";

@ayme({ root: (self: Basket) => self.root })
export class Basket {
  constructor(private readonly page: Page) {}

  get root(): Locator {
    return this.page.getByRole("region", { name: "Basket" });
  }

  @ayme.collection
  get lines(): Locator {
    return this.root.getByRole("listitem");
  }

  @ayme.child
  get total(): Locator {
    return this.root.getByRole("status");
  }

  @ayme.action({
    description: "Take everything out of the basket.",
    available: canClear,
    destructive: true,
  })
  async clear() {
    await this.root.getByRole("button", { name: "Clear basket" }).click();
  }
}
