import type { PublishedTool } from "@ayme-dev/webmcp/testing";

type PublishedToolSchema = Pick<
  PublishedTool,
  "name" | "description" | "inputSchema" | "annotations"
>;

/** The Caller mark of a run made from the panel, as Runs shows it. */
export const INSPECTOR = { icon: "Run by you from the Inspector" } as const;

/**
 * An agent in the browser, which calls the page's tools through WebMCP: the
 * recording driver stands in for the browser's own.
 */
export type Agent<
  Input extends Record<string, unknown> = Record<string, unknown>,
> = {
  /** The names of the tools the page publishes now. */
  toolNames(): Promise<string[]>;
  /** A published tool as the agent reads it; `null` while it is not published. */
  tool(name: string): Promise<PublishedToolSchema | null>;
  /**
   * Calls a published tool: its answer as text, JSON unless it is a string,
   * or its error text with `isError`.
   */
  call(
    name: string,
    input?: Input
  ): Promise<{ text: string; isError: boolean }>;
};

/** Keeps the WebMCP error text so run-card tests can compare it. */
export function toolAnswer(result: unknown) {
  const failure = result as {
    isError?: boolean;
    content?: { text: string }[];
  } | null;
  if (failure?.isError)
    return { text: failure.content?.[0]?.text ?? "", isError: true };
  return {
    text: typeof result === "string" ? result : JSON.stringify(result),
    isError: false,
  };
}

/**
 * What a Page Object Tool's call over `agent` answers: its JSON, or its
 * error text with `isError`.
 */
export async function callAsAgent<Input extends Record<string, unknown>>(
  agent: Agent<Input>,
  name: string,
  input?: Input
) {
  const { text, isError } = await agent.call(name, input);
  return isError
    ? { isError, text }
    : (JSON.parse(text) as Record<string, unknown>);
}
