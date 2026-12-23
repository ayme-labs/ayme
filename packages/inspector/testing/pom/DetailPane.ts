import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";

import { ModelDetailView } from "./ModelDetailView";
import { PanelPart } from "./PanelPart";
import { RunCard } from "./RunCard";
import { ToolPage } from "./ToolPage";

/** The detail pane: the view of what's selected, with its run cards. */
export class DetailPane extends PanelPart {
  /**
   * @param root the detail pane.
   * @param portalRoot an element holding the Inspector's portal, where a run
   *   card's dropdowns open.
   */
  constructor(
    root: Locator,
    private readonly portalRoot: Locator
  ) {
    super(root);
  }

  /** The Model lens's view of the page, a Page Object or a model. */
  @ayme.child
  get model(): ModelDetailView {
    return new ModelDetailView(this.root, this.portalRoot);
  }

  /** A tool's page, from the Tools lens. */
  @ayme.child
  get toolPage(): ToolPage {
    return new ToolPage(this.root, this.portalRoot);
  }

  /**
   * A run card, by its action's name, e.g. "addItem". Without a name, the
   * view's only run card, as on a tool's own view.
   */
  runCard(action?: string): RunCard {
    return new RunCard(
      action === undefined
        ? this.root.getByRole("form")
        : this.root.getByRole("form", { name: action, exact: true }),
      this.portalRoot
    );
  }
}
