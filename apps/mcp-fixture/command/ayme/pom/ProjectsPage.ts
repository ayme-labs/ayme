import { ayme } from "@ayme-dev/ayme";
import type { Page } from "@playwright/test";

/** The fixture's `projects.html`, present there alone. Its action opens
 * the dialog that `NewProjectDialog` describes. */
@ayme({
  present: (self: ProjectsPage) =>
    new URL(self.page.url()).pathname === "/projects.html",
})
export class ProjectsPage {
  constructor(readonly page: Page) {}

  @ayme.action({ description: "Open the New project dialog." })
  async openNewProjectDialog() {
    await this.page.getByRole("button", { name: "New project" }).click();
  }
}
