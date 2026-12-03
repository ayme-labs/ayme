import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import type { PageModel, PageObjectNode } from "../domain/pageModel";
import { defaultPreferences } from "../../panel/domain";
import { DetailPane } from "../../panel/view";
import {
  type Lens,
  type LensId,
  type OnHover,
  type RenderRun,
  type Selection,
} from "../../navigation/domain";
import { Navigator } from "../../navigation/presentation";
import {
  collection,
  component,
  page as pageObject,
  type Contents,
} from "../../../testing/page-model/pageModel";
import { renderPart } from "../../../testing/renderPart";
import {
  DetailPane as DetailPanePart,
  Navigator as NavigatorPart,
} from "../../../testing";
import { modelLens } from "./modelLens";
import type { ObjectTree } from "../domain/objectTree";

// Component tests: the Model lens in the navigator and the detail pane, with
// a fixture page model, driven through the Inspector's page objects on
// playwright-lite. The page's hover highlight and the run slot are stand-ins, so the
// evidence covers what the lens shows and which callbacks it calls.

const page = createPage();
const navigator = new NavigatorPart(
  page.getByRole("navigation", { name: "Navigator" })
);
const lens = navigator.model;
const detail = new DetailPanePart(
  page.getByRole("region", { name: "Selected" })
).model;
const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
});

const item = (label: string): Contents => ({
  locators: ["archiveButton"],
  actions: [{ name: "archive", description: `Archive ${label}.` }],
});

const todoPage = pageObject("TodoPage", {
  locators: ["newItemInput"],
  actions: [
    {
      name: "addItem",
      description: "Add an item.",
      signature: "(text: string)",
    },
  ],
  children: [
    collection("items", "TodoItem", [item("Water plants"), item("Pay rent")]),
    component("archiveDialog", "ArchiveDialog", {
      locators: ["confirmButton"],
      live: false,
    }),
  ],
});

const pageModel: PageModel = {
  objects: [todoPage],
  models: [
    {
      className: "TodoPage",
      members: [
        {
          name: "newItemInput",
          kind: "locator",
          path: "TodoPage.newItemInput",
        },
        {
          name: "items",
          kind: "component",
          className: "TodoItem",
          collection: true,
          path: "TodoPage.items",
        },
      ],
      actions: [
        {
          name: "addItem",
          signature: "(text: string)",
          toolName: "TodoPage.addItem",
          live: true,
        },
      ],
      instancePaths: ["TodoPage"],
    },
    {
      className: "TodoItem",
      members: [
        {
          name: "archiveButton",
          kind: "locator",
          path: "TodoItem.archiveButton",
        },
      ],
      actions: [
        {
          name: "archive",
          signature: "()",
          toolName: "TodoItem.archive",
          live: true,
        },
      ],
      instancePaths: ["TodoPage.items[0]", "TodoPage.items[1]"],
    },
    {
      className: "ArchiveDialog",
      members: [
        {
          name: "confirmButton",
          kind: "locator",
          path: "ArchiveDialog.confirmButton",
        },
      ],
      actions: [
        {
          name: "confirm",
          description: "Confirm the archive.",
          signature: "()",
          toolName: "ArchiveDialog.confirm",
          live: false,
        },
      ],
      instancePaths: [],
    },
  ],
};

// Another lens to switch to, standing in for the Structure lens.
const structureLens: Lens = {
  id: "structure",
  label: "Structure",
  tree: <p>The Structure tree</p>,
  searchEntries: [],
  legend: {},
  detail: () => undefined,
};

