import { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";

import type { StructureTree } from "../domain/structure";
import { DetailPane } from "../../panel/view";
import type { PageTree } from "../../panel/domain";
import type { ObjectTree, PageModel } from "../../page-model/domain";
import {
  type Lens,
  type LensId,
  type OnHover,
  pageSelection,
  type RenderRun,
  type Selection,
} from "../../navigation/domain";
import { Navigator } from "../../navigation/presentation";
import { renderPart } from "../../../testing/renderPart";
import {
  collection,
  page as pageObject,
} from "../../../testing/page-model/pageModel";
import {
  DetailPane as DetailPanePart,
  Navigator as NavigatorPart,
  StructureLens,
} from "../../../testing";
import { pageLens } from "./pageLens";

// Component tests: the Page lens in the navigator and the detail pane, with a
// fixture structure and page model and callbacks, driven through the
// Inspector's page objects on playwright-lite. Most show its Page Structure.
// The SUT is Virtual: the evidence covers what the lens shows and which
// callbacks it calls, not the runtime.

const page = createPage();
const navigator = new NavigatorPart(
  page.getByRole("navigation", { name: "Navigator" })
);
const lens = new StructureLens(navigator.root);
const detailPane = page.getByRole("region", { name: "Selected" });
const { node, model: objectView } = new DetailPanePart(detailPane);
const pageObjects = navigator.page;
const unmounts: (() => void)[] = [];

afterEach(() => {
  for (const unmount of unmounts.splice(0)) unmount();
});

// The fixture list page's structure, as the app hands it over.
const groceries: StructureTree = {
  roots: [
    {
      ref: "e1",
      role: "main",
      name: "",
      members: ["ListPage"],
      member: "ListPage",
      tag: "ListPage",
      memberLinks: [{ member: "ListPage", owner: { object: "ListPage" } }],
      owner: "ListPage",
      root: "ListPage",
      children: [
        {
          ref: "e2",
          role: "heading",
          name: "Groceries",
          state: { level: 1 },
          members: [],
          children: [],
        },
        {
          ref: "e3",
          role: "textbox",
          name: "New item",
          members: ["ListPage.newItemInput"],
          member: "ListPage.newItemInput",
          tag: ".newItemInput",
          memberLinks: [
            { member: "ListPage.newItemInput", owner: { object: "ListPage" } },
          ],
          owner: "ListPage",
          children: [],
        },
        {
          ref: "e4",
          role: "button",
          name: "Add item",
          members: ["ListPage.addItemButton"],
          member: "ListPage.addItemButton",
          tag: ".addItemButton",
          memberLinks: [
            { member: "ListPage.addItemButton", owner: { object: "ListPage" } },
          ],
          owner: "ListPage",
          children: [],
        },
        {
          ref: "e5",
          role: "list",
          name: "Items",
          members: [],
          pageStateLines: ['- e5 list "Items" [cursor=pointer]:'],
          childCount: 1,
          children: [
            {
              ref: "e6",
              role: "listitem",
              name: "",
              members: ["ListPage.items[0]"],
              member: "ListPage.items[0]",
              tag: "items[0] · ListItem",
              memberLinks: [
                {
                  member: "ListPage.items[0]",
                  owner: { object: "ListPage.items[0]" },
                },
                { member: "ListItem", owner: { model: "ListItem" } },
              ],
              owner: "ListPage.items[0]",
              root: "ListPage.items[0]",
              children: [
                { role: "text", name: "Milk", members: [], children: [] },
              ],
            },
          ],
        },
      ],
    },
  ],
};

// The fixture list page's Page Objects: the list page, and one item.
const listPage: PageModel = {
  objects: [
    pageObject("ListPage", {
      locators: ["newItemInput", "addItemButton"],
      children: [collection("items", "ListItem", [{}])],
    }),
  ],
  models: [],
};

// Stands in for the Model lens: it shows the fixture page's models.
const modelsLens: Lens = {
  id: "model",
  label: "Model",
  tree: null,
  searchEntries: [],
  detail: (selection) =>
    selection.kind === "model" &&
    ["ListPage", "ListItem"].includes(selection.className) ? (
      <p>Showing {JSON.stringify(selection)}</p>
    ) : undefined,
};
const nothingToShow = "Nothing to show for this selection.";

// Which refs each single-element tool can take: fill only the text field.
const refSchema = {
  type: "object",
  properties: { ref: { type: "string" } },
  required: ["ref"],
};
const elementTools = [
  {
    name: "click",
    inputSchema: refSchema,
    refs: ["e3", "e4", "e6"],
  },
  { name: "fill", inputSchema: refSchema, refs: ["e3"] },
];

function renderLens({
  structure: shownStructure = groceries,
  onSelect = vi.fn(),
  onHover = vi.fn(),
  renderRun = () => null,
  initialSelection = pageSelection,
  initialTree = "structure",
  withWebMcp = true,
}: {
  structure?: StructureTree;
  onSelect?: (selection: Selection) => void;
  onHover?: OnHover;
  renderRun?: RenderRun;
  initialSelection?: Selection;
  initialTree?: PageTree;
  /** Whether the lens offers the switch between its trees. */
  withWebMcp?: boolean;
} = {}) {
  function Harness() {
    const [selection, setSelection] = useState(initialSelection);
    const [activeLens, setActiveLens] = useState<LensId>("page");
    const [tree, setTree] = useState<PageTree>(initialTree);
    const [objectTree, setObjectTree] = useState<ObjectTree>({ open: {} });
    const [unfoldedChains, setUnfoldedChains] = useState<ReadonlySet<string>>(
      new Set()
    );
    const structure = pageLens({
      tree,
      ...(withWebMcp ? { onTreeChange: setTree } : {}),
      host: "localhost:5173",
      pageModel: listPage,
      objectTree,
      onObjectTreeChange: setObjectTree,
      structure: shownStructure,
      unfoldedChains,
      onUnfoldedChainsChange: setUnfoldedChains,
      capture: { loading: false },
      selection,
      onSelect: (next) => {
        setSelection(next);
        onSelect(next);
      },
      onHover,
      elementTools,
      renderRun,
    });
    return (
      <div className="flex h-[600px]">
        <Navigator
          lenses={[structure]}
          activeLens={activeLens}
          onLensChange={setActiveLens}
          onSelect={setSelection}
          onHover={onHover}
        />
        <DetailPane>
          {[structure, modelsLens]
            .map((lens) => lens.detail(selection))
            .find((view) => view !== undefined) ?? <p>{nothingToShow}</p>}
        </DetailPane>
      </div>
    );
  }
  unmounts.push(renderPart(<Harness />));
}

it("shows the page structure as a tree, each node tagged with its member", async () => {
  renderLens();

  await expect.poll(() => lens.rows.count()).toBe(7);
  expect(await lens.node("e4").getAttribute("aria-level")).toBe("2");
  expect(await lens.memberOf("e4")).toBe("ListPage.addItemButton");
  expect(await lens.memberOf("e6")).toBe("ListPage.items[0]");
  expect(await lens.memberOf("e2")).toBeNull();
  expect(await lens.node("e2").textContent()).toBe('e2heading"Groceries"');
  expect(await lens.rows.last().textContent()).toBe('"Milk"');
});

it("names each node and text in full on hover, read in its own direction", async () => {
  renderLens();

  const heading = lens.node("e2").getByTitle("Groceries", { exact: true });
  await expect.poll(() => heading.getAttribute("dir")).toBe("auto");
  expect(
    await lens.rows
      .last()
      .getByTitle("Milk", { exact: true })
      .getAttribute("dir")
  ).toBe("auto");
});

it("highlights a node on the page while it's hovered", async () => {
  const onHover = vi.fn();
  renderLens({ onHover });

  await lens.node("e4").hover();
  await expect.poll(() => onHover).toHaveBeenLastCalledWith({ ref: "e4" });

  await navigator.searchBox.hover();
  await expect.poll(() => onHover).toHaveBeenLastCalledWith(undefined);
});

it("selects a picked node and shows it", async () => {
  const onSelect = vi.fn();
  renderLens({ onSelect });

  await lens.pick("e4");

  expect(onSelect).toHaveBeenCalledExactlyOnceWith({ kind: "node", ref: "e4" });
  await expect
    .poll(() => lens.node("e4").getAttribute("aria-selected"))
    .toBe("true");
  await expect
    .poll(() => node.title.textContent())
    .toBe('e4 button "Add item"');
});

it("lists every member that locates a node, its tag first", async () => {
  renderLens({ initialSelection: { kind: "node", ref: "e6" } });
  // e6 is a Page Object's root: its element is folded under the Page Object.
  await objectView.showElement();

  await expect
    .poll(() => node.memberLinks.allTextContents())
    .toEqual(["ListPage.items[0]", "ListItem"]);
});

it("links each member to the Page Object that owns it", async () => {
  const onSelect = vi.fn();
  renderLens({ onSelect, initialSelection: { kind: "node", ref: "e3" } });

  await node.openOwnerOf("ListPage.newItemInput");

  expect(onSelect).toHaveBeenCalledExactlyOnceWith({
    kind: "object",
    path: "ListPage",
  });
});

it("names a member in full on its link, which says what it opens", async () => {
  renderLens({ initialSelection: { kind: "node", ref: "e3" } });
  const link = node.memberLinks.filter({ hasText: "ListPage.newItemInput" });

  await expect
    .poll(() => link.getAttribute("title"))
    .toBe("ListPage.newItemInput");
  expect(await link.getAttribute("aria-description")).toBe("Opens ListPage");
});

it("links each member to the Page Object or model that owns it, and shows it", async () => {
  const onSelect = vi.fn();
  renderLens({ onSelect });
  const links: [string, string, Selection, string][] = [
    [
      "e3",
      "ListPage.newItemInput",
      { kind: "object", path: "ListPage" },
      "ListPage: ListPage",
    ],
    [
      "e4",
      "ListPage.addItemButton",
      { kind: "object", path: "ListPage" },
      "ListPage: ListPage",
    ],
    [
      "e6",
      "ListPage.items[0]",
      { kind: "object", path: "ListPage.items[0]" },
      "ListPage.items[0]: ListItem",
    ],
    [
      "e6",
      "ListItem",
      { kind: "model", className: "ListItem" },
      'Showing {"kind":"model","className":"ListItem"}',
    ],
  ];

  for (const [ref, member, selection, shown] of links) {
    await lens.pick(ref);
    // e6 is a Page Object's root: its element is folded under the Page Object.
    if (ref === "e6") await objectView.showElement();
    onSelect.mockClear();

    await node.root.getByTitle(member, { exact: true }).click();

    expect(onSelect).toHaveBeenCalledExactlyOnceWith(selection);
    await expect
      .poll(async () => (await detailPane.textContent())?.startsWith(shown))
      .toBe(true);
  }
});

it("starts another root's element folded", async () => {
  renderLens({ initialSelection: { kind: "node", ref: "e6" } });
  await objectView.showElement();
  await expect
    .poll(() => objectView.elementToggle.getAttribute("aria-expanded"))
    .toBe("true");

  await lens.pick("e1");

  await expect
    .poll(() => objectView.title.textContent())
    .toBe("ListPage: ListPage");
  expect(await objectView.elementToggle.getAttribute("aria-expanded")).toBe(
    "false"
  );
});

it("shows a Page Object's root as the Page Object, though a child of it tags the node", async () => {
  const overlapping: StructureTree = {
    roots: [
      {
        ref: "e9",
        role: "listitem",
        name: "Milk",
        members: ["ListPage.items[0].parts", "ListPage.items[0]"],
        member: "ListPage.items[0].parts",
        tag: ".parts",
        memberLinks: [
          {
            member: "ListPage.items[0].parts",
            owner: { object: "ListPage.items[0]" },
          },
          {
            member: "ListPage.items[0]",
            owner: { object: "ListPage.items[0]" },
          },
        ],
        owner: "ListPage.items[0]",
        root: "ListPage.items[0]",
        children: [],
      },
    ],
  };
  renderLens({
    structure: overlapping,
    initialSelection: { kind: "node", ref: "e9" },
  });

  await expect
    .poll(() => objectView.title.textContent())
    .toBe("ListPage.items[0]: ListItem");
});

it("says a node without a Page Object Child can still be acted on by ref", async () => {
  renderLens({ initialSelection: { kind: "node", ref: "e2" } });

  await expect
    .poll(() => node.root.textContent())
    .toContain("No page object child maps to this node.");
  expect(await node.memberLinks.count()).toBe(0);
});

it("runs the single-element tools that can take a node's ref through the run slot", async () => {
  const renderRun: RenderRun = ({ toolName, ref }) => (
    <button type="button">
      {toolName} on {ref}
    </button>
  );
  renderLens({ renderRun, initialSelection: { kind: "node", ref: "e3" } });

  await expect
    .poll(() => node.tools.getByRole("button").allTextContents())
    .toEqual(["click on e3", "fill on e3"]);
});

it("offers a node only the single-element tools that can take its ref", async () => {
  const renderRun: RenderRun = ({ toolName }) => (
    <button type="button">{toolName}</button>
  );
  renderLens({ renderRun, initialSelection: { kind: "node", ref: "e4" } });

  await expect
    .poll(() => node.tools.getByRole("button").allTextContents())
    .toEqual(["click"]);
  expect(await node.tool("fill").count()).toBe(0);
});

it("offers no tools on a node no single-element tool can take", async () => {
  renderLens({ initialSelection: { kind: "node", ref: "e2" } });

  await expect
    .poll(() => node.title.textContent())
    .toBe('e2 heading "Groceries"');
  expect(await node.tools.count()).toBe(0);
});

it("shows what the model sees of a node: its line with its states, its children only as a count", async () => {
  renderLens({ initialSelection: { kind: "node", ref: "e5" } });

  await node.modelSees.open();

  expect(await node.modelSees.pageState.textContent()).toBe(
    '- e5 list "Items" [cursor=pointer]:'
  );
  expect(await node.modelSees.childCount.textContent()).toBe("1 child");
});

it("shows the schemas of the single-element tools a node offers in what the model sees", async () => {
  renderLens({ initialSelection: { kind: "node", ref: "e4" } });

  await node.modelSees.open();

  expect(await node.modelSees.schemaValue("click")).toEqual(refSchema);
  expect(await node.modelSees.schema("fill").count()).toBe(0);
});

it("finds refs in search and shows the one picked", async () => {
  const onHover = vi.fn();
  renderLens({ onHover });

  await navigator.search("add item");
  const result = navigator.result('e4 button "Add item"');
  await expect
    .poll(() => result.textContent())
    .toContain("ListPage.addItemButton");
  await result.hover();
  await expect.poll(() => onHover).toHaveBeenLastCalledWith({ ref: "e4" });
  await result.click();

  await expect
    .poll(() => node.title.textContent())
    .toBe('e4 button "Add item"');
});

it("shows a Page Object's root element as the Page Object, with its ref under the title and the element folded below", async () => {
  renderLens({ initialSelection: { kind: "node", ref: "e6" } });

  await expect
    .poll(() => objectView.title.textContent())
    .toBe("ListPage.items[0]: ListItem");
  expect(await detailPane.textContent()).toContain("ref e6");
  expect(await objectView.elementToggle.getAttribute("aria-expanded")).toBe(
    "false"
  );
  expect(await node.root.count()).toBe(0);

  await objectView.showElement();

  await expect.poll(() => node.title.textContent()).toBe("e6 listitem");
});

it("switches between Page Objects and Page Structure, and search finds what the tree shows", async () => {
  renderLens({ initialTree: "objects" });
  await expect.poll(() => pageObjects.shownTree()).toBe("Page Objects");
  expect(await lens.tree.count()).toBe(0);
  await navigator.search("add item");
  await expect.poll(() => navigator.noResults.isVisible()).toBe(true);
  await navigator.search("");

  await pageObjects.showTree("Page Structure");

  await expect.poll(() => lens.tree.count()).toBe(1);
  expect(await pageObjects.objectTree.count()).toBe(0);
  await navigator.search("add item");
  await expect
    .poll(() => navigator.result('e4 button "Add item"').count())
    .toBe(1);
});

it("has no switch while WebMCP is off, and shows the Page Objects", async () => {
  renderLens({ initialTree: "objects", withWebMcp: false });

  await expect.poll(() => pageObjects.objectTree.count()).toBe(1);
  expect(await pageObjects.treeSwitch.count()).toBe(0);
});

// A toolbar nested in wrappers, as component libraries render it:
// e10 › e11 › e12 › e13 hold e14 and e15.
const wrapped: StructureTree = {
  roots: [
    {
      ref: "e10",
      role: "generic",
      name: "",
      members: [],
      children: [
        {
          ref: "e11",
          role: "generic",
          name: "",
          members: [],
          children: [
            {
              ref: "e12",
              role: "generic",
              name: "",
              members: [],
              children: [
                {
                  ref: "e13",
                  role: "generic",
                  name: "",
                  members: [],
                  children: [
                    {
                      ref: "e14",
                      role: "button",
                      name: "Save",
                      members: [],
                      children: [],
                    },
                    {
                      ref: "e15",
                      role: "button",
                      name: "Cancel",
                      members: [],
                      children: [],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

it("folds a chain of wrappers into one row, led by its outermost wrapper", async () => {
  renderLens({ structure: wrapped });

  await expect.poll(() => lens.rows.count()).toBe(3);
  expect(await lens.node("e13").textContent()).toBe("e102 more›e13generic");
  expect(await lens.node("e13").getAttribute("aria-expanded")).toBeNull();
  expect(
    await lens
      .node("e13")
      .getByRole("button", { name: "Unfold wrappers" })
      .getAttribute("aria-expanded")
  ).toBe("false");
  expect(await lens.node("e14").getAttribute("aria-level")).toBe("2");
  expect(await lens.node("e11").count()).toBe(0);
});

it("picks the outermost wrapper by its ref, and the row's node by the rest of the row", async () => {
  const onSelect = vi.fn();
  renderLens({ structure: wrapped, onSelect });

  await lens.pickWrapper("e10");
  expect(onSelect).toHaveBeenLastCalledWith({ kind: "node", ref: "e10" });
  await expect.poll(() => node.title.textContent()).toBe("e10 generic");

  await lens.pick("e13");
  expect(onSelect).toHaveBeenLastCalledWith({ kind: "node", ref: "e13" });
});

it("unfolds a chain into a row for each wrapper, and folds it back", async () => {
  renderLens({ structure: wrapped });

  await lens.toggleWrappers("e13");

  await expect.poll(() => lens.rows.count()).toBe(6);
  expect(await lens.node("e12").getAttribute("aria-level")).toBe("3");
  expect(await lens.node("e14").getAttribute("aria-level")).toBe("5");

  await lens.toggleWrappers("e10");

  await expect.poll(() => lens.rows.count()).toBe(3);
});

it("keeps focus on the toggle as it moves between a chain's rows", async () => {
  renderLens({ structure: wrapped });
  // The panel renders in a shadow root, which holds its focused element.
  const active = () =>
    document.activeElement?.shadowRoot?.activeElement ?? null;
  const focused = () => active()?.getAttribute("aria-label");

  await lens
    .node("e13")
    .getByRole("button", { name: "Unfold wrappers" })
    .press("Enter");

  await expect.poll(focused).toBe("Fold wrappers");
  expect(
    active()?.closest('[role="treeitem"]')?.getAttribute("aria-label")
  ).toBe("e10 generic");

  await lens
    .node("e10")
    .getByRole("button", { name: "Fold wrappers" })
    .press("Enter");

  await expect.poll(focused).toBe("Unfold wrappers");
});

it("unfolds the chain of a hidden wrapper picked in search, and keeps it unfolded", async () => {
  renderLens({ structure: wrapped });

  await navigator.search("e12");
  await navigator.result("e12 generic").click();

  await expect
    .poll(() => lens.node("e12").getAttribute("aria-selected"))
    .toBe("true");
  expect(await lens.rows.count()).toBe(6);

  await lens.pick("e14");

  await expect
    .poll(() => lens.node("e14").getAttribute("aria-selected"))
    .toBe("true");
  expect(await lens.rows.count()).toBe(6);
});

it("keeps the outermost wrapper selected when folding hides the selected one", async () => {
  const onSelect = vi.fn();
  renderLens({
    structure: wrapped,
    onSelect,
    initialSelection: { kind: "node", ref: "e12" },
  });

  await lens.toggleWrappers("e10");

  expect(onSelect).toHaveBeenLastCalledWith({ kind: "node", ref: "e10" });
  await expect.poll(() => lens.rows.count()).toBe(3);
});

it("scrolls sideways only when the deepest row has no room for its ref and role", async () => {
  // e20 › e21 › … › e59, unfolded: 40 levels, deeper than the panel is wide.
  let deep: StructureTree["roots"][number] = {
    ref: "e60",
    role: "button",
    name: "Save",
    members: [],
    children: [],
  };
  for (let index = 59; index >= 20; index -= 1)
    deep = {
      ref: `e${index}`,
      role: "generic",
      name: "",
      members: [],
      children: [deep, ...(index === 59 ? [{ ...deep, ref: "e61" }] : [])],
    };
  const sideways = async () =>
    (await lens.tree.elementHandle())!.evaluate((tree) => {
      const scroller = tree.closest(".overflow-auto")!;
      return scroller.scrollWidth > scroller.clientWidth;
    });
  renderLens({ structure: wrapped });
  await expect.poll(() => lens.rows.count()).toBe(3);
  expect(await sideways()).toBe(false);
  unmounts.pop()?.();

  renderLens({ structure: { roots: [deep] } });
  await lens.toggleWrappers("e59");

  await expect.poll(sideways).toBe(true);
});
