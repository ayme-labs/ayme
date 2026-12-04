import { describe } from "@e2e-dev/web";
import { expect } from "e2e";

import type { AppView } from "../e2e/appView";
import { testIn, confirmGoalRecordings, reloadFixture } from "../e2e/fixtures";

// The goal-driven twin of ../pageLens.e2e.ts: the same tests, with each
// action on the panel an agent goal.
//
// E2E: the Page lens the panel opens on, on the fixture pages with the ayme
// runtime: the Page Objects on the page under the page itself or, while
// WebMCP is on, the page's structure, with the switch beside search between
// the two. The expected values come from the page's runtime, never from the
// panel.

/** The top-level Page Objects `page_objects` lists, by class. */
async function topLevelPageObjects(appView: AppView) {
  const listed = (await appView.run("page_objects")) as string;
  return [...listed.matchAll(/^([A-Z]\w*)/gm)].map((match) => match[1]!);
}

const test = testIn();

test("the panel opens on the Page lens, with the page's Page Objects under the page, and the Model lens lists the models only", async ({
  agent,
  browser,
  appView,
  inspector,
}) => {
  const { navigator } = inspector;
  const topLevel = await topLevelPageObjects(appView);
  expect(topLevel).toEqual(["ListPage"]);

  await expect(await navigator.lens("Page").front()).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  const [page, ...objects] = await navigator.objects.paths();
  expect(page).toBe("Page /");
  expect(objects.filter((path) => topLevel.includes(path))).toEqual(topLevel);
  // Every other row is one of theirs, below it.
  expect(
    objects.filter(
      (path) => !topLevel.some((top) => path.startsWith(`${top}.`))
    )
  ).toEqual(topLevel);
  expect(await navigator.objects.level("Page /")).toBe(1);
  expect(await navigator.objects.level("ListPage")).toBe(2);

  await agent.act("show the {lens} lens", { params: { lens: "Model" } });
  // What the list holds is modelLens.e2e.ts's to check.
  await expect(await navigator.model.modelList.front()).toBeVisible();
  await expect(await navigator.objects.tree.front()).toHaveCount(0);
  await expect(await navigator.structure.tree.front()).toHaveCount(0);

  await confirmGoalRecordings(browser);
});

test("with WebMCP on, the switch beside search flips the Page lens to Page Structure and back, and a reload keeps the choice", async ({
  agent,
  browser,
  page,
  inspector,
}) => {
  const { navigator } = inspector;
  await expect(await navigator.pageTreeSwitch.front()).toHaveAttribute(
    "aria-label",
    "View: Page Objects. Switch to Page Structure."
  );

  await agent.act("show the {tree} tree in the Page lens", {
    params: { tree: "Page Structure" },
  });
  await expect(await navigator.structure.tree.front()).toBeVisible();
  await expect(await navigator.objects.tree.front()).toHaveCount(0);
  await expect(await navigator.pageTreeSwitch.front()).toHaveAttribute(
    "aria-label",
    "View: Page Structure. Switch to Page Objects."
  );

  await reloadFixture(page, "/", inspector);
  await expect(await navigator.structure.tree.front()).toBeVisible();
  await expect(await navigator.objects.tree.front()).toHaveCount(0);

  await agent.act("show the {tree} tree in the Page lens", {
    params: { tree: "Page Objects" },
  });
  await expect(await navigator.objects.tree.front()).toBeVisible();
  await expect(await navigator.structure.tree.front()).toHaveCount(0);
  await expect(await navigator.pageTreeSwitch.front()).toHaveAttribute(
    "aria-label",
    "View: Page Objects. Switch to Page Structure."
  );

  await confirmGoalRecordings(browser);
});

test("search finds a ref only while the Page lens shows Page Structure", async ({
  agent,
  browser,
  appView,
  inspector,
}) => {
  const { navigator } = inspector;
  const ref = await appView.ref('button "Add item"');
  const refResult = navigator.result(`Ref ${ref} button "Add item"`);

  await agent.act("search the navigator for {query}", {
    params: { query: "Add item" },
  });
  await expect(await navigator.nothingMatches.front()).toBeVisible();
  await expect(await refResult.front()).toHaveCount(0);

  await agent.act("show the {tree} tree in the Page lens", {
    params: { tree: "Page Structure" },
  });
  await expect(await refResult.front()).toHaveCount(1);

  await agent.act("show the {tree} tree in the Page lens", {
    params: { tree: "Page Objects" },
  });
  await expect(await navigator.nothingMatches.front()).toBeVisible();
  await expect(await refResult.front()).toHaveCount(0);

  await confirmGoalRecordings(browser);
});

describe("on a page whose Page Objects have roots", () => {
  const withModels = testIn("/models.html");

  withModels(
    "a Page Object's root element selected in Page Structure shows the Page Object with the ref under its title, and the element folded below it with its tools and What the model sees",
    async ({ agent, browser, appView, inspector }) => {
      const { detail } = inspector;
      // The first row of the list is TodoPage.items[0], a TodoItem, whose root
      // is the row itself.
      const ref = await appView.ref("TodoItem po1");

      await agent.act("show the {tree} tree in the Page lens", {
        params: { tree: "Page Structure" },
      });
      await agent.act(
        "select the root element of {object} in the Page Structure tree",
        { params: { object: "TodoPage.items[0]" } }
      );

      await expect(await detail.model.title.front()).toHaveText(
        "TodoPage.items[0]: TodoItem"
      );
      await expect.poll(() => detail.model.subtitle()).toBe(`ref ${ref}`);
      await expect(await detail.model.elementToggle.front()).toHaveAttribute(
        "aria-expanded",
        "false"
      );
      // The fixture's Custom Tool marks any element; the row, a generic, takes
      // no other single-element tool.
      await expect(await detail.node.article.front()).toHaveCount(0);
      await expect(await detail.node.tool("mark_element").front()).toHaveCount(
        0
      );

      await agent.act("open the element folded under it");
      await expect(await detail.model.elementToggle.front()).toHaveAttribute(
        "aria-expanded",
        "true"
      );
      // Inside the fold, in the node's own view.
      const node = detail.model.element.within((fold) =>
        fold.getByRole("article", "Structure node")
      );
      await expect(
        await node
          .within((article) =>
            article
              .getByRole("region", "Tools")
              .getByRole("group", "mark_element")
          )
          .front()
      ).toHaveCount(1);
      await expect(
        await node
          .within((article) =>
            article.getByRole("button", { name: /^What the model sees/ })
          )
          .front()
      ).toBeVisible();

      await confirmGoalRecordings(browser);
    }
  );
});

describe("with WebMCP publication off", () => {
  const unpublished = testIn("/unpublished.html");

  unpublished(
    "the Page lens has no switch, and the Tools lens lists no Custom or Browser Tools",
    async ({ agent, browser, appView, inspector }) => {
      const liveTools = await appView.tools();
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

      await expect(
        await inspector.navigator.pageTreeSwitch.front()
      ).toHaveCount(0);

      await agent.act("show the {lens} lens", { params: { lens: "Tools" } });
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

      await confirmGoalRecordings(browser);
    }
  );
});
