import { ayme } from "@ayme-dev/ayme";
import type { Locator } from "@playwright/test";

import { PanelPart } from "./PanelPart";
import { RunCard } from "./RunCard";

export type ModelDetailSection =
  "On this page" | "Actions" | "Children" | "Tools";

/**
 * The Model lens's detail: the page, a Page Object or a Page Object Model.
 * Each shows a title, then sections: the Page Objects on the page, the
 * actions (run through the run slot) and the children; the page shows its
 * page-wide tools.
 */
export class ModelDetailView extends PanelPart {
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

  /**
   * The title, e.g. "ListPage.items[0]: ListItem" for a Page Object: its
   * path, then its class.
   */
  @ayme.child
  get title(): Locator {
    return this.root.getByRole("heading", { level: 3 });
  }

  /**
   * The link from a Page Object or a child Page Object to its model: the
   * class name in its title.
   */
  @ayme.child
  get modelLink(): Locator {
    return this.title.getByRole("button");
  }

  /**
   * The element folded under a Page Object selected by its root's ref,
   * which opens it.
   */
  @ayme.child
  get elementToggle(): Locator {
    return this.root
      .getByRole("region", { name: "Element" })
      .getByRole("button", { name: /^Element · / });
  }

  @ayme.action({
    description:
      "Opens the element folded under a Page Object selected by its root's ref.",
  })
  async showElement() {
    if ((await this.elementToggle.getAttribute("aria-expanded")) !== "true")
      await this.elementToggle.click();
  }

  /** The run cards of a Page Object's actions, each with its head and its
   * form closed until opened. */
  @ayme.collection
  async actionCards(): Promise<RunCard[]> {
    return (await this.root.getByRole("form").all()).map(
      (card) => new RunCard(card, this.portalRoot)
    );
  }

  /** The mark of something not on the page. */
  @ayme.child
  get notPresentMark(): Locator {
    return this.root.getByText("Not present", { exact: true });
  }

  /** Why a Page Object is not on the page when a read of it failed, under the title. */
  @ayme.child
  get headThrew(): Locator {
    return this.root.locator("[data-head-threw]");
  }

  /** A Page Object's "Part of" link to the Page Object it belongs to. */
  @ayme.child
  get ownerLink(): Locator {
    return this.root.getByRole("button", { name: /^Open its owner / });
  }

  section(name: ModelDetailSection): Locator {
    return this.root.getByRole("region", { name, exact: true });
  }

  /**
   * A child, by name. It highlights on the page while hovered, if it is
   * there. Clicking a child Page Object opens its page; clicking a simple
   * child pins it, and clicking it again unpins it.
   */
  member(name: string): Locator {
    return this.section("Children").getByLabel(name, { exact: true });
  }

  /** "Locator" or "Page object": what a child's icon says it is. */
  async memberIcon(name: string) {
    return this.member(name)
      .locator("svg[aria-label]")
      .getAttribute("aria-label");
  }

  /**
   * What a child is and what the page probe found, e.g. "1 match" for a
   * locator, "ArchiveDialog · Not present" for a child Page Object missing.
   */
  async memberDescription(name: string) {
    return this.member(name).getAttribute("aria-description");
  }

  /** The description a child's declaration gives, under its name. */
  memberNote(name: string): Locator {
    return this.member(name).locator("[data-note]");
  }

  /** Why a child is not on the page when its read failed, under its name. */
  memberThrew(name: string): Locator {
    return this.member(name).locator("[data-threw]");
  }

  /** Whether a simple child is pinned: kept outlined, with Runs on it. */
  async memberPinned(name: string): Promise<boolean> {
    return (await this.member(name).getAttribute("aria-pressed")) === "true";
  }

  /** A Page Object listed under "On this page", by path. */
  instance(path: string): Locator {
    return this.section("On this page").getByRole("button", {
      name: path,
      exact: true,
    });
  }

  /** An action shown, dimmed, because its Page Object isn't on the page. */
  offPageAction(name: string): Locator {
    return this.section("Actions").getByRole("group", { name, exact: true });
  }

  /** Whether an off-page action shows the destructive mark. */
  async offPageActionMarkedDestructive(name: string): Promise<boolean> {
    return (
      (await this.offPageAction(name)
        .locator("[data-destructive-mark]")
        .count()) > 0
    );
  }
}
