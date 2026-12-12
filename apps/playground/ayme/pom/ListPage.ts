import { ayme } from "@ayme-dev/ayme";
import type { Locator, Page } from "@playwright/test";
import { ArchiveDialog } from "./ArchiveDialog";
import { ListItem } from "./ListItem";

@ayme
export class ListPage {
  constructor(readonly page: Page) {}

  @ayme.child
  get archiveDialog(): ArchiveDialog {
    return new ArchiveDialog(
      this.page.getByRole("dialog", { name: "Archive item" })
    );
  }

  @ayme.child
  get newItemInput(): Locator {
    return this.page.getByRole("textbox", { name: "New item" });
  }

  @ayme.child
  get addItemButton(): Locator {
    return this.page.getByRole("button", { name: "Add item" });
  }

  /** What the app says when it refuses a new item's name. */
  private get newItemError(): Locator {
    return this.page
      .getByRole("form", { name: "Add a list item" })
      .getByRole("alert");
  }

  private get itemRows(): Locator {
    return this.page
      .getByRole("list", { name: "Active items" })
      .getByRole("listitem");
  }

  @ayme.collection
  async items(): Promise<ListItem[]> {
    const rows = await this.itemRows.all();
    const archiveDialog = this.archiveDialog;
    return rows.map((row) => new ListItem(row, archiveDialog));
  }

  @ayme.action({ description: "A new item joins the end of the active list." })
  async addItem(text: string) {
    await this.newItemInput.fill("");
    await this.newItemInput.pressSequentially(text);
    await this.addItemButton.click();
    if (await this.newItemError.isVisible())
      throw new Error(await this.newItemError.innerText());
  }
}
