import { describe } from "@e2e-dev/web";
import { expect } from "e2e";

import { testIn, type Agent } from "./e2e/fixtures";

// E2E: on the dogfood page the Inspector's own Page Object is a Page Object
// Model like any other: an agent lists its tools through WebMCP, drives the
// panel through them, and the panel's Page Objects show in the tree.

const test = testIn("/dogfood.html", { connected: true });

/** Fails on a rejected WebMCP call so later reads can't hide it. */
async function call(
  agent: Agent,
  name: string,
  input: Parameters<Agent["call"]>[1]
) {
  const { text, isError } = await agent.call(name, input);
  if (isError) throw new Error(`${name} failed through WebMCP: ${text}`);
}

// The first load compiles the Inspector's Page Object from source, one
// TypeScript Program per class, which takes the dev server a while.
describe("dogfood", { timeout: 90_000 }, () => {
  test("an agent drives the panel through the Inspector's Page Object Tools", async ({
    appView,
    webMcp,
    inspector,
  }) => {
    const agent = webMcp!;
    const names = await agent.toolNames();
    expect(names).toEqual(
      expect.arrayContaining([
        "ListPage.addItem",
        "Inspector.open",
        "Navigator.showLens",
        "RunsView.clear",
      ])
    );

    await call(agent, "Navigator.showLens", {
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

    // A search in progress does not stop the agent from opening a run card,
    // and the card's own actions come alive with it.
    await call(agent, "Navigator.search", {
      id: await appView.id("Navigator"),
      args: { query: "addItem" },
    });
    await call(agent, "Inspector.tool", { name: "ListPage.addItem" });
    await expect(await inspector.detail.toolPage.title.front()).toHaveText(
      "ListPage.addItem"
    );
    await expect.poll(() => agent.toolNames()).toContain("RunCard.fillJson");
  });

  test("an agent opens a tool's form, whose actions then list", async ({
    appView,
    webMcp,
    inspector,
  }) => {
    const agent = webMcp!;
    const toolNames = () => agent.toolNames();
    const card = "RunCard";
    /** Opens a tool's card and its form, whose tools then list. */
    const openForm = async (tool: string, ...actions: string[]) => {
      await call(agent, "Inspector.tool", { name: tool });
      await expect.poll(toolNames).toContain(`${card}.openArguments`);
      await call(agent, `${card}.openArguments`, {
        id: await appView.id("RunCard"),
      });
      await expect
        .poll(toolNames)
        .toEqual(expect.arrayContaining([`${card}.fill`, ...actions]));
    };

    // The panel settles before the agent's 1 s action timeout applies.
    await inspector.navigator.showLens("Tools");
    await openForm("goal", `ValueRows.fill`);
  });

  test("a rooted single instance is preselected and runs from the panel", async ({
    webMcp,
    inspector,
  }) => {
    await call(webMcp!, "Inspector.tool", { name: "Navigator.search" });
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
