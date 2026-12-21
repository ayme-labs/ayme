// The reader of a page's WebMCP tools against a stand-in for the browser's
// DevTools session, which plays the WebMCP domain's words in the order
// Chromium sends them. nodeHostInspector.runtime.test.ts runs it on Chromium.
import type { Page } from "@playwright/test";
import { expect, it, vi } from "vitest";

import { runLogOf } from "../runs/application";
import { pageWebMcpToolsOf } from "./nodeHostWebMcp";

type Handler = (payload: never) => void;

/** A page and its DevTools session, whose main frame is `main`. */
function standIn(
  options: {
    noWebMcp?: boolean;
    /** Plays what the browser tells after it gave a call its id. */
    afterInvoke?: (invocationId: string) => void;
  } = {}
) {
  const sessionHandlers = new Map<string, Handler[]>();
  const pageHandlers = new Map<string, Handler[]>();
  const sent: [string, unknown][] = [];
  let calls = 0;
  const session = {
    on(event: string, handler: Handler) {
      sessionHandlers.set(event, [
        ...(sessionHandlers.get(event) ?? []),
        handler,
      ]);
    },
    async send(method: string, params?: unknown) {
      sent.push([method, params]);
      if (method === "Page.getFrameTree")
        return { frameTree: { frame: { id: "main" } } };
      if (method === "WebMCP.enable" && options.noWebMcp)
        throw new Error("'WebMCP.enable' wasn't found");
      if (method === "WebMCP.invokeTool") {
        const invocationId = `call-${++calls}`;
        // The browser sends the id first, but Playwright hands it on through
        // a few promises, so its word of the call can reach a listener first.
        queueMicrotask(() => options.afterInvoke?.(invocationId));
        for (let hop = 0; hop < 3; hop++) await Promise.resolve();
        return { invocationId };
      }
      return {};
    },
    detach: vi.fn(async () => {}),
  };
  const listen = (event: string, handler: Handler) => {
    pageHandlers.set(event, [...(pageHandlers.get(event) ?? []), handler]);
  };
  const page = {
    context: () => ({ newCDPSession: async () => session }),
    on: listen,
    once: listen,
  } as unknown as Page;
  const emit = (event: string, payload: unknown) => {
    for (const handler of sessionHandlers.get(event) ?? [])
      handler(payload as never);
  };
  const log = runLogOf(page);
  return {
    page,
    log,
    reader: pageWebMcpToolsOf(page, log),
    session,
    sent,
    emit,
    pageEmits: (event: string) => {
      for (const handler of pageHandlers.get(event) ?? [])
        handler(undefined as never);
    },
    methods: () => sent.map(([method]) => method),
  };
}

