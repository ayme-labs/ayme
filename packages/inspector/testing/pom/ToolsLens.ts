import type { Locator } from "@playwright/test";

import { PanelPart } from "./PanelPart";

/** How the Tools lens labels its groups. */
export type ToolGroupLabel =
  "Page Object Tools" | "Peek Tools" | "Custom Tools" | "Browser Tools";

const groupLabels: readonly ToolGroupLabel[] = [
  "Page Object Tools",
  "Peek Tools",
  "Custom Tools",
  "Browser Tools",
];

/** The Tools lens's tree: the live tools, grouped. */
export class ToolsLens extends PanelPart {
  /** One group's list. */
  group(label: ToolGroupLabel): Locator {
    return this.root.getByRole("list", { name: label, exact: true });
  }

  /** A tool's entry, by name. Pressing it opens the tool's page. */
  tool(name: string): Locator {
    return this.root.getByRole("button", { name, exact: true });
  }

  /** A tool's row in its group's list. */
  row(name: string): Locator {
    return this.root.getByRole("listitem").filter({
      has: this.root.page().getByRole("button", { name, exact: true }),
    });
  }

  /** The listed tools' names, by group, for the groups that list any. */
  async listed(): Promise<Partial<Record<ToolGroupLabel, string[]>>> {
    const listed: Partial<Record<ToolGroupLabel, string[]>> = {};
    for (const label of groupLabels) {
      const names = await this.group(label)
        .getByRole("button")
        .allTextContents();
      if (names.length > 0) listed[label] = names;
    }
    return listed;
  }
}
