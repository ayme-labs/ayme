import type { Page } from "@playwright/test";

import { AppView } from "./appView";
import { expect, test } from "./fixtures";

// E2E: on the dogfood page the Inspector's own Page Object is a Page Object
// Model like any other: the page's runtime lists its tools, drives the panel
// through them, and the panel's Page Objects show in the tree.

test.use({ fixturePath: "/dogfood.html" });

/** The names of the tools the page's runtime lists now. */
const toolNames = async (page: Page) =>
  (await new AppView(page).tools()).map(({ name }) => name);
// The first load compiles the Inspector's Page Object from source, one
// TypeScript Program per class, which takes the dev server a while.
test.setTimeout(90_000);

test("the page's runtime drives the panel through the Inspector's Page Object Tools", async ({
  page,
  inspector,
}) => {
  const app = new AppView(page);
  // The Inspector's Page Objects register once the panel has mounted.
  await expect
    .poll(() => toolNames(page))
    .toEqual(
      expect.arrayContaining([
        "ListPage.addItem",
        "Inspector.open",
        "Navigator.showLens",
        "RunsView.clear",
      ])
    );

  await app.run("Navigator.showLens", {
    id: await app.id("Navigator"),
    args: { name: "Tools" },
  });

  await expect(inspector.navigator.lens("Tools")).toHaveAttribute(
    "aria-checked",
    "true"
  );
  await expect
    .poll(async () =>
      Object.values(await inspector.navigator.tools.listed()).flat()
    )
    .toContain("Navigator.showLens");

  // A search in progress does not stop a call from opening a run card, and
  // the card's own actions come alive with it.
  await app.run("Navigator.search", {
    id: await app.id("Navigator"),
    args: { query: "addItem" },
  });
  await app.run("Inspector.tool", { name: "ListPage.addItem" });
  await expect(inspector.detail.toolPage.title).toHaveText("ListPage.addItem");
  await expect.poll(() => toolNames(page)).toContain("RunCard.fillJson");
});

test("a call opens a tool's form, whose actions then list", async ({
  page,
  inspector,
}) => {
  const app = new AppView(page);
  const names = () => toolNames(page);
  const card = "RunCard";
  /** Opens a tool's card and its form, whose tools then list. */
  const openForm = async (tool: string) => {
    await app.run("Inspector.tool", { name: tool });
    await expect.poll(names).toContain(`${card}.openArguments`);
    await app.run(`${card}.openArguments`, { id: await app.id("RunCard") });
    await expect.poll(names).toContain(`${card}.fill`);
  };

  // The panel settles before the page's 1 s action timeout applies.
  await inspector.navigator.showLens("Tools");
  await openForm("ListPage.addItem");
});

test("a rooted single instance is preselected and runs from the panel", async ({
  page,
  inspector,
}) => {
  await new AppView(page).run("Inspector.tool", { name: "Navigator.search" });
  const card = inspector.detail.toolPage.card;
  await card.openArguments();
  await expect(card.items).toHaveCount(1);
  await expect(card.items).toHaveAttribute("aria-checked", "true");
  await card.run({ query: "ListPage.addItem" });
  await expect(inspector.navigator.searchBox).toHaveValue("ListPage.addItem");
});

test("page_objects lists the panel's own Page Objects", async ({
  page,
  inspector,
}) => {
  await expect(inspector.panel).toBeVisible();
  const tree = await new AppView(page).run("page_objects");
  expect(tree).toMatch(/PanelShell po\d+/);
});
