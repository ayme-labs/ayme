import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import { DetailPane as DetailPaneFrame } from "../../panel/view";
import { Navigator as NavigatorFrame } from "../../navigation/presentation";
import {
  pageSelection,
  type RenderRun,
  type Selection,
} from "../../navigation/domain";
import { renderPart } from "../../../testing/renderPart";
import { DetailPane, Navigator } from "../../../testing";
import type { LiveTool } from "../domain/toolGroups";
import { toolsLens } from "./toolsLens";

// Component tests: the Tools lens in the navigator and a tool's page in the
// detail pane, with fixture tools, driven through their page objects.

const page = createPage();
const navigator = new Navigator(
  page.getByRole("navigation", { name: "Navigator" })
);
const detail = new DetailPane(page.getByRole("region", { name: "Selected" }));
const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
});

const addItem: LiveTool = {
  name: "ListPage.addItem",
  agentDescription: "Add an item to the list.",
  inputSchema: {
    type: "object",
    properties: { text: { type: "string" } },
    required: ["text"],
  },
  group: "pageObject",
  className: "ListPage",
};
// page_objects is the runtime's only Agent tool now, so another_tool stands in
// for one while the Agent Tools group remains.
const anotherTool: LiveTool = {
  name: "another_tool",
  agentDescription: "Another Agent tool.",
  inputSchema: {
    type: "object",
    properties: { text: { type: "string" } },
    required: ["text"],
  },
  group: "agent",
};
const pageObjects: LiveTool = {
  name: "page_objects",
  agentDescription: "Returns the Page Objects on the page now as a tree.",
  inputSchema: { type: "object", properties: {} },
  group: "agent",
};
const listPageDefinition =
  "ListPage\n  newItemInput\n\n  // Add an item to the list.\n  addItem(text: string)";
/** The runtime's definitions: only ListPage is known. */
const definitionText = (className: string) =>
  className === "ListPage" ? listPageDefinition : "";

/** A run slot that shows which tool it was asked to run. */
const runSlot: RenderRun = ({ toolName }) => (
  <form aria-label={`Run ${toolName}`}>
    <button type="submit">Run</button>
  </form>
);

function renderTools({
  tools = [pageObjects, anotherTool, addItem],
  onSelect = vi.fn(),
}: {
  tools?: LiveTool[];
  onSelect?: (selection: Selection) => void;
} = {}) {
  function Harness() {
    const [selection, setSelection] = useState<Selection>(pageSelection);
    const select = (next: Selection) => {
      onSelect(next);
      setSelection(next);
    };
    const lens = toolsLens({
      tools,
      definitionText,
      selection,
      onSelect: select,
      renderRun: runSlot,
    });
    return (
      <div className="flex h-150">
        <NavigatorFrame
          lenses={[lens]}
          activeLens="tools"
          onLensChange={() => {}}
          onSelect={select}
        />
        <DetailPaneFrame>{lens.detail(selection)}</DetailPaneFrame>
      </div>
    );
  }
  unmounts.push(renderPart(<Harness />));
}

it("lists the live tools as Page Object Tools and Agent Tools, with page_objects among the Page Object Tools", async () => {
  renderTools();

  await expect
    .poll(() => navigator.tools.listed())
    .toEqual({
      "Page Object Tools": ["page_objects", "ListPage.addItem"],
      "Agent Tools": ["another_tool"],
    });
});

it("marks only the tool whose page is open as the current one", async () => {
  renderTools();

  await navigator.tools.tool("ListPage.addItem").click();

  await expect
    .poll(() =>
      navigator.tools.tool("ListPage.addItem").getAttribute("aria-current")
    )
    .toBe("true");
  expect(
    await navigator.tools.tool("another_tool").getAttribute("aria-current")
  ).toBeNull();
});

const archive: LiveTool = {
  name: "ListItem.archive",
  inputSchema: { type: "object", properties: {} },
  group: "pageObject",
  className: "ListItem",
  available: true,
};
const covered = { available: false, reason: "Cookie banner in front" };

