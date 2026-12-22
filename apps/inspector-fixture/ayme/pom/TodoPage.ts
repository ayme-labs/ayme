import { ayme } from "@ayme-dev/ayme";
import type { Locator, Page } from "@playwright/test";

import { AppComponent } from "./AppComponent";

/** Throws on the page opened as `/models.html?broken`, whose tests check how
 * the Inspector shows Page Object Code that threw. */
function breaksOn(url: string, what: string) {
  if (new URL(url).searchParams.has("broken"))
    throw new Error(`${what} is broken on purpose`);
}

/**
 * The model fixture's Page Object: a to-do list whose items are child Page
 * Objects, and an archive dialog that is not on the page.
 */
@ayme
export class TodoPage {
  constructor(private readonly page: Page) {}

  @ayme.child
  get archiveDialog(): ArchiveDialog {
    return new ArchiveDialog(this.page.locator("#todo-archive"));
  }

  @ayme.child
  get newItemInput(): Locator {
    return this.page.locator("#todo-new");
  }

  @ayme.child
  get addItemButton(): Locator {
    breaksOn(this.page.url(), "the add button");
    return this.page.locator("#todo-add");
  }

  private get rows(): Locator {
    return this.page.locator("#todo-items > li");
  }

  @ayme.collection
  async items(): Promise<TodoItem[]> {
    return (await this.rows.all()).map((row) => new TodoItem(row));
  }

  @ayme.action
  async addItem(text: string) {
    await this.newItemInput.fill(text);
    await this.addItemButton.click();
  }
}

const archivable = (item: TodoItem) => {
  breaksOn(item.root.page().url(), "archiving");
  return true;
};

export class TodoItem extends AppComponent {
  constructor(root: Locator) {
    super(root);
  }

  @ayme.child
  get archiveButton(): Locator {
    return this.root.locator(".todo-archive");
  }

  @ayme.action({ available: archivable })
  async archive() {
    await this.archiveButton.click();
  }
}

const dialogShows = (dialog: ArchiveDialog) => {
  breaksOn(dialog.root.page().url(), "the dialog");
  return true;
};

@ayme({ present: dialogShows })
export class ArchiveDialog extends AppComponent {
  constructor(root: Locator) {
    super(root);
  }

  @ayme.child
  get confirmButton(): Locator {
    return this.root.locator(".todo-confirm");
  }
}
