import { ayme } from "@ayme-dev/ayme";
import type { Page } from "@playwright/test";

/** The same typing as `NewItemForm.add` without a root, as the playground's own `ListPage.addItem`: reach never judges it. */
@ayme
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