it("marks a tool that can't run, and says why to a pointer, to the keyboard and to assistive technology", async () => {
  renderTools({
    tools: [
      { ...addItem, ...covered },
      { ...archive, items: [{}, {}] },
    ],
  });
  const { tools } = navigator;
  const tool = tools.tool("ListPage.addItem");
  const tooltip = page.getByRole("tooltip");

  await expect.poll(() => tools.isMarked("ListPage.addItem")).toBe(true);
  expect(await tool.getAttribute("aria-description")).toBe(
    "Can't run: Cookie banner in front"
  );
  // One that can run stays a bare name.
  const other = tools.tool("ListItem.archive");
  expect(await tools.isMarked("ListItem.archive")).toBe(false);
  expect(await other.getAttribute("aria-description")).toBeNull();
  await other.press("Shift");
  await other.hover();
  // Long enough for the tooltip's delay.
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(await tooltip.count()).toBe(0);

  await tool.press("Shift");
  await expect
    .poll(() => tooltip.textContent())
    .toBe("Can't run: Cookie banner in front");
  expect(
    await page.locator('[data-slot="tooltip-content"]').textContent()
    // What shows, then what assistive technology reads.
  ).toBe("Can't run: Cookie banner in front".repeat(2));
  await other.press("Shift");
  await expect.poll(() => tooltip.count()).toBe(0);
  await tool.hover();
  await expect.poll(() => tooltip.count()).toBe(1);
});

it("counts the items a tool can run on, unless it is all or none", async () => {
  const refused = { available: false, reason: "Archived" };
  renderTools({
    tools: [
      { ...archive, items: [refused, {}, refused] },
      { ...archive, name: "ListItem.mark", ...refused, items: [refused, {}] },
      {
        ...archive,
        name: "ListItem.remove",
        destructive: true,
        ...refused,
        items: [refused, refused],
      },
    ],
  });
  const row = async (name: string) => {
    const tool = navigator.tools.tool(name);
    return [
      await tool.textContent(),
      await navigator.tools.isMarked(name),
      await tool.getAttribute("aria-description"),
    ];
  };

  await expect
    .poll(() => row("ListItem.archive"))
    .toEqual(["ListItem.archive1 of 3", false, "Can run on 1 of 3 items"]);
  // The items are the later news, as the card shows them.
  expect(await row("ListItem.mark")).toEqual([
    "ListItem.mark1 of 2",
    false,
    "Can run on 1 of 2 items",
  ]);
  expect(await row("ListItem.remove")).toEqual([
    "ListItem.remove",
    true,
    "Destructive. Can't run on any of 2 items: Archived",
  ]);
});

it("marks a destructive tool on its page only, with the destructive mark beside its name", async () => {
  const removeItem: LiveTool = {
    name: "ListItem.remove",
    inputSchema: { type: "object", properties: {} },
    group: "pageObject",
    className: "ListItem",
    destructive: true,
  };
  renderTools({ tools: [pageObjects, addItem, removeItem] });

  await expect
    .poll(() => navigator.tools.row("ListItem.remove").textContent())
    .toBe("ListItem.remove");
  // No warning sign on the row; assistive technology still hears it.
  expect(
    await navigator.tools.row("ListItem.remove").locator("svg").count()
  ).toBe(0);
  expect(
    await navigator.tools
      .tool("ListItem.remove")
      .getAttribute("aria-description")
  ).toBe("Destructive");

  await navigator.tools.tool("ListItem.remove").click();
  await expect
    .poll(() => detail.toolPage.destructiveMark.textContent())
    .toBe("Destructive");
  await navigator.tools.tool("ListPage.addItem").click();
  await expect
    .poll(() => detail.toolPage.title.textContent())
    .toBe("ListPage.addItem");
  expect(await detail.toolPage.destructiveMark.count()).toBe(0);
});

