import { ayme } from "@ayme-dev/ayme";
import { AppComponent } from "./AppComponent";

// The dialog must not block itself.
@ayme({ available: () => true })
export class ArchiveDialog extends AppComponent {
  async confirm() {
    await this.root.waitFor({ state: "visible" });
    await this.root.getByTestId("confirm-archive").click();
    await this.root.waitFor({ state: "hidden" });
  }
}
