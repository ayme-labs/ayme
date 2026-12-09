import { describe, expect, it } from "vitest";

import {
  listedGroup,
  listTools,
  shownTools,
  type LiveTool,
} from "./toolGroups";

// Unit: what the Tools lens lists, from the runtime's live tools. The expected groups come from the runtime's grouping,
// with its Agent tools moved: page_objects to the Page Object Tools, snapshot and goal to the Browser Tools.

function tool(name: string, group: LiveTool["group"]): LiveTool {
  return { name, agentDescription: "", inputSchema: {}, group };
}

// The runtime's order.
const live = [
  tool("snapshot", "agent"),
  tool("page_objects", "agent"),
  tool("click", "browser"),
  tool("fill", "browser"),
  tool("highlight", "custom"),
  tool("ListPage.addItem", "pageObject"),
  tool("ListItem.rename", "pageObject"),
  tool("peek.cart", "peek"),
  tool("goal", "agent"),
];

const names = (tools: readonly LiveTool[]) => tools.map((t) => t.name);

describe("listTools", () => {
  it("groups the tools as Page Object, Peek, Custom and Browser Tools, in the runtime's order", () => {
    expect(
      listTools(live).map(({ label, tools }) => [label, names(tools)])
    ).toEqual([
      [
        "Page Object Tools",
        ["page_objects", "ListPage.addItem", "ListItem.rename"],
      ],
      ["Peek Tools", ["peek.cart"]],
      ["Custom Tools", ["highlight"]],
      ["Browser Tools", ["snapshot", "click", "fill", "goal"]],
    ]);
  });

  it("leaves out a group with no tools", () => {
    expect(listTools([tool("snapshot", "agent")])).toEqual([
      {
        group: "browser",
        label: "Browser Tools",
        tools: [tool("snapshot", "agent")],
      },
    ]);
  });

  it("lists the runtime's Agent tools with the Page Object or Browser Tools", () => {
    expect(listedGroup(tool("page_objects", "agent"))).toBe("pageObject");
    expect(listedGroup(tool("snapshot", "agent"))).toBe("browser");
    expect(listedGroup(tool("goal", "agent"))).toBe("browser");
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

  it("hides the Custom and Browser Tools, snapshot and goal among them, while WebMCP is off", () => {
    expect(names(shownTools(live, false))).toEqual([
      "page_objects",
      "ListPage.addItem",
      "ListItem.rename",
      "peek.cart",
    ]);
  });
});
