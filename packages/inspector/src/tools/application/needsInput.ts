import type { RunnableTool } from "../domain/runnableTools";

/**
 * Whether Run must open the form before it runs the tool: the tool has a
 * required argument, or it's a rooted action whose item isn't given.
 */
export function needsInput(
  tool: Pick<RunnableTool, "argumentsSchema" | "rooted">,
  { itemGiven }: { itemGiven: boolean }
) {
  return (
    (tool.rooted === true && !itemGiven) ||
    (tool.argumentsSchema.required ?? []).length > 0
  );
}
