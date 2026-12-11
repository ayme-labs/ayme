import { describe } from "@e2e-dev/web";
import { expect } from "e2e";

import type { AppView } from "./e2e/appView";
import { testIn } from "./e2e/fixtures";

// E2E: on the dogfood page the Inspector's own Page Object is a Page Object
// Model like any other: the page's runtime lists its tools, drives the panel
// through them, and the panel's Page Objects show in the tree.

const test = testIn("/dogfood.html");

/** The names of the tools the page's runtime lists now. */
const toolNames = async (appView: AppView) =>
  (await appView.tools()).map(({ name }) => name);

// The first load compiles the Inspector's Page Object from source, one
// TypeScript Program per class, which takes the dev server a while.
describe("dogfood", { timeout: 90_000 }, () => {
  test("the page's runtime drives the panel through the Inspector's Page Object Tools", async ({
    appView,
    inspector,
  }) => {
    // The Inspector's Page Objects register once the panel has mounted.
    await expect
      .poll(() => toolNames(appView))
      .toEqual(
        expect.arrayContaining([
          "ListPage.addItem",
          "Inspector.open",
          "Navigator.showLens",
          "RunsView.clear",
        ])
      );

    await appView.run("Navigator.showLens", {
      id: await appView.id("Navigator"),
      args: { name: "Tools" },
    });

    await expect(
      await inspector.navigator.lens("Tools").front()
    ).toHaveAttribute("aria-checked", "true");
    await expect
      .poll(async () =>
        Object.values(await inspector.navigator.tools.listed()).flat()
      )
      .toContain("Navigator.showLens");

    // A search in progress does not stop a call from opening a run card, and
    // the card's own actions come alive with it.
    await appView.run("Navigator.search", {
      id: await appView.id("Navigator"),
      args: { query: "addItem" },
    });
    await appView.run("Inspector.tool", { name: "ListPage.addItem" });
    await expect(await inspector.detail.toolPage.title.front()).toHaveText(
      "ListPage.addItem"
    );
    await expect.poll(() => toolNames(appView)).toContain("RunCard.fillJson");
  });

  test("a call opens a tool's form, whose actions then list", async ({
    appView,
    inspector,
  }) => {
    const names = () => toolNames(appView);
    const card = "RunCard";
    /** Opens a tool's card and its form, whose tools then list. */
    const openForm = async (tool: string) => {
      await appView.run("Inspector.tool", { name: tool });
      await expect.poll(names).toContain(`${card}.openArguments`);
      await appView.run(`${card}.openArguments`, {
        id: await appView.id("RunCard"),
      });
      await expect.poll(names).toContain(`${card}.fill`);
    };

    // The panel settles before the page's 1 s action timeout applies.
    await inspector.navigator.showLens("Tools");
    await openForm("ListPage.addItem");
  });

  test("a rooted single instance is preselected and runs from the panel", async ({
    appView,
    inspector,
  }) => {
    await appView.run("Inspector.tool", { name: "Navigator.search" });
    const card = inspector.detail.toolPage.card;
    await card.openArguments();
    await expect(await card.items.front()).toHaveCount(1);
    await expect(await card.items.front()).toHaveAttribute(
      "aria-checked",
      "true"
    );
    await card.run({ query: "ListPage.addItem" });
    await expect(await inspector.navigator.searchBox.front()).toHaveValue(
      "ListPage.addItem"
    );
  });

  test("page_objects lists the panel's own Page Objects", async ({
    appView,
    inspector,
  }) => {
    await expect(await inspector.panel.front()).toBeVisible();
    const tree = await appView.run("page_objects");
    expect(tree).toMatch(/PanelShell po\d+/);
  });
});