function renderLens({
  selection: initial = { kind: "page" },
  pageModel: initialModel = pageModel,
}: { selection?: Selection; pageModel?: PageModel } = {}) {
  const onHover = vi.fn<OnHover>();
  const onSelect = vi.fn();
  const renderRun = vi.fn<RenderRun>(({ toolName }) => (
    <button type="button">Run {toolName}</button>
  ));

  function Harness() {
    const [selection, setSelection] = useState(initial);
    const [activeLens, setActiveLens] = useState<LensId>("model");
    const [panes, setPanes] = useState(defaultPreferences.modelPanes);
    const [objectTree, setObjectTree] = useState<ObjectTree>({ open: {} });
    const [shownModel, setModel] = useState(initialModel);
    setPageModel = setModel;
    const model = modelLens({
      host: "localhost:5173",
      pageModel: shownModel,
      pageTools: ["snapshot", "goal"],
      selection,
      onSelect: (next) => {
        onSelect(next);
        setSelection(next);
      },
      onHover,
      renderRun,
      panes,
      onPanesChange: setPanes,
      objectTree,
      onObjectTreeChange: setObjectTree,
    });
    return (
      <div className="flex" style={{ width: 800, height: 600 }}>
        <Navigator
          lenses={[model, structureLens]}
          activeLens={activeLens}
          onLensChange={setActiveLens}
          onSelect={(next) => {
            onSelect(next);
            setSelection(next);
          }}
          onHover={onHover}
        />
        <DetailPane>{model.detail(selection)}</DetailPane>
      </div>
    );
  }
  let setPageModel: (pageModel: PageModel) => void = () => {};
  unmounts.push(renderPart(<Harness />));
  return {
    onHover,
    onSelect,
    renderRun,
    /** Stands in for the page changing under the Inspector. */
    changePage: (next: PageModel) => setPageModel(next),
  };
}

async function height(locator: typeof lens.root) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("The pane is not visible.");
  return box.height;
}

it("shows the Page Objects on this page as a tree, marking only those not on the page", async () => {
  renderLens();

  await expect
    .poll(() => lens.objectTree.getByRole("treeitem").allTextContents())
    .toEqual([
      "/localhost:5173",
      "TodoPagepage",
      "itemsTodoItem[2]",
      "[0]TodoItem",
      "[1]TodoItem",
      "archiveDialogArchiveDialog",
    ]);
  expect(await lens.isNotOnPage(lens.object("TodoPage.archiveDialog"))).toBe(
    true
  );
  expect(await lens.isNotOnPage(lens.object("TodoPage.items[1]"))).toBe(false);
  // Being there is what a row means: a present one carries no mark.
  expect(
    await lens.object("TodoPage.items[1]").getAttribute("aria-description")
  ).toBeNull();
});

// A page with a dialog that isn't open: its Page Object and its children
// aren't on the page.
const withDialog = (dialogLive: boolean): PageModel => ({
  objects: [
    pageObject("InboxPage", {
      children: [
        component("taskDialog", "TaskDialog", {
          live: dialogLive,
          children: [
            component("taskForm", "TaskForm", {
              live: dialogLive,
              children: [
                component("titleInput", "Input", { live: dialogLive }),
              ],
            }),
          ],
        }),
        component("list", "TaskList"),
      ],
    }),
  ],
  models: [],
});

it("closes an object that is not on the page, and opens one that is", async () => {
  renderLens({ pageModel: withDialog(false) });

  await expect
    .poll(() => lens.objectPaths())
    .toEqual(["Page /", "InboxPage", "InboxPage.taskDialog", "InboxPage.list"]);
  expect(await lens.isOpen("InboxPage")).toBe(true);
  expect(await lens.isOpen("InboxPage.taskDialog")).toBe(false);
  expect(await lens.isOpen("InboxPage.list")).toBe(null);
});

it("opens and closes an object with its chevron, without selecting it", async () => {
  const { onSelect } = renderLens({ pageModel: withDialog(false) });

  await lens.toggleObject("InboxPage.taskDialog");

  await expect
    .poll(() => lens.objectPaths())
    .toEqual([
      "Page /",
      "InboxPage",
      "InboxPage.taskDialog",
      "InboxPage.taskDialog.taskForm",
      "InboxPage.list",
    ]);
  await lens.toggleObject("InboxPage");
  await expect.poll(() => lens.objectPaths()).toEqual(["Page /", "InboxPage"]);
  expect(onSelect).not.toHaveBeenCalled();
});

it("opens an object with the right arrow key and closes it with the left", async () => {
  renderLens({ pageModel: withDialog(false) });

  await lens.pressOnObject("InboxPage.taskDialog", "ArrowRight");
  await expect.poll(() => lens.isOpen("InboxPage.taskDialog")).toBe(true);
  await lens.pressOnObject("InboxPage.taskDialog", "ArrowLeft");

  await expect.poll(() => lens.isOpen("InboxPage.taskDialog")).toBe(false);
});

