import type { On, Tab } from "../tab";

/**
 * The fixture page as the e2e suite reads it: a copy, on e2e's `screen`, of
 * the members of `pom/ListPage.ts` the suite uses. That class stays the
 * Page Object the tests' Session runs.
 */
export class ListPage {
  constructor(private readonly tab: Tab) {}

  get newItemInput(): On {
    return this.tab.on((screen) => screen.getByRole("textbox", "New item"));
  }

  get addItemButton(): On {
    return this.tab.on((screen) => screen.getByRole("button", "Add item"));
  }

  get clearButton(): On {
    return this.tab.on((screen) => screen.getByRole("button", "Clear"));
  }

  async addItem(text: string) {
    await this.newItemInput.fill(text);
    await this.addItemButton.click();
  }

  /** Takes the Add item button off the page, so a tool that presses it fails. */
  async removeAddItemButton() {
    await this.tab.front();
    await this.tab.browser.evaluate(() => {
      [...document.querySelectorAll("main button")]
        .find((button) => button.textContent?.trim() === "Add item")
        ?.remove();
      return null;
    });
  }

  get items(): On {
    return this.tab.on((screen) =>
      screen.getByRole("list", "Items").getByRole("listitem")
    );
  }
}
