import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";

import { FixturePage } from "./FixturePage";

/** SPIKE (recorder Page Objects): the dialog that asks before a message is
 * archived. */
@ayme({ root: (self: ArchiveDialog) => self.root })
export class ArchiveDialog {
  constructor(readonly root: Locator) {}

  @ayme.child
  get question(): Locator {
    return this.root.getByRole("paragraph");
  }

  @ayme.child
  get confirmButton(): Locator {
    return this.root.getByRole("button", { name: "Confirm archive" });
  }

  @ayme.child
  get cancelButton(): Locator {
    return this.root.getByRole("button", { name: "Cancel" });
  }

  @ayme.action({ description: "Archives the message the dialog asks about." })
  async confirm() {
    await this.confirmButton.click();
    await this.root.waitFor({ state: "hidden" });
  }
}

/** SPIKE: one message of the inbox. */
@ayme({ root: (self: InboxMessage) => self.root })
export class InboxMessage {
  constructor(
    readonly root: Locator,
    private readonly archiveDialog: ArchiveDialog
  ) {}

  @ayme.child
  get subject(): Locator {
    return this.root.locator(".subject");
  }

  @ayme.child
  get starButton(): Locator {
    return this.root.getByRole("button", { name: "Star" });
  }

  @ayme.child
  get archiveButton(): Locator {
    return this.root.getByRole("button", { name: "Archive" });
  }

  @ayme.action({ description: "Stars the message, or takes its star away." })
  async toggleStar() {
    await this.starButton.click();
  }

  @ayme.action({
    description:
      "Moves the message to the Archived list, confirming the dialog.",
    destructive: true,
  })
  async archive() {
    await this.archiveButton.click();
    await this.archiveDialog.confirm();
  }
}

/** SPIKE: the inbox of `inbox.html`. */
export class InboxPage extends FixturePage {
  readonly path = "/inbox.html";

  @ayme.child({ description: '"<n> messages", or "1 message".' })
  get count(): Locator {
    return this.page.locator("#count");
  }

  @ayme.child
  get subjectInput(): Locator {
    return this.page.getByRole("textbox", { name: "Subject" });
  }

  @ayme.child
  get addButton(): Locator {
    return this.page.getByRole("button", { name: "Add", exact: true });
  }

  @ayme.child
  get archiveDialog(): ArchiveDialog {
    return new ArchiveDialog(
      this.page.getByRole("dialog", { name: "Archive message" })
    );
  }

  @ayme.collection
  async messages(): Promise<InboxMessage[]> {
    const rows = await this.page
      .getByRole("list", { name: "Messages", exact: true })
      .getByRole("listitem")
      .all();
    const dialog = this.archiveDialog;
    return rows.map((row) => new InboxMessage(row, dialog));
  }

  @ayme.collection
  get archived(): Locator {
    return this.page
      .getByRole("list", { name: "Archived messages" })
      .getByRole("listitem");
  }

  @ayme.action({ description: "A new message joins the end of the inbox." })
  async addMessage(subject: string) {
    await this.subjectInput.fill(subject);
    await this.addButton.click();
  }
}
