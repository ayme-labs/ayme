import type { McpServer } from "@modelcontextprotocol/server";
import { describe, expect, it } from "vitest";

import { recorderApp } from "./recorderApp";

type Handler = (input: Record<string, unknown>) => unknown;

/** The tools `ayme mcp`'s Recorder registers, by name, without a server. */
function toolsOf(): Map<string, Handler> {
  const tools = new Map<string, Handler>();
  const server = {
    registerTool: (name: string, _config: unknown, handler: Handler) =>
      void tools.set(name, handler),
    registerResource: () => {},
  };
  recorderApp(
    { projectDir: "/project" },
    { window: "", toolbar: "", agentApp: "" }
  ).register(server as unknown as McpServer);
  return tools;
}

describe("the tool the Recorder's window calls before it tells the chat", () => {
  it("lets the first window of a recording tell, and no other of that recording", () => {
    const tell = toolsOf().get("ayme_capture_tell")!;
    expect(tell({ token: "a" })).toMatchObject({
      structuredContent: { tell: true },
    });
    expect(tell({ token: "a" })).toMatchObject({
      structuredContent: { tell: false },
    });
    expect(tell({ token: "b" })).toMatchObject({
      structuredContent: { tell: true },
    });
  });
});
