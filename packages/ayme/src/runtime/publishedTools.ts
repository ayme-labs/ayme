// The browser runtime's door to its tools: the sources of its document. The
// resolution of the tools, which a Node host shares, is `toolResolution.ts`.
import { getPursueGoalTool } from "../goal-loop/infrastructure";
import { listPeekTools } from "../tools/infrastructure";
import { listRegisteredPomTools } from "../page-objects/infrastructure";
import {
  listTools as listToolsFrom,
  resolveTools as resolveToolsFrom,
  type ToolSources,
} from "./toolResolution";

export type {
  PublishedTool,
  PublishedToolGroup,
  PublishedToolInfo,
  ToolInfo,
  ToolSources,
} from "./toolResolution";

/** The browser runtime's tool sources: its document's. */
export const browserToolSources: ToolSources = {
  goalTool: () => getPursueGoalTool(),
  pomTools: () => listRegisteredPomTools(),
  peekTools: () => listPeekTools(),
};

/** Package-internal: the tools of the session, by name, from `sources` (the document's by default). */
export const resolveTools = (
  options: Parameters<typeof resolveToolsFrom>[0],
  sources: ToolSources = browserToolSources
) => resolveToolsFrom(options, sources);

/** Package-internal: the tools offered, with their availability, from `sources` (the document's by default). */
export const listTools = (
  options: Parameters<typeof listToolsFrom>[0],
  sources: ToolSources = browserToolSources
) => listToolsFrom(options, sources);
