import { ayme } from "@ayme-dev/ayme";

import { FixturePage } from "./FixturePage";

/** A page that acts on the press itself, so that no click follows it. */
export class PressActsPage extends FixturePage {
  readonly path = "/press-acts.html";

  @ayme.child({
    description:
      "Lists the cities that start with what is typed; an option is picked on the press.",
  })
  get city() {
    return this.page.getByRole("textbox", { name: "City" });
  }

  @ayme.child
  get cities() {
    return this.page.getByRole("listbox", { name: "Cities" });
  }

  cityOption(name: string) {
    return this.page.getByRole("option", { name });
  }

  @ayme.child({ description: "Goes to the arrival page on the press." })
  get goButton() {
    return this.page.getByRole("button", { name: "Go" });
  }

  @ayme.child({ description: "Removes itself on the press." })
  get dismissButton() {
    return this.page.getByRole("button", { name: "Dismiss" });
  }

  @ayme.child({ description: "What the last press did." })
  get status() {
    return this.page.getByRole("status");
  }

  @ayme.child({ description: "Draggable, with nothing that takes a drop." })
  get dragMe() {
    return this.page.getByText("Drag me");
  }
}
