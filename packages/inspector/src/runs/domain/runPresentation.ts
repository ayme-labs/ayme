import type { ChildRun, ToolArguments } from "./run";

/** How a Run reads in the log: its arguments, without the id its item already shows. */
export function runPresentation(run: ChildRun): { arguments: ToolArguments } {
  const args = { ...run.arguments };
  if (run.item?.id === args.id) delete args.id;
  return { arguments: args };
}
