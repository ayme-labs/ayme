import type { GoalInput, Handover } from "../../shared";

/**
 * The input and result of each built-in tool, by name: `goal`. Mirrors the
 * tool's input schema.
 */
export type BuiltInTools = {
  goal: { input: GoalInput; result: Handover };
};

/** A tool's input: typed for a built-in tool, any object for the others. */
export type ToolInput<N extends string> = N extends keyof BuiltInTools
  ? BuiltInTools[N]["input"]
  : object;

/** What a tool resolves with: typed for a built-in tool, `unknown` for the others. */
export type ToolResult<N extends string> = N extends keyof BuiltInTools
  ? BuiltInTools[N]["result"]
  : unknown;
