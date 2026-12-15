import { ayme } from "@ayme-dev/ayme";

import { FixturePage } from "./FixturePage";

export class ListPage extends FixturePage {
  readonly path = "/list.html";

  @ayme.child({
    description:
      'Asks "Delete Milk?" in a confirm dialog, and deletes Milk on OK.',
  })
  get deleteButton() {
    return this.page.getByRole("button", { name: "Delete" });
  }

  @ayme.child({ description: 'How many items the list holds: "<n> item(s)".' })
  get itemCount() {
    return this.page.locator("#count");
  }
}
