import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";
import { AppComponent } from "./AppComponent";
import type { ArchiveDialog } from "./ArchiveDialog";

export class ListItem extends AppComponent {
  constructor(
    root: Locator,
    private readonly archiveDialog: ArchiveDialog
  ) {
    super(root);
  }

  @ayme.child
  get name(): Locator {
    return this.root.getByTestId("name");
  }

  @ayme.action({
    description: "An archived item can't be restored.",
    destructive: true,
  })
  async archive() {
    await this.root.getByTestId("archive").click();
    await this.archiveDialog.confirm();
  }
}
