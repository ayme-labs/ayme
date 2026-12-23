import { ayme } from "@ayme-dev/ayme";
import type { Page } from "@playwright/test";
import { noLayer } from "./noLayer";

/** The same typing as `NewItemForm.add` without a root, as the playground's own `ListPage.addItem`: reach never judges it. */
@ayme({ available: (self: QuickAdd) => noLayer(self.page) })
export class QuickAdd {
  constructor(readonly page: Page) {}

  @ayme.action
  async add(text: string) {
    const input = this.page.getByTestId("new-item");
    await input.fill("");
    await input.pressSequentially(text);
    await this.page.getByTestId("add-item").click();
  }
}
