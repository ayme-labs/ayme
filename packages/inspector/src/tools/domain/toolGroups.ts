import { pageObjectsToolName } from "../../runs/domain";
import type { Judged } from "./availability";

/** Where a tool comes from, as the runtime groups it. */
export type ToolGroup = "pageObject" | "agent" | "webmcp";

/**
 * A live tool: one the panel can run now, because its Page Object is on the
 * page.
 */
export type LiveTool = {
  name: string;
  agentDescription?: string;
  inputSchema: unknown;
  group: ToolGroup;
  /** For a Page object tool: the Page Object Model whose action it is. */
  className?: string;
  /** Its author marked it destructive: a call cannot be undone. */
  destructive?: true;
  /** Whether a call would run it now (ADR-0062). */
  available?: boolean;
  /** Why it would not, when there is a reason. */
  reason?: string;
  /** For a rooted action: whether it would run on each item on the page. */
  items?: readonly Judged[];
};

/**
 * The groups the Tools lens lists. `page_objects` joins the Page Object
 * Tools; any other Agent tool keeps a group of its own.
 */
export type ListedGroup = ToolGroup;

/** The group the Tools lens lists a tool in. */
export function listedGroup(tool: Pick<LiveTool, "name" | "group">) {
  // Tool names are unique, so only the agent tool can be named page_objects.
  return tool.name === pageObjectsToolName ? "pageObject" : tool.group;
}

/** The Inspector's label for each group. They are UI labels, not glossary terms. */
export const toolGroupLabels: Record<ListedGroup, string> = {
  pageObject: "Page Object Tools",
  webmcp: "WebMCP Tools",
  agent: "Agent Tools",
};

// Stryker disable StringLiteral: display labels, a lookup table.
/** What one tool of each group is called on its page. */
export const toolKindLabels: Record<ListedGroup, string> = {
  pageObject: "Page Object Tool",
  webmcp: "WebMCP Tool",
  agent: "Agent Tool",
};
// Stryker restore StringLiteral

const groupOrder: readonly ListedGroup[] = ["pageObject", "webmcp", "agent"];

/** One group of the Tools lens. */
export type ToolGroupListing = {
  group: ListedGroup;
  label: string;
  tools: LiveTool[];
};

/**
 * The live tools, grouped in a fixed order and keeping the runtime's order
 * within a group. That order puts `page_objects` first among the Page Object
 * Tools. A group without tools is left out.
 */
export function listTools(tools: readonly LiveTool[]): ToolGroupListing[] {
  return groupOrder
    .map((group): ToolGroupListing => ({
      group,
      label: toolGroupLabels[group],
      tools: tools.filter((tool) => listedGroup(tool) === group),
    }))
    .filter(({ tools }) => tools.length > 0);
}
