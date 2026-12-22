import { ayme } from "@ayme-dev/ayme";
import { AppComponent } from "./AppComponent";

export class NewItemForm extends AppComponent {
  @ayme.action({ description: "A new item joins the end of the active list." })
  async add(text: string) {
    const input = this.root.getByTestId("new-item");
    await input.fill("");
    await input.pressSequentially(text);
    await this.root.getByTestId("add-item").click();
  }
}
