import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";

import { PanelPart } from "./PanelPart";
import { RunCard } from "./RunCard";
import { WhatTheModelSees } from "./WhatTheModelSees";

/** A tool's page in the detail pane. */
export class ToolPage extends PanelPart {
  /**
   * @param detail the detail pane.
   * @param portalRoot an element holding the Inspector's portal, where the
   *   run card's dropdowns open.
   */
  constructor(
    detail: Locator,
    private readonly portalRoot: Locator
  ) {
    super(detail.locator("article[data-tool-page]"));
  }

  @ayme.child
  get modelSees(): WhatTheModelSees {
    return new WhatTheModelSees(this.root);
  }

  /** The tool's run card. */
  @ayme.child
  get card(): RunCard {
    return new RunCard(this.root.getByRole("form"), this.portalRoot);
  }

  /** The tool's name. */
  @ayme.child
  get title(): Locator {
    return this.root.getByRole("heading", { level: 2 });
  }

  /** The mark beside its name of a tool marked destructive. */
  @ayme.child
  get destructiveMark(): Locator {
    return this.root.locator(
      ":scope > div:first-child > [data-destructive-mark]"
    );
  }

  /** Its description; a tool without one shows none. */
  @ayme.child
  get description(): Locator {
    return this.root.locator(":scope > p");
  }

  /** What kind of tool it is, e.g. "Page Object Tool" or "Agent Tool". */
  @ayme.child
  get kind(): Locator {
    return this.root.locator("[data-tool-kind]");
  }

  /**
   * A Page Object Tool's link to its Page Object Model: the class name its
   * title starts with, e.g. the `ListItem` of `ListItem.archive`.
   */
  @ayme.child
  get modelLink(): Locator {
    return this.title.getByRole("button");
  }

  /** Its description's text, or "" for a tool without one. */
  async descriptionText(): Promise<string> {
    return (await this.description.count())
      ? ((await this.description.textContent()) ?? "")
      : "";
  }
}
