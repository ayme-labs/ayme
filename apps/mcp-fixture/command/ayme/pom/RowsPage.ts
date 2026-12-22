import { ayme } from "@ayme-dev/ayme";
import type { Locator, Page } from "@playwright/test";

/**
 * The fixture's `rows.html`, present there alone: a page as large as its
 * address asks for. Its action clicks the button that counts its clicks. The
 * rows are no Page Objects, as on most pages an agent meets.
 */
@ayme({
  present: (self: RowsPage) =>
    new URL(self.page.url()).pathname === "/rows.html",
})
export class RowsPage {
  constructor(readonly page: Page) {}

  @ayme.child
  get count(): Locator {
    return this.page.getByRole("status");
  }

  @ayme.action({ description: "Click the button that counts its clicks." })
  async click() {
    await this.page.getByRole("button", { name: "Count" }).click();
  }
}
