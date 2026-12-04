import type { Page } from "@playwright/test";

import { AppView } from "./appView";
import { expect, openFixture, test } from "./fixtures";

// E2E: the Page lens the panel opens on, on the fixture pages with the ayme
// runtime: the Page Objects on the page under the page itself or, while
// WebMCP is on, the page's structure, with the switch beside search between
// the two. The expected values come from the page's runtime, never from the
// panel.

/** The top-level Page Objects `page_objects` lists, by class. */
async function topLevelPageObjects(page: Page) {
  const listed = (await new AppView(page).run("page_objects")) as string;
  return [...listed.matchAll(/^([A-Z]\w*)/gm)].map((match) => match[1]!);
}

test("the panel opens on the Page lens, with the page's Page Objects under the page, and the Model lens lists the models only", async ({
  page,
  inspector,
}) => {
  const { navigator } = inspector;
  const topLevel = await topLevelPageObjects(page);
  expect(topLevel).toEqual(["ListPage"]);

  await expect(navigator.lens("Page")).toHaveAttribute("aria-pressed", "true");
  const [root, ...objects] = await navigator.page.objectPaths();
  expect(root).toBe("Page /");
  expect(objects.filter((path) => topLevel.includes(path))).toEqual(topLevel);
  // Every other row is one of theirs, below it.
  expect(
    objects.filter(
      (path) => !topLevel.some((top) => path.startsWith(`${top}.`))
    )
  ).toEqual(topLevel);
  await expect(navigator.page.object("Page /")).toHaveAttribute(
    "aria-level",
    "1"
  );
  await expect(navigator.page.object("ListPage")).toHaveAttribute(
    "aria-level",
    "2"
  );

  await navigator.showLens("Model");
  // What the list holds is modelLens.spec.ts's to check.
  await expect(navigator.model.modelList).toBeVisible();
  await expect(navigator.page.objectTree).toHaveCount(0);
  await expect(inspector.structure.tree).toHaveCount(0);
});

test("with WebMCP on, the switch beside search flips the Page lens to Page Structure and back, and a reload keeps the choice", async ({
  page,
  inspector,
}) => {
  const { navigator, structure } = inspector;
  await expect(navigator.page.treeSwitch).toHaveAttribute(
    "aria-label",
    "View: Page Objects. Switch to Page Structure."
  );

  await navigator.showStructure();
  await expect(structure.tree).toBeVisible();
  await expect(navigator.page.objectTree).toHaveCount(0);
  await expect(navigator.page.treeSwitch).toHaveAttribute(
    "aria-label",
    "View: Page Structure. Switch to Page Objects."
  );

  await openFixture(page, "/", { reload: true });
  await expect(structure.tree).toBeVisible();
  await expect(navigator.page.objectTree).toHaveCount(0);

  await navigator.showObjects();
  await expect(navigator.page.objectTree).toBeVisible();
  await expect(structure.tree).toHaveCount(0);
  await expect(navigator.page.treeSwitch).toHaveAttribute(
    "aria-label",
    "View: Page Objects. Switch to Page Structure."
  );
});

test("search finds a ref only while the Page lens shows Page Structure", async ({
  page,
  inspector,
}) => {
  const { navigator } = inspector;
  const ref = await new AppView(page).ref('button "Add item"');
  // The row's kind, ref and label are separate elements, read together.
  const refResult = navigator.searchResults.filter({
    hasText: new RegExp(`^Ref\\s*${ref}\\s*button\\s*"Add item"`),
  });

  await navigator.search("Add item");
  await expect(navigator.noResults).toBeVisible();
  await expect(refResult).toHaveCount(0);

  await navigator.showStructure();
  await expect(refResult).toHaveCount(1);

  await navigator.showObjects();
  await expect(navigator.noResults).toBeVisible();
  await expect(refResult).toHaveCount(0);
});

test.describe("on a page whose Page Objects have roots", () => {
  test.use({ fixturePath: "/models.html" });

  test("a Page Object's root element selected in Page Structure shows the Page Object with the ref under its title, and the element folded below it with its tools and What the model sees", async ({
    page,
    inspector,
  }) => {
    const { detail } = inspector;
    // The first row of the list is TodoPage.items[0], a TodoItem, whose root
    // is the row itself.
    const ref = await new AppView(page).ref("TodoItem po1");

    await inspector.navigator.showStructure();
    await inspector.structure.nodeOf("TodoPage.items[0]").click();

    await expect(detail.model.title).toHaveText("TodoPage.items[0]: TodoItem");
    // The line under the title has no role or name.
    await expect(
      detail.model.title.locator("xpath=following-sibling::span[1]")
    ).toHaveText(`ref ${ref}`, { useInnerText: true });
    await expect(detail.model.elementToggle).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    // The fixture's Custom Tool marks any element; the row, a generic, takes
    // no other single-element tool.
    await expect(detail.node.root).toHaveCount(0);
    await expect(detail.node.tool("mark_element")).toHaveCount(0);

    await detail.model.showElement();
    await expect(detail.model.elementToggle).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    // Inside the fold, in the node's own view.
    const node = detail.model.root
      .getByRole("region", { name: "Element", exact: true })
      .getByRole("article", { name: "Structure node" });
    await expect(
      node
        .getByRole("region", { name: "Tools" })
        .getByRole("group", { name: "mark_element", exact: true })
    ).toHaveCount(1);
    await expect(
      node.getByRole("button", { name: /^What the model sees/ })
    ).toBeVisible();
  });
});

test.describe("with WebMCP publication off", () => {
  test.use({ fixturePath: "/unpublished.html" });

  test("the Page lens has no switch, and the Tools lens lists no Custom or Browser Tools", async ({
    page,
    inspector,
  }) => {
    const liveTools = await new AppView(page).tools();
    // Only WebMCP's agents call these: the runtime's Custom and Browser
    // Tools, and its own tools but page_objects, snapshot and goal among
    // them, which the lens lists as Browser Tools.
    const agentsOnly = liveTools
      .filter(
        ({ name, group }) =>
          group === "custom" ||
          group === "browser" ||
          (group === "agent" && name !== "page_objects")
      )
      .map(({ name }) => name);
    expect(agentsOnly).toEqual(
      expect.arrayContaining(["mark_element", "click", "snapshot", "goal"])
    );

    await expect(inspector.navigator.page.treeSwitch).toHaveCount(0);

    await inspector.navigator.showLens("Tools");
    await expect
      .poll(async () =>
        Object.values(await inspector.navigator.tools.listed())
          .flat()
          .sort()
      )
      .toEqual(
        liveTools
          .map(({ name }) => name)
          .filter((name) => !agentsOnly.includes(name))
          .sort()
      );
    expect(Object.keys(await inspector.navigator.tools.listed())).toEqual([
      "Page Object Tools",
    ]);
  });
});