/** Lets every answer and event already under way arrive. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

const addStop = {
  toolId: "tool-1",
  name: "add_stop",
  description: "Adds a stop to the trip.",
  inputSchema: {
    type: "object",
    properties: { city: { type: "string" } },
  },
  annotations: { consequential: true },
  frameId: "main",
};
const listStops = {
  toolId: "tool-2",
  name: "list_stops",
  description: "Lists the trip's stops.",
  frameId: "main",
};

it("lists the main frame's tools as the page registered them, and none of another frame's", async () => {
  const { reader, emit, methods } = standIn();
  expect(reader.list()).toEqual([]);
  await settled();

  emit("WebMCP.toolsAdded", {
    tools: [
      addStop,
      listStops,
      { ...listStops, toolId: "tool-3", name: "ad", frameId: "ad-frame" },
    ],
  });

  expect(reader.list()).toEqual([
    {
      name: "add_stop",
      authorDescription: "Adds a stop to the trip.",
      agentDescription: "Adds a stop to the trip.",
      inputSchema: addStop.inputSchema,
      group: "webmcp",
      available: true,
      destructive: true,
    },
    {
      name: "list_stops",
      authorDescription: "Lists the trip's stops.",
      agentDescription: "Lists the trip's stops.",
      inputSchema: { type: "object" },
      group: "webmcp",
      available: true,
    },
  ]);
  expect(reader.list()).toBe(reader.list());
  expect(methods()).toEqual([
    "Page.getFrameTree",
    "Page.enable",
    "WebMCP.enable",
  ]);
});

it("tells a listener when the page drops a tool, until it stops listening", async () => {
  const { reader, emit } = standIn();
  await settled();
  emit("WebMCP.toolsAdded", { tools: [addStop, listStops] });
  const heard = vi.fn();

  const stop = reader.subscribe(heard);
  emit("WebMCP.toolsRemoved", { tools: [{ toolId: "tool-1" }] });
  expect(reader.list().map(({ name }) => name)).toEqual(["list_stops"]);
  expect(heard).toHaveBeenCalledTimes(1);

  stop();
  emit("WebMCP.toolsRemoved", { tools: [{ toolId: "tool-2" }] });
  expect(reader.list()).toEqual([]);
  expect(heard).toHaveBeenCalledTimes(1);
});

it("keeps one reader per page", () => {
  const { page, log, reader } = standIn();

  expect(pageWebMcpToolsOf(page, log)).toBe(reader);
});

it("runs a tool on the main frame by its id, and records the call once, as its Caller's, even when the page answers before the browser gives its id", async () => {
  const { reader, log, sent, emit } = standIn({
    afterInvoke: (invocationId) => {
      emit("WebMCP.toolInvoked", {
        frameId: "main",
        invocationId,
        toolName: "add_stop",
        toolId: "tool-1",
        input: '{"city":"Lisbon"}',
      });
      emit("WebMCP.toolResponded", {
        invocationId,
        status: "Completed",
        output: '{"stops":["Lisbon"]}',
      });
    },
  });
  await settled();
  emit("WebMCP.toolsAdded", { tools: [addStop] });

  const answer = reader.run("add_stop", { city: "Lisbon" }, "inspector");
  // Its code runs in the page: a click through this Host is not its.
  log.interact({ operation: "click", locator: "button" });
  await expect(answer).resolves.toEqual({ stops: ["Lisbon"] });
  await settled();

  expect(sent.find(([method]) => method === "WebMCP.invokeTool")).toEqual([
    "WebMCP.invokeTool",
    { frameId: "main", toolId: "tool-1", input: { city: "Lisbon" } },
  ]);
  expect(log.list()).toEqual([
    expect.objectContaining({
      tool: "add_stop",
      by: "inspector",
      input: { city: "Lisbon" },
      status: "succeeded",
      result: { stops: ["Lisbon"] },
      interactions: [],
    }),
  ]);
});

it("runs a tool with no input as one with empty input, and gives an answer that is not JSON as it came", async () => {
  const { reader, sent, emit } = standIn();
  await settled();
  emit("WebMCP.toolsAdded", { tools: [addStop, listStops] });

  const answer = reader.run("list_stops", undefined, "inspector");
  await settled();
  emit("WebMCP.toolResponded", {
    invocationId: "call-1",
    status: "Completed",
    output: "No stops yet.",
  });

  await expect(answer).resolves.toBe("No stops yet.");
  expect(sent.at(-1)).toEqual([
    "WebMCP.invokeTool",
    { frameId: "main", toolId: "tool-2", input: {} },
  ]);
});

it("fails a call with the reason the tool threw", async () => {
  const { reader, log, emit } = standIn();
  await settled();
  emit("WebMCP.toolsAdded", { tools: [addStop] });

  const answer = reader.run("add_stop", {}, "inspector");
  await settled();
  emit("WebMCP.toolResponded", {
    invocationId: "call-1",
    status: "Error",
    exception: {
      description: "Error: The trip has no stops to remove.\n    at execute",
    },
  });

  await expect(answer).rejects.toThrow("The trip has no stops to remove.");
  expect(log.list()).toMatchObject([
    { status: "failed", error: "The trip has no stops to remove." },
  ]);
});

it("refuses to run a tool the page no longer registers", async () => {
  const { reader, emit, methods } = standIn();
  await settled();
  emit("WebMCP.toolsAdded", { tools: [addStop] });
  emit("WebMCP.toolsRemoved", { tools: [{ toolId: "tool-1" }] });

  await expect(reader.run("add_stop", {}, "inspector")).rejects.toThrow(
    'The page no longer registers a WebMCP tool "add_stop".'
  );
  expect(methods()).not.toContain("WebMCP.invokeTool");
});

it("records another agent's call in the main frame as a Run by an agent through WebMCP, with its input and answer", async () => {
  const { log, emit } = standIn();
  await settled();

  emit("WebMCP.toolInvoked", {
    frameId: "main",
    invocationId: "agent-1",
    toolName: "list_stops",
    toolId: "tool-2",
    input: '{"day":2}',
  });
  await settled();
  log.interact({ operation: "click", locator: "button" });
  expect(log.list()).toMatchObject([
    {
      tool: "list_stops",
      by: "webmcp",
      input: { day: 2 },
      status: "running",
      interactions: [],
    },
  ]);

  emit("WebMCP.toolResponded", {
    invocationId: "agent-1",
    status: "Completed",
    output: '["Lisbon"]',
  });
  await settled();
  expect(log.list()).toMatchObject([
    { status: "succeeded", result: ["Lisbon"] },
  ]);
});

it("records no call in another frame or of no tool, and drops an answer nothing awaits", async () => {
  const { reader, log, emit } = standIn();
  await settled();

  emit("WebMCP.toolInvoked", {
    frameId: "ad-frame",
    invocationId: "ad-1",
    toolName: "ad",
    input: "{}",
  });
  emit("WebMCP.toolInvoked", {
    frameId: "main",
    invocationId: "nameless-1",
    toolName: "",
    input: "{}",
  });
  emit("WebMCP.toolResponded", { invocationId: "ad-1", status: "Completed" });
  emit("WebMCP.toolResponded", {
    invocationId: "call-1",
    status: "Completed",
    output: "stale",
  });
  await settled();
  expect(log.list()).toEqual([]);

  emit("WebMCP.toolsAdded", { tools: [listStops] });
  const answer = reader.run("list_stops", {}, "inspector");
  await settled();
  emit("WebMCP.toolResponded", {
    invocationId: "call-1",
    status: "Completed",
    output: "fresh",
  });
  await expect(answer).resolves.toBe("fresh");
});

it("ends a call under way when the main frame navigates, and lists the new document's tools afresh", async () => {
  const { reader, emit, methods } = standIn();
  await settled();
  emit("WebMCP.toolsAdded", { tools: [addStop] });
  const answer = reader.run("add_stop", {}, "inspector");
  await settled();

  emit("Page.frameNavigated", { frame: { id: "ad-frame", parentId: "main" } });
  expect(reader.list()).toHaveLength(1);

  emit("Page.frameNavigated", { frame: { id: "main-2" } });
  await expect(answer).rejects.toThrow(
    "The page navigated before the tool answered."
  );
  await settled();
  expect(methods().slice(-2)).toEqual(["WebMCP.disable", "WebMCP.enable"]);
  expect(reader.list()).toEqual([]);

  emit("WebMCP.toolsAdded", {
    tools: [addStop, { ...listStops, frameId: "main-2" }],
  });
  expect(reader.list().map(({ name }) => name)).toEqual(["list_stops"]);
});

it.each([
  ["close", "The page closed before the tool answered."],
  ["crash", "The page crashed before the tool answered."],
])("ends a call under way when the page %s", async (event, reason) => {
  const { reader, emit, pageEmits } = standIn();
  await settled();
  emit("WebMCP.toolsAdded", { tools: [addStop] });
  const answer = reader.run("add_stop", {}, "inspector");
  await settled();

  pageEmits(event);

  await expect(answer).rejects.toThrow(reason);
});

it("lists nothing in a browser without WebMCP, lets go of its DevTools session, and says so when asked to run a tool", async () => {
  const { reader, session } = standIn({ noWebMcp: true });
  await settled();

  expect(reader.list()).toEqual([]);
  expect(session.detach).toHaveBeenCalled();
  await expect(reader.run("add_stop", {}, "inspector")).rejects.toThrow(
    "The browser offers no WebMCP to run the tool on."
  );
});
