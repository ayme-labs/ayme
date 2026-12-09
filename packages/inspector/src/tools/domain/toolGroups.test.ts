import { describe, expect, it } from "vitest";

import {
  listedGroup,
  listTools,
  shownTools,
  type LiveTool,
} from "./toolGroups";

// Unit: what the Tools lens lists, from the runtime's live tools. The expected
// groups come from the runtime's grouping, with page_objects moved to the Page
// Object Tools.

function tool(name: string, group: LiveTool["group"]): LiveTool {
  return { name, agentDescription: "", inputSchema: {}, group };
}

// The runtime's order.
const live = [
  tool("page_objects", "agent"),
  tool("ListPage.addItem", "pageObject"),
  tool("ListItem.rename", "pageObject"),
  tool("peek.cart", "peek"),
  tool("goal", "agent"),
];

const names = (tools: readonly LiveTool[]) => tools.map((t) => t.name);

describe("listTools", () => {
  it("groups the tools as Page Object, Peek and Agent Tools, in the runtime's order", () => {
    expect(
      listTools(live).map(({ label, tools }) => [label, names(tools)])
    ).toEqual([
      [
        "Page Object Tools",
        ["page_objects", "ListPage.addItem", "ListItem.rename"],
      ],
      ["Peek Tools", ["peek.cart"]],
      ["Agent Tools", ["goal"]],
    ]);
  });

  it("leaves out a group with no tools", () => {
    expect(listTools([tool("goal", "agent")])).toEqual([
      { group: "agent", label: "Agent Tools", tools: [tool("goal", "agent")] },
    ]);
  });

  it("lists page_objects with the Page Object Tools, and the other Agent tools apart", () => {
    expect(listedGroup(tool("page_objects", "agent"))).toBe("pageObject");
    expect(listedGroup(tool("goal", "agent"))).toBe("agent");
    expect(listedGroup(tool("ListItem.rename", "pageObject"))).toBe(
      "pageObject"
    );
  });

  it("lists nothing when no tool is live", () => {
    expect(listTools([])).toEqual([]);
  });
});

describe("shownTools", () => {
  it("shows every tool while WebMCP is on", () => {
    expect(names(shownTools(live, true))).toEqual(names(live));
  });

  it("hides the Agent tools but page_objects, goal among them, while WebMCP is off", () => {
    expect(names(shownTools(live, false))).toEqual([
      "page_objects",
      "ListPage.addItem",
      "ListItem.rename",
      "peek.cart",
    ]);
  });
});