it("opens and closes untouched objects as they come and go, and keeps the ones set by hand", async () => {
  const { changePage } = renderLens({ pageModel: withDialog(false) });
  await lens.toggleObject("InboxPage.taskDialog");
  await expect.poll(() => lens.isOpen("InboxPage.taskDialog")).toBe(true);

  changePage(withDialog(true));

  await expect
    .poll(() => lens.isOpen("InboxPage.taskDialog.taskForm"))
    .toBe(true);
  changePage(withDialog(false));
  await expect
    .poll(() => lens.objectPaths())
    .toEqual([
      "Page /",
      "InboxPage",
      "InboxPage.taskDialog",
      "InboxPage.taskDialog.taskForm",
      "InboxPage.list",
    ]);
  expect(await lens.isOpen("InboxPage.taskDialog.taskForm")).toBe(false);
});

it("opens the objects around a selection inside a closed one", async () => {
  renderLens({
    pageModel: withDialog(false),
    selection: {
      kind: "object",
      path: "InboxPage.taskDialog.taskForm.titleInput",
    },
  });

  await expect
    .poll(() =>
      lens
        .object("InboxPage.taskDialog.taskForm.titleInput")
        .getAttribute("aria-selected")
    )
    .toBe("true");
  expect(await lens.isOpen("InboxPage.taskDialog")).toBe(true);
  expect(await lens.isOpen("InboxPage.taskDialog.taskForm")).toBe(true);
});

it("opens the objects around a selection that comes before its object does, as after a reload", async () => {
  const { changePage } = renderLens({
    pageModel: { objects: [], models: [] },
    selection: { kind: "object", path: "InboxPage.taskDialog.taskForm" },
  });
  await expect.poll(() => lens.objectPaths()).toEqual(["Page /"]);

  changePage(withDialog(false));

  await expect.poll(() => lens.isOpen("InboxPage.taskDialog")).toBe(true);
  await lens.toggleObject("InboxPage.taskDialog");
  changePage(withDialog(false));
  await expect.poll(() => lens.isOpen("InboxPage.taskDialog")).toBe(false);
});

it("keeps an object closed around the selection after switching lenses and back", async () => {
  renderLens({
    pageModel: withDialog(false),
    selection: { kind: "object", path: "InboxPage.taskDialog.taskForm" },
  });
  await expect.poll(() => lens.isOpen("InboxPage.taskDialog")).toBe(true);
  await lens.toggleObject("InboxPage.taskDialog");
  await expect.poll(() => lens.isOpen("InboxPage.taskDialog")).toBe(false);

  await navigator.showLens("Structure");
  await expect.poll(() => lens.objectTree.count()).toBe(0);
  await navigator.showLens("Model");

  await expect.poll(() => lens.objectTree.count()).toBe(1);
  expect(await lens.isOpen("InboxPage.taskDialog")).toBe(false);
});

it("moves focus to the object that closes as it leaves the page, from a row under it", async () => {
  const { changePage } = renderLens({ pageModel: withDialog(true) });
  await lens.object("InboxPage.taskDialog.taskForm").focus();

  changePage(withDialog(false));

  await expect.poll(() => lens.hasFocus("InboxPage.taskDialog")).toBe(true);
});

it("keeps focus on a row as its object comes onto the page", async () => {
  const { changePage } = renderLens({ pageModel: withDialog(false) });
  await lens.object("InboxPage.taskDialog").focus();

  changePage(withDialog(true));

  await expect
    .poll(() => lens.isNotOnPage(lens.object("InboxPage.taskDialog")))
    .toBe(false);
  expect(await lens.hasFocus("InboxPage.taskDialog")).toBe(true);
});

it("shows no tooltip for a row that goes missing after focus has left it", async () => {
  const { changePage } = renderLens({ pageModel: withDialog(true) });
  await lens.object("InboxPage.taskDialog").focus();
  await lens.object("Page /").focus();

  changePage(withDialog(false));

  await expect
    .poll(() => lens.isNotOnPage(lens.object("InboxPage.taskDialog")))
    .toBe(true);
  // Long enough for the tooltip's delay.
  await new Promise((resolve) => setTimeout(resolve, 700));
  expect(await page.locator('[data-slot="tooltip-content"]').count()).toBe(0);
});

