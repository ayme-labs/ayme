import { describe, expect, it } from "vitest";

import { listedGroup, listTools, type LiveTool } from "./toolGroups";

// Unit: what the Tools lens lists, from the runtime's live tools. The expected
// groups come from the runtime's grouping, with page_objects moved to the Page
// Object Tools. page_objects is the runtime's only Agent tool now, so
// another_tool stands in for one while the Agent Tools group remains.

function tool(name: string, group: LiveTool["group"]): LiveTool {
  return { name, agentDescription: "", inputSchema: {}, group };
}

// The runtime's order.
const live = [
  tool("page_objects", "agent"),
  tool("ListPage.addItem", "pageObject"),
  tool("ListItem.rename", "pageObject"),
  tool("another_tool", "agent"),
];

const names = (tools: readonly LiveTool[]) => tools.map((t) => t.name);

describe("listTools", () => {
  it("groups the tools as Page Object and Agent Tools, in the runtime's order", () => {
    expect(
      listTools(live).map(({ label, tools }) => [label, names(tools)])
    ).toEqual([
      [
        "Page Object Tools",
        ["page_objects", "ListPage.addItem", "ListItem.rename"],
      ],
      ["Agent Tools", ["another_tool"]],
    ]);
  });

  it("lists the page's own WebMCP Tools between the Page Object and the Agent Tools", () => {
    expect(
      listTools([...live, tool("add_stop", "webmcp")]).map(
        ({ label, tools }) => [label, names(tools)]
      )
    ).toEqual([
      [
        "Page Object Tools",
        ["page_objects", "ListPage.addItem", "ListItem.rename"],
      ],
      ["WebMCP Tools", ["add_stop"]],
      ["Agent Tools", ["another_tool"]],
    ]);
  });

  it("leaves out a group with no tools", () => {
    expect(listTools([tool("another_tool", "agent")])).toEqual([
      {
        group: "agent",
        label: "Agent Tools",
        tools: [tool("another_tool", "agent")],
      },
    ]);
  });

  it("lists page_objects with the Page Object Tools, and the other Agent tools apart", () => {
    expect(listedGroup(tool("page_objects", "agent"))).toBe("pageObject");
    expect(listedGroup(tool("another_tool", "agent"))).toBe("agent");
    expect(listedGroup(tool("ListItem.rename", "pageObject"))).toBe(
      "pageObject"
    );
  });

  it("lists nothing when no tool is live", () => {
    expect(listTools([])).toEqual([]);
  });
});
