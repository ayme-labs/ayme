import { ayme } from "@ayme-dev/ayme";

import { FixturePage } from "./FixturePage";

/** A page that writes arrays as Prototype.js 1.6 does, which breaks
 * Playwright's reports of what a person does on it. */
export class LegacyPage extends FixturePage {
  readonly path = "/legacy.html";

  @ayme.child
  get cartLink() {
    return this.page.getByRole("link", { name: "Go to the cart" });
  }
}