it("keeps focus on a model's child as the model's first Page Object comes", async () => {
  const editorModel = (onPage: boolean): PageModel => ({
    objects: onPage
      ? [pageObject("Editor", { children: [component("toolbar", "Toolbar")] })]
      : [],
    models: [
      {
        className: "Editor",
        members: [
          {
            name: "toolbar",
            kind: "component",
            className: "Toolbar",
            path: "Editor.toolbar",
          },
        ],
        actions: [],
        instancePaths: onPage ? ["Editor"] : [],
      },
    ],
  });
  const { changePage } = renderLens({
    selection: { kind: "model", className: "Editor" },
    pageModel: editorModel(false),
  });
  const toolbar = detail.member("toolbar");
  await toolbar.focus();

  changePage(editorModel(true));

  await expect
    .poll(() => toolbar.getAttribute("aria-description"))
    .toBe("Toolbar");
  expect(
    await toolbar.evaluate(
      (row) => (row.getRootNode() as Document).activeElement === row
    )
  ).toBe(true);
});

it("moves focus to the closest row left when the focused object is gone from the page model", async () => {
  const withItems = (count: number): PageModel => ({
    objects: [
      pageObject("InboxPage", {
        children: [
          component("taskDialog", "TaskDialog", {
            live: count > 0,
            children: [
              collection(
                "tasks",
                "Task",
                Array.from({ length: count }, () => ({}))
              ),
            ],
          }),
        ],
      }),
    ],
    models: [],
  });
  const { changePage } = renderLens({ pageModel: withItems(1) });
  await lens.object("InboxPage.taskDialog.tasks[0]").focus();

  changePage(withItems(0));

  await expect.poll(() => lens.hasFocus("InboxPage.taskDialog")).toBe(true);
});

it("lists every Page Object Model the page knows, marking only those not on the page", async () => {
  renderLens();

  await expect
    .poll(() => lens.modelNames())
    .toEqual(["TodoPage", "TodoItem", "ArchiveDialog"]);
  expect(await lens.isNotOnPage(lens.model("ArchiveDialog"))).toBe(true);
  expect(await lens.isNotOnPage(lens.model("TodoItem"))).toBe(false);
  expect(
    await lens.model("TodoItem").getAttribute("aria-description")
  ).toBeNull();
});

it("counts the live Page Objects and those not on the page in the legend", async () => {
  renderLens();

  await expect
    .poll(() => navigator.legend.textContent())
    .toBe("3 live1 not on page");
});

it("collapses each pane to its header", async () => {
  renderLens();

  await lens.togglePane("On this page");

  await expect.poll(() => lens.objectTree.count()).toBe(0);
  expect(
    await lens.paneToggle("On this page").getAttribute("aria-expanded")
  ).toBe("false");
  expect(await lens.modelList.isVisible()).toBe(true);
  expect(await lens.divider.count()).toBe(0);

  await lens.togglePane("On this page");
  await lens.togglePane("Page object models");

  await expect.poll(() => lens.modelList.count()).toBe(0);
  expect(await lens.objectTree.isVisible()).toBe(true);
});

it("gives one pane more height as the divider is dragged toward the other", async () => {
  renderLens();
  const objects = lens.pane("On this page");
  const models = lens.pane("Page object models");
  await expect.poll(() => lens.divider.isVisible()).toBe(true);
  const before = {
    objects: await height(objects),
    models: await height(models),
  };

  await lens.dragDivider(60);

  await expect.poll(() => height(objects)).toBeGreaterThan(before.objects + 40);
  expect(await height(models)).toBeLessThan(before.models - 40);
});

