import { ayme } from "@ayme-dev/ayme";
import type { Page } from "@playwright/test";
import { ArchiveDialog } from "./ArchiveDialog";
import { ListItem } from "./ListItem";
import { NewItemForm } from "./NewItemForm";

@ayme
export class ListPage {
  constructor(readonly page: Page) {}

  @ayme.child
  get newItemForm(): NewItemForm {
    return new NewItemForm(this.page.getByTestId("new-item-form"));
  }

  @ayme.child
  get archiveDialog(): ArchiveDialog {
    return new ArchiveDialog(this.page.getByTestId("archive-dialog"));
  }

  @ayme.collection
  async items(): Promise<ListItem[]> {
    // By test id: a role would find no row behind a layer that hides the page.
    const rows = await this.page.getByTestId("row").all();
    return rows.map((row) => new ListItem(row, this.archiveDialog));
  }
}
