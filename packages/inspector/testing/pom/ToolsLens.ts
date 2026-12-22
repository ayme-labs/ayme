import type { Locator } from "@playwright/test";

import { LensPart } from "./LensPart";

/** How the Tools lens labels its groups. */
export type ToolGroupLabel =
  "Page Object Tools" | "WebMCP Tools" | "Agent Tools";

const groupLabels: readonly ToolGroupLabel[] = [
  "Page Object Tools",
  "WebMCP Tools",
  "Agent Tools",
];

/** The Tools lens's tree: the live tools, grouped. */
export class ToolsLens extends LensPart {
  readonly lens = "Tools";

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
    // The tools under one heading are a list item too, around the tool's own.
    return this.root
      .getByRole("listitem")
      .filter({
        has: this.root.page().getByRole("button", { name, exact: true }),
      })
      .last();
  }

  /**
   * The headings over the tools of the groups where some can't run, with the
   * names of the tools under each.
   */
  async verdicts(): Promise<[heading: string, tools: string[]][]> {
    return this.root
      .getByRole("heading", { level: 4 })
      .evaluateAll((headings) =>
        headings.map((heading): [string, string[]] => [
          heading.textContent,
          [...heading.nextElementSibling!.querySelectorAll("[aria-label]")].map(
            (tool) => tool.getAttribute("aria-label")!
          ),
        ])
      );
  }

  /**
   * The listed tools' names, by group, for the groups that list any, in the
   * order the lens lists the groups.
   */
  async listed(): Promise<Partial<Record<ToolGroupLabel, string[]>>> {
    const listed: Partial<Record<ToolGroupLabel, string[]>> = {};
    for (const list of await this.root.getByRole("list").all()) {
      const name = await list.getAttribute("aria-label");
      const label = groupLabels.find((candidate) => candidate === name);
      if (!label) continue;
      const names = await list
        .getByRole("button")
        .evaluateAll((tools) =>
          tools.map((tool) => tool.getAttribute("aria-label")!)
        );
      if (names.length > 0) listed[label] = names;
    }
    return listed;
  }
}