it("keeps the panes and the divider as they were left when switching lenses", async () => {
  renderLens();
  const objects = lens.pane("On this page");
  await expect.poll(() => lens.divider.isVisible()).toBe(true);
  const before = await height(objects);
  await lens.dragDivider(60);
  await expect.poll(() => height(objects)).toBeGreaterThan(before + 40);
  const dragged = await height(objects);
  await lens.togglePane("Page object models");

  await navigator.showLens("Structure");
  await expect.poll(() => lens.objectTree.count()).toBe(0);
  await navigator.showLens("Model");

  await expect
    .poll(() =>
      lens.paneToggle("Page object models").getAttribute("aria-expanded")
    )
    .toBe("false");
  await lens.togglePane("Page object models");
  await expect.poll(() => height(objects)).toBe(dragged);
});

it("highlights an object while it is hovered, and selects it when it is picked", async () => {
  const { onHover, onSelect } = renderLens();
  const secondItem = lens.object("TodoPage.items[1]");

  await secondItem.hover();
  await expect
    .poll(() => onHover.mock.lastCall)
    .toEqual([{ path: "TodoPage.items[1]" }]);
  await secondItem.click();

  expect(onSelect).toHaveBeenCalledExactlyOnceWith({
    kind: "object",
    path: "TodoPage.items[1]",
  });
  await expect
    .poll(() => secondItem.getAttribute("aria-selected"))
    .toBe("true");
  await lens.object("Page /").hover();
  expect(onHover.mock.lastCall).toEqual([undefined]);
});

it("doesn't highlight an object that is not on the page", async () => {
  const { onHover } = renderLens();

  await lens.object("TodoPage.archiveDialog").hover();
  await lens.object("TodoPage.items[0]").hover();

  await expect
    .poll(() => onHover.mock.calls)
    .toEqual([[{ path: "TodoPage.items[0]" }]]);
});

it("highlights a member while it is hovered, until the pointer leaves", async () => {
  const { onHover, onSelect } = renderLens({
    selection: { kind: "object", path: "TodoPage" },
  });
  const input = detail.member("newItemInput");

  await input.hover();
  await expect
    .poll(() => onHover.mock.lastCall)
    .toEqual([{ path: "TodoPage.newItemInput" }]);
  await detail.title.hover();

  await expect.poll(() => onHover.mock.lastCall).toEqual([undefined]);
  expect(onSelect).not.toHaveBeenCalled();
});

it("shows an object's children as the page probe found them, marking only the one not on the page", async () => {
  renderLens({ selection: { kind: "object", path: "TodoPage" } });

  await expect
    .poll(() => detail.memberDescription("newItemInput"))
    .toBe("locator · 1 match");
  expect(await detail.memberDescription("items")).toBe("TodoItem[] · 2 items");
  expect(await detail.memberDescription("archiveDialog")).toBe(
    "ArchiveDialog · Not present"
  );
});

it("links an object to its Page Object Model", async () => {
  const { onSelect } = renderLens({
    selection: { kind: "object", path: "TodoPage.items[0]" },
  });

  await detail.modelLink.click();

  expect(onSelect).toHaveBeenCalledWith({
    kind: "model",
    className: "TodoItem",
  });
  await expect.poll(() => detail.title.textContent()).toBe("TodoItem");
});

it("runs the page-wide tools from the page's detail through the run slot", async () => {
  const { renderRun } = renderLens();

  await expect
    .poll(() => detail.section("Tools").textContent())
    .toBe("Tools · 2Run snapshotRun goal");
  expect(renderRun).toHaveBeenCalledWith({ toolName: "snapshot" });
  expect(renderRun).toHaveBeenCalledWith({ toolName: "goal" });
});

it("runs an object's actions through the run slot", async () => {
  const { renderRun } = renderLens({
    selection: { kind: "object", path: "TodoPage" },
  });

  await expect
    .poll(() => detail.section("Actions").textContent())
    .toContain("Run TodoPage.addItem");
  expect(renderRun).toHaveBeenCalledWith({ toolName: "TodoPage.addItem" });
});

it("runs a collection item's actions on that item", async () => {
  const { renderRun } = renderLens({
    selection: { kind: "object", path: "TodoPage.items[1]" },
  });

  await expect
    .poll(() => detail.section("Actions").textContent())
    .toContain("Run TodoItem.archive");
  expect(renderRun).toHaveBeenCalledWith({
    toolName: "TodoItem.archive",
    item: "TodoPage.items[1]",
  });
});

