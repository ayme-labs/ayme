import { actionInputViolations } from "@ayme-dev/ayme/inspector";

import type { ToolArguments } from "../../runs/domain";
import type { RunnableTool } from "../domain/runnableTools";

/**
 * Every way a tool's arguments break what it accepts, as the runtime checks
 * them when it's called, e.g. `values.zip: must be a string or a number`. A
 * rooted action's paths start at its own arguments, the ones the card shows,
 * and not at the `args` the runtime is given.
 */
export function argumentViolationsOf(tool: RunnableTool) {
  return (args: ToolArguments) =>
    actionInputViolations(
      { inputSchema: tool.argumentsSchema, parameters: tool.parameters ?? [] },
      args
    );
}
