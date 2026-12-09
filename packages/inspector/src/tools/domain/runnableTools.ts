import type { JsonSchema, RegisteredPomTool } from "@ayme-dev/ayme/inspector";
import type {
  PublishedToolGroup,
  InspectorPageObject,
  ToolParameter,
} from "@ayme-dev/ayme/inspector";

import type { CollectionItem } from "../../runs/domain";

/** A tool as the run card runs it. */
export type RunnableTool = {
  name: string;
  /** The action's own name, e.g. addItem; a tool's name when it's no action. */
  action: string;
  description?: string;
  /**
   * The arguments a person fills in: the tool's input, or for a rooted
   * action the action's own arguments, without the instance's ref.
   */
  argumentsSchema: JsonSchema;
  /**
   * A Page Object action's parameters as it declares them, which group a
   * destructured parameter's fields and write its signature.
   */
  parameters?: readonly ToolParameter[];
  /**
   * Whether the action takes `{ ref, args }`: the instance's root ref and
   * the action's arguments.
   */
  rooted?: boolean;
  /**
   * Whether the session lists it: a Page Object action's Page Object is on
   * the page. Every other tool is present. An absent action has no Run.
   */
  present: boolean;
  /**
   * Whether a call would run it (ADR-0062): the session refuses a call on
   * an unavailable tool, with `reason` when it has one. Never true for an
   * absent tool.
   */
  available: boolean;
  /** Why it is unavailable: the runtime's finding, or the action's own word. */
  reason?: string;
  /** Its author marked it destructive: a call cannot be undone. */
  destructive?: true;
  /**
   * The argument that takes a Structural Ref, for a tool that acts on one
   * element: a Custom Tool's `ref` or a Browser Tool's `target`. A Page
   * Object action's arguments never do, whatever their names.
   */
  refField?: "ref" | "target";
  /** The argument that takes a key to press: a Browser Tool's `key`. */
  keyField?: "key";
  /** Whether it's the `fill_form` Browser Tool, which has its own form. */
  fillForm?: true;
  /** Whether it's the `generate_locator` Browser Tool, which has its own form. */
  locatorGroups?: true;
};

/**
 * A tool the session lists as live: one whose Page Object or element is on
 * the page, available or not.
 */
export type ToolSummary = {
  name: string;
  agentDescription?: string;
  inputSchema: JsonSchema;
  group?: PublishedToolGroup;
  available: boolean;
  reason?: string;
  destructive?: true;
};

/**
 * Every registered Page Object tool once by name, and every other live tool,
 * such as Browser and Custom Tools and the agent's own tools, as the run card runs them,
 * whether or not WebMCP publishes them. A Page Object tool is present when
 * the session lists it, since the session lists every present one; its
 * availability is the session's word. Each tool's description is the one it
 * is given, on the page or off it.
 */
export function listRunnableTools(
  registeredPoms: readonly InspectorPageObject[],
  otherTools: readonly ToolSummary[]
): ReadonlyMap<string, RunnableTool> {
  const live = new Map(otherTools.map((tool) => [tool.name, tool]));
  const tools = new Map<string, RunnableTool>();
  for (const registration of registeredPoms)
    for (const tool of pageObjectTools(registration, live))
      tools.set(tool.name, tool);
  for (const tool of otherTools)
    if (!tools.has(tool.name)) {
      const refField = (["target", "ref"] as const).find(
        (name) => tool.inputSchema.properties?.[name]?.type === "string"
      );
      tools.set(tool.name, {
        name: tool.name,
        action: tool.name,
        description: tool.agentDescription,
        argumentsSchema: tool.inputSchema,
        present: true,
        available: tool.available,
        reason: tool.reason,
        ...(tool.destructive ? { destructive: true as const } : {}),
        ...(refField ? { refField } : {}),
        ...(tool.group === "browser" &&
        tool.inputSchema.properties?.key?.type === "string"
          ? { keyField: "key" as const }
          : {}),
        ...(tool.group === "browser" && tool.name === "fill_form"
          ? { fillForm: true as const }
          : {}),
        ...(tool.group === "browser" && tool.name === "generate_locator"
          ? { locatorGroups: true as const }
          : {}),
      });
    }
  return tools;
}

/**
 * A registration's tools as the run card runs them, each with the
 * parameters its action declares. A tool is present when the session lists
 * it, and then as available as the session says.
 */
function pageObjectTools(
  { manifest, tools }: InspectorPageObject,
  live: ReadonlyMap<string, ToolSummary>
): RunnableTool[] {
  const declared = new Map(
    [manifest, ...manifest.components].flatMap((model) =>
      model.tools.map((tool) => [tool.toolName, tool.parameters] as const)
    )
  );
  return tools.map((tool) => {
    const listed = live.get(tool.name);
    const parameters = declared.get(tool.name);
    return {
      ...pageObjectTool(
        tool,
        listed
          ? {
              present: true,
              available: listed.available,
              reason: listed.reason,
            }
          : { present: false, available: false }
      ),
      ...(parameters ? { parameters } : {}),
    };
  });
}

function pageObjectTool(
  tool: RegisteredPomTool,
  availability: Pick<RunnableTool, "present" | "available" | "reason">
): RunnableTool {
  const base = {
    name: tool.name,
    action: tool.methodName,
    description: tool.agentDescription,
    ...(tool.destructive ? { destructive: true as const } : {}),
    ...availability,
  };
  if (!tool.rooted)
    return { ...base, argumentsSchema: schemaOf(tool.parameters) };
  // A rooted action takes { id, args }; the item picker gives the id.
  const args = tool.parameters.find((parameter) => parameter.name === "args");
  return {
    ...base,
    argumentsSchema: args?.schema ?? { type: "object" },
    rooted: true,
  };
}

/** An object schema of a tool's parameters, as the runtime validates them. */
function schemaOf(parameters: RegisteredPomTool["parameters"]): JsonSchema {
  return {
    type: "object",
    properties: Object.fromEntries(
      parameters.map((parameter) => [parameter.name, parameter.schema])
    ),
    required: parameters
      .filter((parameter) => !parameter.optional)
      .map((parameter) => parameter.name),
  };
}

/**
 * A rooted tool as it stands on the item a card runs on: that item's own
 * availability and reason, once the registry has observed it, in place of
 * the tool's, which speaks for every item and gives the first one's reason.
 */
export function onItem(
  tool: RunnableTool,
  item: Pick<CollectionItem, "available" | "reason"> | undefined
): RunnableTool {
  if (!tool.rooted || item?.available === undefined) return tool;
  const rest = { ...tool };
  delete rest.reason;
  return {
    ...rest,
    available: item.available,
    ...(item.reason === undefined ? {} : { reason: item.reason }),
  };
}