it("lists a model's instances on this page, its actions and its children", async () => {
  renderLens({ selection: { kind: "model", className: "TodoItem" } });

  await expect
    .poll(() =>
      detail.section("On this page").getByRole("button").allTextContents()
    )
    .toEqual(["TodoPage.items[0]", "TodoPage.items[1]"]);
  expect(await detail.section("Actions").textContent()).toContain(
    "Run TodoItem.archive"
  );
  // Its icon shows it is a locator; assistive technology hears it.
  expect(await detail.memberDescription("archiveButton")).toBe("locator");
  expect(await detail.memberIcon("archiveButton")).toBe("Locator");
});

it("marks a model's child missing when it is on none of the model's Page Objects", async () => {
  const withoutButton = (node: PageObjectNode): PageObjectNode => ({
    ...node,
    members: node.members.map((member) =>
      member.name === "archiveButton"
        ? {
            name: member.name,
            kind: member.kind,
            live: false,
            path: member.path,
          }
        : member
    ),
    children: node.children.map(withoutButton),
  });
  renderLens({
    selection: { kind: "model", className: "TodoItem" },
    pageModel: { ...pageModel, objects: pageModel.objects.map(withoutButton) },
  });

  await expect
    .poll(() => detail.memberDescription("archiveButton"))
    .toBe("locator · Not present");
});

it("goes from a model's instance to that Page Object", async () => {
  const { onHover, onSelect } = renderLens({
    selection: { kind: "model", className: "TodoItem" },
  });
  const instance = detail.instance("TodoPage.items[1]");

  await instance.hover();
  await expect
    .poll(() => onHover.mock.lastCall)
    .toEqual([{ path: "TodoPage.items[1]" }]);
  await instance.click();

  expect(onSelect).toHaveBeenLastCalledWith({
    kind: "object",
    path: "TodoPage.items[1]",
  });
});

it("tells a model's locators from its child Page Objects by their icons", async () => {
  renderLens({ selection: { kind: "model", className: "TodoPage" } });

  await expect.poll(() => detail.memberIcon("newItemInput")).toBe("Locator");
  expect(await detail.memberIcon("items")).toBe("Page object");
});

it("selects a Page Object's member by clicking it, and shows it", async () => {
  const { onSelect } = renderLens({
    selection: { kind: "object", path: "TodoPage" },
  });

  await detail.member("newItemInput").click();

  expect(onSelect).toHaveBeenCalledExactlyOnceWith({
    kind: "member",
    path: "TodoPage.newItemInput",
  });
  await expect
    .poll(() => detail.title.textContent())
    .toBe("TodoPage.newItemInput");
  expect(await detail.fact("Declared as").textContent()).toBe("newItemInput");
  expect(await detail.fact("On the page").textContent()).toBe("1 match");
  expect(await detail.fact("Owner").textContent()).toBe("TodoPage");
});

/** A dashboard whose runs table declares its rows, with a description. */
function runsDashboard(): PageModel {
  const dashboard = pageObject("Dashboard", {
    children: [
      component("runs", "RunsTable", { locatorCollections: { rows: 3 } }),
    ],
  });
  const runs = dashboard.children[0]!;
  return {
    objects: [
      {
        ...dashboard,
        children: [
          {
            ...runs,
            members: [{ ...runs.members[0]!, description: "One row per run." }],
          },
        ],
      },
    ],
    models: [
      {
        className: "RunsTable",
        members: [
          {
            name: "rows",
            kind: "locator",
            collection: true,
            description: "One row per run.",
            path: "RunsTable.rows",
          },
        ],
        actions: [],
        instancePaths: ["Dashboard.runs"],
      },
    ],
  };
}

it("shows a declared child's description beside its live state", async () => {
  renderLens({
    selection: { kind: "member", path: "Dashboard.runs.rows" },
    pageModel: runsDashboard(),
  });

  await expect
    .poll(() => detail.description.textContent())
    .toBe("One row per run.");
  expect(await detail.fact("Declared as").textContent()).toBe("rows[]");
  expect(await detail.fact("On the page").textContent()).toBe("3 matches");
});

