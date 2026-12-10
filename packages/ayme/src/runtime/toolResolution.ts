import type {
  PublishedToolGroup,
  PublishedToolInfo,
  ToolInfo,
} from "../shared";

export type { PublishedToolGroup, PublishedToolInfo, ToolInfo };
import { type GoalTool } from "../goal-loop/application";
import { pageObjectsTool } from "../tools/application";
import type { listRegisteredPomTools } from "../page-objects/infrastructure";
import { type CallerAwarePomTool } from "../page-objects/application";
import type { ToolAvailability } from "../page-state/domain";

/** A tool of the session: `execute` runs it for a Run. */
export type PublishedTool =
  CallerAwarePomTool | typeof pageObjectsTool | GoalTool;

/**
 * Where a session's tools come from: its Goal Loop and its page's Page
 * Objects. The browser runtime's are its document's; a Node host's are those
 * of the Page it was handed.
 */
export type ToolSources = {
  goalTool(): GoalTool | null;
  pomTools(): ReturnType<typeof listRegisteredPomTools>;
};

/** A tool, offered while `present`: a Page Object Tool's Page Object is. */
type ResolvedTool = {
  tool: PublishedTool;
  group: PublishedToolGroup;
} & ToolAvailability;

/** What every tool but a Page Object Tool is: on the page, and callable. */
const always = (): Pick<ResolvedTool, "present" | "available"> => ({
  present: true,
  available: true,
});

/**
 * Package-internal: every tool of the session by name, available or not, in
 * publication order.
 */
export function resolveTools(sources: ToolSources): Map<string, ResolvedTool> {
  const pursueGoal = sources.goalTool();
  const pomTools = sources.pomTools();
  const tools = new Map<string, ResolvedTool>([
    [
      pageObjectsTool.name,
      { tool: pageObjectsTool, group: "agent", ...always() },
    ],
  ]);
  for (const { tool, ...availability } of pomTools)
    tools.set(tool.name, { tool, group: "pageObject", ...availability });
  if (pursueGoal)
    tools.set(pursueGoal.name, {
      tool: pursueGoal,
      group: "agent",
      ...always(),
    });
  return tools;
}

/**
 * Package-internal: every tool of the session that is offered, with its
 * availability, in publication order: a Page Object Tool while its Page
 * Object is present, available or not (ADR-0062).
 */
export function listTools(sources: ToolSources): readonly ToolInfo[] {
  return toInfo(
    [...resolveTools(sources).values()].filter(({ present }) => present)
  );
}

/** A tool's two descriptions: a tool that is not a Page Object Tool's are its own. */
function descriptionsOf(
  tool: PublishedTool
): Pick<PublishedToolInfo, "authorDescription" | "agentDescription"> {
  if ("className" in tool)
    return {
      ...(tool.authorDescription === undefined
        ? {}
        : { authorDescription: tool.authorDescription }),
      ...(tool.agentDescription === undefined
        ? {}
        : { agentDescription: tool.agentDescription }),
    };
  return {
    authorDescription: tool.description,
    agentDescription: tool.description,
  };
}

function toInfo(tools: readonly ResolvedTool[]): readonly ToolInfo[] {
  return Object.freeze(
    tools.map(({ tool, group, available, reason }) =>
      Object.freeze({
        name: tool.name,
        ...("className" in tool ? { className: tool.className } : {}),
        ...descriptionsOf(tool),
        ...("returnPoms" in tool && tool.returnPoms
          ? {
              returnPoms: tool.returnPoms,
            }
          : {}),
        inputSchema: tool.inputSchema,
        ...("destructive" in tool && tool.destructive
          ? { destructive: true as const }
          : {}),
        group,
        available,
        ...(reason === undefined ? {} : { reason }),
      })
    )
  );
}
