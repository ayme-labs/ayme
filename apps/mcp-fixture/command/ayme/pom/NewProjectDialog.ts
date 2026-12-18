import { ayme } from "@ayme-dev/ayme";
import type { Locator, Page } from "@playwright/test";

/** The dialog `ProjectsPage.openNewProjectDialog` opens on
 * `projects.html`, which is on no page before. */
@ayme({ root: (self: NewProjectDialog) => self.root })
export class NewProjectDialog {
  constructor(private readonly page: Page) {}

  get root(): Locator {
    return this.page.getByRole("dialog", { name: "New project" });
  }

  @ayme.child
  get name(): Locator {
    return this.root.getByRole("textbox", { name: "Name" });
  }

  @ayme.action({ description: "Type the project's name." })
  async fill(name: string) {
    await this.name.fill(name);
  }

  @ayme.action({ description: "Create the project." })
  async submit() {
    await this.root.getByRole("button", { name: "Create" }).click();
  }
}
