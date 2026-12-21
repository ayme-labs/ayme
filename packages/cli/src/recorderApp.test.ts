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

describe("ayme_capture_status", () => {
  it("says that no recording ran, and which tool starts one, before any did", () => {
    expect(toolsOf().get("ayme_capture_status")!({})).toEqual({
      content: [
        {
          type: "text",
          text: "No recording ran in this conversation. ayme_capture starts one.",
        },
      ],
    });
  });
});
