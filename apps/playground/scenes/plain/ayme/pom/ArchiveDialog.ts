import { AppComponent } from "./AppComponent";

export class ArchiveDialog extends AppComponent {
  async confirm() {
    await this.root.waitFor({ state: "visible" });
    await this.root.getByTestId("confirm-archive").click();
    await this.root.waitFor({ state: "hidden" });
  }
}
