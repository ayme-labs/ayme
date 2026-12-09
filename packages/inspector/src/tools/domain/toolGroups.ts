/** Where a tool comes from, as the runtime groups it. */
export type ToolGroup =
  "pageObject" | "browser" | "custom" | "peek" | "agent" | "webmcp";

/**
 * A live tool: one the panel can run now, because its Page Object or
 * element is on the page. Published to WebMCP or not.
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
 * The groups the Tools lens lists. The runtime's Agent tools join the
 * others: `page_objects` the Page Object Tools, the rest, `snapshot` and
 * `goal`, the Browser Tools, since they work on the page in the browser.
 */
export type ListedGroup = Exclude<ToolGroup, "agent">;

/** The runtime's name for the tool that lists the page's Page Objects. */
const pageObjectsToolName = "page_objects";

/** The group the Tools lens lists a tool in. */
export function listedGroup(tool: Pick<LiveTool, "name" | "group">) {
  if (tool.group !== "agent") return tool.group;
  return tool.name === pageObjectsToolName ? "pageObject" : "browser";
}

/**
 * The tools the panel shows: all of them while WebMCP is on, and otherwise
 * none of the Custom and Browser Tools, which only WebMCP's agents call.
 */
export function shownTools(
  tools: readonly LiveTool[],
  webMcpOn: boolean
): LiveTool[] {
  return tools.filter(
    (tool) => webMcpOn || !webMcpOnlyGroups.has(listedGroup(tool))
  );
}

const webMcpOnlyGroups: ReadonlySet<ListedGroup> = new Set([
  "custom",
  "browser",
]);

/** The Inspector's label for each group. They are UI labels, not glossary terms. */
export const toolGroupLabels: Record<ListedGroup, string> = {
  pageObject: "Page Object Tools",
  webmcp: "WebMCP Tools",
  peek: "Peek Tools",
  custom: "Custom Tools",
  browser: "Browser Tools",
};

// Stryker disable StringLiteral: display labels, a lookup table.
/** What one tool of each group is called on its page. */
export const toolKindLabels: Record<ListedGroup, string> = {
  pageObject: "Page Object Tool",
  webmcp: "WebMCP Tool",
  peek: "Peek Tool",
  custom: "Custom Tool",
  browser: "Browser Tool",
};
// Stryker restore StringLiteral

const groupOrder: readonly ListedGroup[] = [
  "pageObject",
  // Spike: the page's own WebMCP registrations, in a Session's Inspector.
  "webmcp",
  "peek",
  "custom",
  "browser",
];

/** One group of the Tools lens. */
export type ToolGroupListing = {
  group: ListedGroup;
  label: string;
  tools: LiveTool[];
};

/**
 * The live tools, grouped in a fixed order and keeping the runtime's order
 * within a group. That order puts `page_objects` first among the Page Object
 * Tools, `snapshot` first among the Browser Tools and `goal` last. A group
 * without tools is left out.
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
