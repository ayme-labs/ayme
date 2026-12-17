import { ayme } from "@ayme-dev/ayme";

import { PanelPart } from "./PanelPart";

export type LensName = "Page" | "Model" | "Tools";

// The lenses share the navigator's root, so only this tells them apart.
const shown = (self: LensPart) => self.isShown();

/**
 * One lens's tree in the navigator, on the navigator's root. It is present
 * while the navigator shows it, so its tools are listed only then.
 */
@ayme({ present: shown })
export abstract class LensPart extends PanelPart {
  abstract readonly lens: LensName;

  /** Whether its lens is selected and no search replaces its tree. */
  async isShown(): Promise<boolean> {
    // The reads below would wait out the action limit for an absent navigator.
    if (!(await this.root.isVisible())) return false;
    const selected = await this.root
      .getByRole("radiogroup", { name: "Lens" })
      .getByRole("radio", { name: this.lens, exact: true })
      .getAttribute("aria-checked");
    if (selected !== "true") return false;
    const query = await this.root.getByRole("searchbox").inputValue();
    return query.trim() === "";
  }
}
