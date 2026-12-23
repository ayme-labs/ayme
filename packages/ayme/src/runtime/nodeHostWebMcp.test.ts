import { expect, it, vi } from "vitest";

import type { ToolInfo } from "../shared";
import type { InspectorSession } from "./inspectorContract";
import {
  failureOf,
  withPageWebMcpTools,
  type PageWebMcpTools,
} from "./nodeHostWebMcp";

it("gives a thrown Error's own message, without its stack", () => {
  expect(
    failureOf({
      invocationId: "1",
      status: "Error",
      errorText: "",
      exception: {
        description:
          "Error: The trip has no stops to remove.\n    at execute (http://localhost/:6:27)",
      },
    })
  ).toBe("The trip has no stops to remove.");
});

it("keeps the name of any other error class, which says what went wrong", () => {
  expect(
    failureOf({
      invocationId: "1",
      status: "Error",
      exception: {
        description: "TypeError: stops.push is not a function\n    at execute",
      },
    })
  ).toBe("TypeError: stops.push is not a function");
});

it("falls back to the browser's error text, then to a reason of its own", () => {
  expect(
    failureOf({
      invocationId: "1",
      status: "Error",
      exception: {},
      errorText: "Invalid input",
    })
  ).toBe("Invalid input");
  expect(
    failureOf({
      invocationId: "1",
      status: "Error",
      errorText: "Invalid input",
    })
  ).toBe("Invalid input");
  expect(failureOf({ invocationId: "1", status: "Error" })).toBe(
    "The tool failed."
  );
});

it("says a canceled call was canceled", () => {
  expect(failureOf({ invocationId: "1", status: "Canceled" })).toBe(
    "The call was canceled."
  );
});

const tool = (name: string, group: ToolInfo["group"]): ToolInfo => ({
  name,
  authorDescription: "",
  agentDescription: "",
  inputSchema: { type: "object" },
  group,
  available: true,
});

/** A Session's tools and a page's WebMCP tools, each list swapped by hand. */
function twoSources() {
  const sources = {
    own: [tool("Cart.add", "pageObject")] as readonly ToolInfo[],
    page: [tool("add_stop", "webmcp")] as readonly ToolInfo[],
  };
  const ownListeners = new Set<(list: readonly ToolInfo[]) => void>();
  const pageListeners = new Set<() => void>();
  const ownRun = vi.fn(async () => "own");
  const pageRun = vi.fn(async () => "page");
  const session = {
    tools: {
      list: () => sources.own,
      subscribe(listener: (list: readonly ToolInfo[]) => void) {
        ownListeners.add(listener);
        return () => ownListeners.delete(listener);
      },
      run: ownRun,
    },
    runs: {},
  } as unknown as InspectorSession;
  const webMcp: PageWebMcpTools = {
    list: () => sources.page,
    subscribe(listener) {
      pageListeners.add(listener);
      return () => pageListeners.delete(listener);
    },
    run: pageRun,
  };
  return {
    sources,
    merged: withPageWebMcpTools(session, webMcp).tools,
    ownRun,
    pageRun,
    pageChanged: () => pageListeners.forEach((listener) => listener()),
    ownChanged: () => ownListeners.forEach((listener) => listener(sources.own)),
    listening: () => ownListeners.size + pageListeners.size,
  };
}

const names = (tools: readonly ToolInfo[]) => tools.map(({ name }) => name);

it("lists the page's WebMCP tools after the Session's, the same array until either changes", () => {
  const { sources, merged } = twoSources();

  const first = merged.list();
  expect(names(first)).toEqual(["Cart.add", "add_stop"]);
  expect(merged.list()).toBe(first);

  sources.page = [...sources.page, tool("list_stops", "webmcp")];
  const second = merged.list();
  expect(names(second)).toEqual(["Cart.add", "add_stop", "list_stops"]);

  sources.own = [];
  expect(names(merged.list())).toEqual(["add_stop", "list_stops"]);
  expect(merged.list()).not.toBe(second);
});

it("leaves out a WebMCP tool named like one of the Session's, and runs that name as the Session's", async () => {
  const { sources, merged, ownRun, pageRun } = twoSources();
  sources.page = [tool("Cart.add", "webmcp"), tool("add_stop", "webmcp")];

  expect(merged.list().map(({ name, group }) => [name, group])).toEqual([
    ["Cart.add", "pageObject"],
    ["add_stop", "webmcp"],
  ]);
  await merged.run("Cart.add", { id: "1" }, { by: "inspector" });

  expect(ownRun).toHaveBeenCalledWith(
    "Cart.add",
    { id: "1" },
    { by: "inspector" }
  );
  expect(pageRun).not.toHaveBeenCalled();
});

it("runs a WebMCP tool on the page, as the Inspector's unless a Caller is named", async () => {
  const { merged, ownRun, pageRun } = twoSources();

  await expect(merged.run("add_stop", { city: "Lisbon" })).resolves.toBe(
    "page"
  );
  await merged.run("add_stop", {}, { by: "ayme-command" });

  expect(pageRun.mock.calls).toEqual([
    ["add_stop", { city: "Lisbon" }, "inspector"],
    ["add_stop", {}, "ayme-command"],
  ]);
  expect(ownRun).not.toHaveBeenCalled();
});

it("tells a listener of a change to either list, with the merged list, until it stops", () => {
  const { merged, pageChanged, ownChanged, listening } = twoSources();
  const heard: string[][] = [];

  const stop = merged.subscribe((list) => heard.push(names(list)));
  pageChanged();
  ownChanged();
  expect(heard).toEqual([["Cart.add", "add_stop"], ["Cart.add"]]);

  stop();
  expect(listening()).toBe(0);
});