it("opens a tool's page with its description, then the run slot", async () => {
  const onSelect = vi.fn();
  renderTools({ onSelect });

  await navigator.tools.tool("ListPage.addItem").click();

  expect(onSelect).toHaveBeenCalledExactlyOnceWith({
    kind: "tool",
    name: "ListPage.addItem",
  });
  const { toolPage } = detail;
  await expect
    .poll(() => toolPage.title.textContent())
    .toBe("ListPage.addItem");
  expect(await toolPage.description.textContent()).toBe(
    "Add an item to the list."
  );
  const runSlotForm = toolPage.root.getByRole("form", {
    name: "Run ListPage.addItem",
  });
  const top = async (locator: typeof runSlotForm) =>
    (await locator.boundingBox())?.y ?? Number.NaN;
  expect(await top(toolPage.title)).toBeLessThan(
    await top(toolPage.description)
  );
  expect(await top(toolPage.description)).toBeLessThan(await top(runSlotForm));
  expect(await toolPage.root.getByRole("heading").count()).toBe(1);
});

it("shows a tool without a description with no empty paragraph", async () => {
  renderTools({ tools: [{ ...anotherTool, agentDescription: "" }] });

  await navigator.tools.tool("another_tool").click();

  await expect
    .poll(() => detail.toolPage.title.textContent())
    .toBe("another_tool");
  expect(await detail.toolPage.description.count()).toBe(0);
  expect(
    await detail.toolPage.root
      .getByRole("form", { name: "Run another_tool" })
      .count()
  ).toBe(1);
});

it("keeps the last segment of a long tool name in view, and names it in full on hover", async () => {
  const prefix =
    "EnterpriseSubscriptionBillingReconciliationDashboardPage.lineItems";
  const name = `${prefix}.archive`;
  renderTools({ tools: [{ ...addItem, name }] });
  const entry = navigator.tools.tool(name);

  await expect.poll(() => entry.getAttribute("aria-label")).toBe(name);
  expect(await entry.getByTitle(name, { exact: true }).count()).toBe(1);
  const cut = (text: string) =>
    entry
      .getByText(text, { exact: true })
      .evaluate((part) => part.scrollWidth > part.clientWidth);
  expect(await cut(prefix)).toBe(true);
  expect(await cut(".archive")).toBe(false);
});

it("links a Page Object Tool to its Page Object Model by the class name its title starts with", async () => {
  const onSelect = vi.fn();
  renderTools({ onSelect });
  await navigator.tools.tool("ListPage.addItem").click();
  await expect
    .poll(() => detail.toolPage.modelLink.textContent())
    .toBe("ListPage");
  expect(await detail.toolPage.kind.textContent()).toBe("Page Object Tool");

  await detail.toolPage.modelLink.click();

  expect(onSelect).toHaveBeenLastCalledWith({
    kind: "model",
    className: "ListPage",
  });
});

it("shows what the model sees of a Page object tool: its model's definition and its schema", async () => {
  renderTools();
  await navigator.tools.tool("ListPage.addItem").click();
  const { modelSees } = detail.toolPage;

  await modelSees.open();

  await expect
    .poll(() => modelSees.toggle.textContent())
    .toBe("What the model sees · definition and 1 tool schema");
  expect(await modelSees.definitions.textContent()).toBe(listPageDefinition);
  expect(await modelSees.schemaValue("ListPage.addItem")).toEqual(
    addItem.inputSchema
  );
});

it("shows only the schema of a tool without a Page Object Model", async () => {
  renderTools();
  await navigator.tools.tool("another_tool").click();
  const { modelSees } = detail.toolPage;

  await modelSees.open();

  await expect
    .poll(() => modelSees.toggle.textContent())
    .toBe("What the model sees · 1 tool schema");
  expect(await modelSees.definitions.count()).toBe(0);
  expect(await modelSees.schemaValue("another_tool")).toEqual(
    anotherTool.inputSchema
  );
  expect(await detail.toolPage.modelLink.count()).toBe(0);
});

it("has no page for a tool that is no longer live", () => {
  const lens = toolsLens({
    tools: [anotherTool],
    definitionText,
    selection: { kind: "tool", name: "ListPage.addItem" },
    onSelect: () => {},
    renderRun: runSlot,
  });

  // No view: the app treats the selection as stale and falls back.
  expect(lens.detail({ kind: "tool", name: "ListPage.addItem" })).toBe(
    undefined
  );
});
