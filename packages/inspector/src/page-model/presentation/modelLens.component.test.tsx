import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import type { PageModel, PageObjectNode } from "../domain/pageModel";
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
import { modelLens, pageObjects } from "./modelLens";
import type { ObjectTree } from "../domain/objectTree";

// Component tests: the Model lens in the navigator and the detail pane, with
// a fixture page model, driven through the Inspector's page objects on
// playwright-lite. The page's hover highlight and the run slot are stand-ins, so the
// evidence covers what the lens shows and which callbacks it calls.

const page = createPage();
const navigator = new NavigatorPart(
  page.getByRole("navigation", { name: "Navigator" })
);
const lens = navigator.page;
const models = navigator.model;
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
    const [activeLens, setActiveLens] = useState<LensId>("page");
    const [objectTree, setObjectTree] = useState<ObjectTree>({ open: {} });
    const [shownModel, setModel] = useState(initialModel);
    setPageModel = setModel;
    const select = (next: Selection) => {
      onSelect(next);
      setSelection(next);
    };
    const objects = pageObjects({
      host: "localhost:5173",
      pageModel: shownModel,
      pageTools: ["snapshot", "page_objects"],
      selection,
      onSelect: select,
      onHover,
      renderRun,
      objectTree,
      onObjectTreeChange: setObjectTree,
    });
    // The Page lens's Page Objects, as the Page lens shows them.
    const page: Lens = {
      id: "page",
      label: "Page",
      tree: objects.tree,
      searchEntries: objects.searchEntries,
      detail: objects.detail,
    };
    const model = modelLens({
      pageModel: shownModel,
      selection,
      onSelect: select,
      onHover,
      renderRun,
    });
    return (
      <div className="flex h-150 w-200">
        <Navigator
          lenses={[page, model]}
          activeLens={activeLens}
          onLensChange={setActiveLens}
          onSelect={select}
          onHover={onHover}
        />
        <DetailPane>
          {page.detail(selection) ?? model.detail(selection)}
        </DetailPane>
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

  await navigator.showLens("Model");
  await expect.poll(() => lens.objectTree.count()).toBe(0);
  await navigator.showLens("Page");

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
  await navigator.showLens("Model");

  await expect
    .poll(() => models.modelNames())
    .toEqual(["TodoPage", "TodoItem", "ArchiveDialog"]);
  expect(await models.isNotOnPage(models.model("ArchiveDialog"))).toBe(true);
  expect(await models.isNotOnPage(models.model("TodoItem"))).toBe(false);
  expect(
    await models.model("TodoItem").getAttribute("aria-description")
  ).toBeNull();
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

// Page Object Code that threw, as every output names it.
const dialogThrew =
  "ArchiveDialog at TodoPage.archiveDialog: its present predicate threw boom.";
const inputThrew = "TodoPage.newItemInput: its getter threw boom.";

/** The page model with the dialog's present predicate and the input's getter throwing. */
function withFailures(node: PageObjectNode): PageObjectNode {
  return {
    ...node,
    ...(node.path === "TodoPage.archiveDialog" && { threw: dialogThrew }),
    members: node.members.map((member) =>
      member.name === "newItemInput"
        ? {
            name: member.name,
            kind: member.kind,
            live: false,
            threw: inputThrew,
            path: member.path,
          }
        : member.name === "archiveDialog"
          ? { ...member, threw: dialogThrew }
          : member
    ),
    children: node.children.map(withFailures),
  };
}

it("says why a Page Object whose code threw is not on the page, in its row's tip", async () => {
  renderLens({
    pageModel: { ...pageModel, objects: pageModel.objects.map(withFailures) },
  });
  const dialog = lens.object("TodoPage.archiveDialog");

  await expect
    .poll(() => lens.notOnPageText(dialog))
    .toBe(`Not present. ${dialogThrew}`);
  expect(await lens.isNotOnPage(dialog)).toBe(true);
  await dialog.hover();
  await expect
    .poll(() =>
      page
        .locator("[data-ayme-inspector-root]")
        .getByRole("tooltip")
        .textContent()
    )
    .toBe(`Not present. ${dialogThrew}`);
});

it("shows why a child's read failed under its name, in place of its state", async () => {
  renderLens({
    selection: { kind: "object", path: "TodoPage" },
    pageModel: { ...pageModel, objects: pageModel.objects.map(withFailures) },
  });

  await expect
    .poll(() => detail.memberThrew("newItemInput").textContent())
    .toBe(inputThrew);
  expect(await detail.memberDescription("newItemInput")).toBe(
    `locator · Not present. ${inputThrew}`
  );
  expect(await detail.memberThrew("archiveDialog").textContent()).toBe(
    dialogThrew
  );
  // A child that is simply there or absent says nothing more.
  expect(await detail.memberThrew("items").count()).toBe(0);
});

it("says why a Page Object whose code threw is not on the page, in its detail's head", async () => {
  const { changePage } = renderLens({
    selection: { kind: "object", path: "TodoPage.archiveDialog" },
  });
  await expect.poll(() => detail.notPresentMark.count()).toBe(1);
  // One that is simply absent says nothing more.
  expect(await detail.headThrew.count()).toBe(0);

  changePage({ ...pageModel, objects: pageModel.objects.map(withFailures) });

  await expect.poll(() => detail.headThrew.count()).toBe(1);
  expect(await detail.headThrew.textContent()).toBe(dialogThrew);
});

it("says why a page whose code threw is not present, in its row in the page's detail", async () => {
  const pageThrew = "TodoPage: its root predicate threw boom.";
  renderLens({
    selection: { kind: "page" },
    pageModel: {
      ...pageModel,
      objects: [{ ...todoPage, live: false, threw: pageThrew }],
    },
  });

  await expect
    .poll(() => detail.instance("TodoPage").getAttribute("aria-description"))
    .toBe(`page · Not present. ${pageThrew}`);
});

const itemsThrew = "TodoPage.items: its getter threw boom.";

/** The page model with the items' getter throwing: no items, and why. */
function withItemsThrew(node: PageObjectNode): PageObjectNode {
  return node.path === "TodoPage.items"
    ? {
        ...node,
        live: false,
        threw: itemsThrew,
        itemCount: 0,
        members: [],
        children: [],
      }
    : { ...node, children: node.children.map(withItemsThrew) };
}

it("gives a collection whose getter threw why in place of its item count, in its detail's head", async () => {
  const headCount = (count: string) =>
    page
      .locator("[data-ayme-inspector-root]")
      .getByTitle(count, { exact: true })
      .count();
  const { changePage } = renderLens({
    selection: { kind: "object", path: "TodoPage.items" },
  });
  await expect.poll(() => headCount("2 items")).toBe(1);

  changePage({ ...pageModel, objects: pageModel.objects.map(withItemsThrew) });

  await expect.poll(() => headCount("2 items")).toBe(0);
  expect(await headCount("0 items")).toBe(0);
  expect(await detail.headThrew.allTextContents()).toEqual([itemsThrew]);
});

// A strict-mode violation with Playwright's call log: one unbroken line past
// any box's width, then a dozen more.
const longFirstLine = `ArchiveDialog at TodoPage.archiveDialog: its present predicate threw Error: strict mode violation: ${"getByRole('dialog').filter({ has: getByText('Archive') })".repeat(4)} resolved to 2 elements:`;
const longThrew = [
  longFirstLine,
  ...Array.from(
    { length: 12 },
    (_, line) =>
      `    - waiting for locator('[data-dialog]') to be visible, attempt ${line}: 2 × locator resolved to hidden <div role="dialog" aria-label="Archive">…</div>`
  ),
].join("\n");

/** `withFailures` with the dialog's sentence as long as a real one gets. */
function withLongFailure(node: PageObjectNode): PageObjectNode {
  return {
    ...node,
    ...(node.path === "TodoPage.archiveDialog" && { threw: longThrew }),
    members: node.members.map((member) =>
      member.name === "archiveDialog" ? { ...member, threw: longThrew } : member
    ),
    children: node.children.map(withLongFailure),
  };
}

it("keeps a long error to a few wrapped lines, and its first line in a row's description", async () => {
  renderLens({
    selection: { kind: "object", path: "TodoPage" },
    pageModel: {
      ...pageModel,
      objects: pageModel.objects.map(withLongFailure),
    },
  });
  const dialog = lens.object("TodoPage.archiveDialog");

  await expect
    .poll(() => lens.notOnPageText(dialog))
    .toBe(`Not present. ${longFirstLine}`);
  expect(await detail.memberDescription("archiveDialog")).toBe(
    `ArchiveDialog · Not present. ${longFirstLine}`
  );
  const threw = detail.memberThrew("archiveDialog");
  await expect.poll(() => threw.textContent()).toBe(longThrew);
  // Four lines of 2xs text, not the hundreds of pixels the call log takes.
  expect(
    await threw.evaluate((line) => line.getBoundingClientRect().height)
  ).toBeLessThan(80);
  expect(
    await threw.evaluate((line) => line.scrollWidth > line.clientWidth)
  ).toBe(false);

  await dialog.hover();
  const tip = page
    .locator("[data-ayme-inspector-root]")
    // Its label, the first of what it holds before its hidden copy and arrow.
    .locator('[data-slot="tooltip-content"] > span:first-child');
  await expect.poll(() => tip.count()).toBe(1);
  const box = await tip.evaluate((label) => {
    const content = label.closest('[data-slot="tooltip-content"]')!;
    return {
      overflows: label.scrollWidth > content.clientWidth,
      height: label.getBoundingClientRect().height,
    };
  });
  expect(box).toMatchObject({ overflows: false });
  expect(box.height).toBeLessThan(80);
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
    .toBe("Tools · 2Run snapshotRun page_objects");
  expect(renderRun).toHaveBeenCalledWith({ toolName: "snapshot" });
  expect(renderRun).toHaveBeenCalledWith({ toolName: "page_objects" });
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

it("pins a Page Object's simple child on its page, and unpins it with a second click", async () => {
  const { onSelect } = renderLens({
    selection: { kind: "object", path: "TodoPage" },
  });

  await detail.member("newItemInput").click();

  expect(onSelect).toHaveBeenCalledExactlyOnceWith({
    kind: "member",
    path: "TodoPage.newItemInput",
  });
  await expect.poll(() => detail.memberPinned("newItemInput")).toBe(true);
  expect(await detail.title.textContent()).toBe("TodoPage: TodoPage");
  expect(await lens.object("TodoPage").getAttribute("aria-selected")).toBe(
    "true"
  );
  await detail.member("newItemInput").click();

  expect(onSelect).toHaveBeenLastCalledWith({
    kind: "object",
    path: "TodoPage",
  });
  await expect.poll(() => detail.memberPinned("newItemInput")).toBe(false);
});

it("opens a child Page Object's own page from its parent's children", async () => {
  const { onSelect } = renderLens({
    selection: { kind: "object", path: "TodoPage" },
  });

  await detail.member("archiveDialog").click();

  expect(onSelect).toHaveBeenCalledExactlyOnceWith({
    kind: "object",
    path: "TodoPage.archiveDialog",
  });
  await expect
    .poll(() => detail.title.textContent())
    .toBe("TodoPage.archiveDialog: ArchiveDialog");
  await detail.ownerLink.click();
  await detail.member("items").click();
  expect(onSelect).toHaveBeenLastCalledWith({
    kind: "object",
    path: "TodoPage.items",
  });
});

it("says what a Page Object is part of, and opens its owner", async () => {
  const { onSelect } = renderLens({
    selection: { kind: "object", path: "TodoPage.items[1]" },
  });

  // The owner's path is named in full, however narrow the pane.
  await expect
    .poll(() =>
      detail.ownerLink.getByTitle("TodoPage.items", { exact: true }).count()
    )
    .toBe(1);
  await detail.ownerLink.click();
  expect(onSelect).toHaveBeenLastCalledWith({
    kind: "object",
    path: "TodoPage.items",
  });
  await expect
    .poll(() => detail.ownerLink.getByTitle("TodoPage").count())
    .toBe(1);
  await detail.ownerLink.click();

  await expect
    .poll(() => detail.title.textContent())
    .toBe("TodoPage: TodoPage");
  expect(await detail.ownerLink.count()).toBe(0);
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

it("shows a declared child's description under its name", async () => {
  renderLens({
    selection: { kind: "object", path: "Dashboard.runs" },
    pageModel: runsDashboard(),
  });

  await expect
    .poll(() => detail.memberNote("rows").textContent())
    .toBe("One row per run.");
  expect(await detail.memberDescription("rows")).toBe(
    "locator[] · 3 matches. One row per run."
  );
});

it("shows a model's declared child's description under its name", async () => {
  renderLens({
    selection: { kind: "model", className: "RunsTable" },
    pageModel: runsDashboard(),
  });

  await expect
    .poll(() => detail.memberNote("rows").textContent())
    .toBe("One row per run.");
});

it("pins a model's simple child across its Page Objects on the model's page", async () => {
  const { onSelect } = renderLens({
    selection: { kind: "model", className: "TodoItem" },
  });

  await detail.member("archiveButton").click();

  expect(onSelect).toHaveBeenCalledExactlyOnceWith({
    kind: "member",
    path: "TodoItem.archiveButton",
    model: "TodoItem",
  });
  await expect.poll(() => detail.memberPinned("archiveButton")).toBe(true);
  expect(await detail.title.textContent()).toBe("TodoItem");
  await detail.member("archiveButton").click();
  expect(onSelect).toHaveBeenLastCalledWith({
    kind: "model",
    className: "TodoItem",
  });
});

it("keeps a top-level Page Object's model on its own page when pinning a child of the same path", async () => {
  const { onSelect } = renderLens({
    selection: { kind: "model", className: "TodoPage" },
  });

  await detail.member("newItemInput").click();

  expect(onSelect).toHaveBeenCalledExactlyOnceWith({
    kind: "member",
    path: "TodoPage.newItemInput",
    model: "TodoPage",
  });
  await expect.poll(() => detail.memberPinned("newItemInput")).toBe(true);
  expect(await detail.title.textContent()).toBe("TodoPage");
});

it("goes from a model's child Page Object to its model", async () => {
  const { onSelect } = renderLens({
    selection: { kind: "model", className: "TodoPage" },
  });

  await detail.member("items").click();

  expect(onSelect).toHaveBeenCalledExactlyOnceWith({
    kind: "model",
    className: "TodoItem",
  });
});

it("opens a simple child found by search on its one Page Object, pinned", async () => {
  const { onSelect } = renderLens();

  await navigator.search("newItemInput");
  await navigator.result("TodoPage.newItemInput").click();

  expect(onSelect).toHaveBeenLastCalledWith({
    kind: "member",
    path: "TodoPage.newItemInput",
  });
  await expect.poll(() => detail.memberPinned("newItemInput")).toBe(true);
  expect(await detail.title.textContent()).toBe("TodoPage: TodoPage");
  expect(await lens.object("TodoPage").count()).toBe(1);
});

it("opens a simple child found by search on its model when the page has several or none of its Page Objects", async () => {
  const { onSelect } = renderLens();

  await navigator.search("archiveButton");
  await navigator.result("TodoItem.archiveButton").click();

  expect(onSelect).toHaveBeenLastCalledWith({
    kind: "member",
    path: "TodoItem.archiveButton",
    model: "TodoItem",
  });
  await expect.poll(() => detail.memberPinned("archiveButton")).toBe(true);
  expect(await detail.title.textContent()).toBe("TodoItem");
  expect(await models.model("TodoItem").count()).toBe(1);
  await navigator.search("confirmButton");
  await navigator.result("ArchiveDialog.confirmButton").click();
  expect(onSelect).toHaveBeenLastCalledWith({
    kind: "member",
    path: "ArchiveDialog.confirmButton",
    model: "ArchiveDialog",
  });
  await expect.poll(() => detail.memberPinned("confirmButton")).toBe(true);
});

it("opens a child Page Object found by search on its page, or else its model", async () => {
  const { onSelect } = renderLens();

  await navigator.search("items");
  await navigator.result("ChildTodoPage.items").click();

  expect(onSelect).toHaveBeenLastCalledWith({
    kind: "object",
    path: "TodoPage.items",
  });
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
  await navigator.showLens("Model");
  await expect
    .poll(() =>
      models.model("TodoItem").getByTitle("TodoItem", { exact: true }).count()
    )
    .toBe(1);
});

const sideways = () =>
  page
    .getByRole("region", { name: "Selected" })
    .evaluate((pane) => pane.scrollWidth > pane.clientWidth);

const longClassName =
  "EnterpriseSubscriptionBillingReconciliationDashboardInvoiceLineItemRowWithOutstandingBalanceAndCreditNotes";

it("keeps a child's long class name within the pane, wrapping it in the title", async () => {
  renderLens({
    selection: { kind: "object", path: "BillingPage.lineItem" },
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

it("pins a child of a Page Object that is not on the page, on that Page Object's page", async () => {
  renderLens({
    selection: { kind: "member", path: "TodoPage.archiveDialog.confirmButton" },
  });

  await expect.poll(() => detail.memberPinned("confirmButton")).toBe(true);
  expect(await detail.title.textContent()).toBe(
    "TodoPage.archiveDialog: ArchiveDialog"
  );
  expect(await detail.notPresentMark.count()).toBe(1);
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
        "ChildTodoItem.archiveButton",
        "POMArchiveDialogPage object · not present",
        "ActionArchiveDialog.confirmConfirm the archive. Not present.",
        "ChildArchiveDialog.confirmButton",
      ].sort()
    );
});

it("shows no stale message for a model's child an earlier Inspector stored without its model", async () => {
  renderLens({ selection: { kind: "member", path: "TodoItem.archiveButton" } });

  await expect.poll(() => lens.objectTree.count()).toBe(1);
  expect(
    await page
      .getByText("TodoItem.archiveButton is no longer on the page.")
      .count()
  ).toBe(0);
});
