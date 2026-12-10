// The browser runtime's door to its tools: the sources of its document. The
// resolution of the tools, which a Node host shares, is `toolResolution.ts`.
import { getPursueGoalTool } from "../goal-loop/infrastructure";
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
};

/** Package-internal: the tools of the document's session, by name. */
export const resolveTools = () => resolveToolsFrom(browserToolSources);

/** Package-internal: the tools the document's session offers, with their availability. */
export const listTools = () => listToolsFrom(browserToolSources);