it("shows a model's declared child's description", async () => {
  renderLens({
    selection: { kind: "member", path: "RunsTable.rows" },
    pageModel: runsDashboard(),
  });

  await expect
    .poll(() => detail.description.textContent())
    .toBe("One row per run.");
  expect(await detail.fact("Owner").textContent()).toBe("RunsTable");
});

it("goes from a member to the Page Object it belongs to", async () => {
  const { onSelect } = renderLens({
    selection: { kind: "member", path: "TodoPage.items[1].archiveButton" },
  });

  await detail.ownerLink.click();

  expect(onSelect).toHaveBeenCalledExactlyOnceWith({
    kind: "object",
    path: "TodoPage.items[1]",
  });
  await expect
    .poll(() => detail.title.textContent())
    .toBe("TodoPage.items[1]: TodoItem");
});

it("shows how a child Page Object member is declared, and goes to its Page Object", async () => {
  const { onSelect } = renderLens({
    selection: { kind: "member", path: "TodoPage.items" },
  });

  await expect
    .poll(() => detail.fact("Declared as").textContent())
    .toBe("items: TodoItem[]");
  expect(await detail.fact("On the page").textContent()).toBe("2 items");
  await detail.objectLink("TodoPage.items").click();
  expect(onSelect).toHaveBeenLastCalledWith({
    kind: "object",
    path: "TodoPage.items",
  });
});

it("names a member's owner, Page Object and model in full on their links", async () => {
  renderLens({ selection: { kind: "member", path: "TodoPage.items" } });

  await expect
    .poll(() =>
      detail.ownerLink.getByTitle("TodoPage", { exact: true }).count()
    )
    .toBe(1);
  expect(
    await detail
      .objectLink("TodoPage.items")
      .getByTitle("TodoPage.items", { exact: true })
      .count()
  ).toBe(1);
  // The model's name is in the title, which wraps rather than cuts it.
  expect(await detail.modelLink.textContent()).toBe("TodoItem");
  expect(await detail.title.textContent()).toBe("TodoPage.items: TodoItem[]");
});

it("names the tree's objects and the models in full on hover", async () => {
  renderLens();

  await expect
    .poll(() =>
      lens
        .object("TodoPage.archiveDialog")
        .getByTitle("archiveDialog", { exact: true })
        .count()
    )
    .toBe(1);
  expect(
    await lens.model("TodoItem").getByTitle("TodoItem", { exact: true }).count()
  ).toBe(1);
});

const sideways = () =>
  page
    .getByRole("region", { name: "Selected" })
    .evaluate((pane) => pane.scrollWidth > pane.clientWidth);

const longClassName =
  "EnterpriseSubscriptionBillingReconciliationDashboardInvoiceLineItemRowWithOutstandingBalanceAndCreditNotes";

it("keeps a child's long class name within the pane, wrapping it in the title", async () => {
  renderLens({
    selection: { kind: "member", path: "BillingPage.lineItem" },
    pageModel: {
      objects: [
        pageObject("BillingPage", {
          children: [component("lineItem", longClassName)],
        }),
      ],
      models: [],
    },
  });
  await expect.poll(() => detail.modelLink.textContent()).toBe(longClassName);
  expect(await sideways()).toBe(false);
});

it("goes from a child Page Object member to its model", async () => {
  const { onSelect } = renderLens({
    selection: { kind: "member", path: "TodoPage.items" },
  });

  await detail.modelLink.click();

  expect(onSelect).toHaveBeenLastCalledWith({
    kind: "model",
    className: "TodoItem",
  });
});

it("selects a model's member across its Page Objects on the page", async () => {
  const { onSelect } = renderLens({
    selection: { kind: "model", className: "TodoItem" },
  });

  await detail.member("archiveButton").click();

  expect(onSelect).toHaveBeenCalledExactlyOnceWith({
    kind: "member",
    path: "TodoItem.archiveButton",
  });
  await expect
    .poll(() => detail.fact("On the page").textContent())
    .toBe("on 2 of 2 TodoItem objects");
  await detail.ownerLink.click();
  expect(onSelect).toHaveBeenLastCalledWith({
    kind: "model",
    className: "TodoItem",
  });
});

