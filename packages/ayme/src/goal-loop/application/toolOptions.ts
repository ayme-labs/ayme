import { requiredDescription } from "../../page-objects/domain";
import {
  listAvailablePomTools,
  listRootedToolInstances,
} from "../../page-objects/infrastructure";
import {
  requiredParamsOf,
  specsOfRootedTool,
  specsOfParameters,
  type GoalLoopOperation,
  type ToolOption,
} from "../domain/goalLoopOperations";
import type { StartChildRun } from "../../runs/application";

// The Goal Loop's operations list, read from the runtime at each step.

/**
 * Build the flat list of tool options offered to the model each step: every
 * registered POM tool. Read from the runtime at the step, so the Step
 * Decision takes it as a value.
 */
export async function buildToolOptions(): Promise<ToolOption[]> {
  const rootedInstances = await listRootedToolInstances();
  const pomTools: GoalLoopOperation[] = listAvailablePomTools().map((t) => {
    const roots = rootedInstances.get(t.name);
    const args = roots
      ? specsOfRootedTool(t.parameters, roots)
      : specsOfParameters(t.parameters);
    return {
      name: t.name,
      className: t.className,
      description: requiredDescription(t),
      // An action without parameters of its own still takes the empty `args`.
      execute: (input: unknown, run: StartChildRun) =>
        run(
          t.name,
          roots ? { args: {}, ...(input as Record<string, unknown>) } : input
        ),
      // A tuple is required as a whole, not slot by slot.
      requiredParams: requiredParamsOf(t.parameters, roots !== undefined),
      args,
    };
  });

  return pomTools.map((tool) => ({
    key: tool.name,
    label: tool.description,
    tool,
  }));
}
