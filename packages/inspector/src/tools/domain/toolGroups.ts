/** Where a tool comes from, as the runtime groups it. */
export type ToolGroup = "pageObject" | "peek" | "agent";

/**
 * A live tool: one the panel can run now, because its Page Object is on the
 * page. Published to WebMCP or not.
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
};

/**
 * The groups the Tools lens lists. `page_objects` joins the Page Object
 * Tools; the other Agent tool, `goal`, keeps a group of its own.
 */
export type ListedGroup = ToolGroup;

/** The runtime's name for the tool that lists the page's Page Objects. */
const pageObjectsToolName = "page_objects";

/** The group the Tools lens lists a tool in. */
export function listedGroup(tool: Pick<LiveTool, "name" | "group">) {
  // Tool names are unique, so only the agent tool can be named page_objects.
  return tool.name === pageObjectsToolName ? "pageObject" : tool.group;
}

/**
 * The tools the panel shows: all of them while WebMCP is on, and otherwise
 * none of the Agent tools but `page_objects`, which only WebMCP's agents call.
 */
export function shownTools(
  tools: readonly LiveTool[],
  webMcpOn: boolean
): LiveTool[] {
  return tools.filter((tool) => webMcpOn || listedGroup(tool) !== "agent");
}

/** The Inspector's label for each group. They are UI labels, not glossary terms. */
export const toolGroupLabels: Record<ListedGroup, string> = {
  pageObject: "Page Object Tools",
  peek: "Peek Tools",
  agent: "Agent Tools",
};

// Stryker disable StringLiteral: display labels, a lookup table.
/** What one tool of each group is called on its page. */
export const toolKindLabels: Record<ListedGroup, string> = {
  pageObject: "Page Object Tool",
  peek: "Peek Tool",
  agent: "Agent Tool",
};
// Stryker restore StringLiteral

const groupOrder: readonly ListedGroup[] = ["pageObject", "peek", "agent"];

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