it("selects a child that is not on the page, which says so when hovered", async () => {
  const { onSelect } = renderLens({
    selection: { kind: "object", path: "TodoPage.archiveDialog" },
  });
  const confirmButton = detail.member("confirmButton");

  await confirmButton.hover();
  // It shows "Not present"; assistive technology hears what the row is too.
  await expect
    .poll(() => page.locator('[data-slot="tooltip-content"]').count())
    .toBe(1);
  expect(
    await page.locator('[data-slot="tooltip-content"]').textContent()
  ).toMatch(/^Not present/);
  expect(await page.getByRole("tooltip").textContent()).toBe(
    "locator · Not present"
  );
  await confirmButton.click();
  expect(onSelect).toHaveBeenCalledWith({
    kind: "member",
    path: "TodoPage.archiveDialog.confirmButton",
  });
});

it("shows a selected child of a Page Object that is not on the page as not present, once", async () => {
  renderLens({
    selection: { kind: "member", path: "TodoPage.archiveDialog.confirmButton" },
  });

  await expect.poll(() => detail.notPresentMark.count()).toBe(1);
  expect(await detail.fact("On the page").count()).toBe(0);
  expect(await detail.fact("Owner").textContent()).toBe(
    "TodoPage.archiveDialog"
  );
});

it("says a selected member that is gone is no longer on the page", async () => {
  renderLens({
    selection: { kind: "member", path: "TodoPage.removedButton" },
  });

  await expect
    .poll(() => page.getByRole("region", { name: "Selected" }).textContent())
    .toContain("TodoPage.removedButton is no longer on the page.");
});

it("dims a model's actions when none of its objects is on the page, saying it is not present once, without running them", async () => {
  const { renderRun } = renderLens({
    selection: { kind: "model", className: "ArchiveDialog" },
  });
  const confirm = detail.offPageAction("confirm");

  await expect.poll(() => confirm.getAttribute("aria-disabled")).toBe("true");
  expect(await detail.notPresentMark.count()).toBe(1);
  expect(await confirm.textContent()).not.toContain("Not present");
  expect(
    await confirm.evaluate((element) => getComputedStyle(element).opacity)
  ).not.toBe("1");
  expect(renderRun).not.toHaveBeenCalled();
});

it("marks a destructive action of a model that is not on the page", async () => {
  renderLens({
    selection: { kind: "model", className: "LineItem" },
    pageModel: {
      objects: [],
      models: [
        {
          className: "LineItem",
          members: [],
          actions: [
            {
              name: "remove",
              signature: "()",
              toolName: "LineItem.remove",
              destructive: true,
              live: false,
            },
            {
              name: "edit",
              signature: "()",
              toolName: "LineItem.edit",
              live: false,
            },
          ],
          instancePaths: [],
        },
      ],
    },
  });

  await expect
    .poll(() => detail.offPageActionMarkedDestructive("remove"))
    .toBe(true);
  expect(await detail.offPageActionMarkedDestructive("edit")).toBe(false);
});

it("wraps a model's description and its actions' descriptions within the pane when it is not on the page", async () => {
  renderLens({
    selection: { kind: "model", className: longClassName },
    pageModel: {
      objects: [],
      models: [
        {
          className: longClassName,
          members: [],
          actions: [
            {
              name: "reconcile",
              description: `Clicks ${longClassName}.reconcileAgainstExternalAccountingSystemButton.`,
              signature: "()",
              toolName: `LineItem.reconcile`,
              live: false,
            },
          ],
          instancePaths: [],
        },
      ],
    },
  });

  await expect.poll(() => detail.offPageAction("reconcile").count()).toBe(1);
  expect(await sideways()).toBe(false);
});

it("searches the page's objects, models, actions and children", async () => {
  renderLens();

  await navigator.search("archive");

  await expect
    .poll(async () => (await navigator.searchResults.allTextContents()).sort())
    .toEqual(
      [
        "ObjectTodoPage.archiveDialogArchiveDialog · Not present",
        "ActionTodoItem.archive",
        "ChildTodoItem.archiveButtonlocator",
        "POMArchiveDialogPage object · not present",
        "ActionArchiveDialog.confirmConfirm the archive. Not present.",
        "ChildArchiveDialog.confirmButtonlocator",
      ].sort()
    );
});
