import { AppView } from "./appView";
import { expect, test, type Agent } from "./fixtures";

// E2E: on the dogfood page the Inspector's own Page Object is a Page Object
// Model like any other: an agent lists its tools through WebMCP, drives the
// panel through them, and the panel's Page Objects show in the tree.

test.use({ fixturePath: "/dogfood.html", connected: true });

/** Calls a tool through WebMCP, failing the test when the tool fails. */
async function call(agent: Agent, name: string, input: object) {
  const { text, isError } = await agent.call(name, { ...input });
  expect(isError, text).toBe(false);
}
// The first load compiles the Inspector's Page Object from source, one
// TypeScript Program per class, which takes the dev server a while.
test.setTimeout(90_000);

test("an agent drives the panel through the Inspector's Page Object Tools", async ({
  page,
  agent,
  inspector,
}) => {
  const app = new AppView(page);
  const names = await agent!.toolNames();
  expect(names).toEqual(
    expect.arrayContaining([
      "ListPage.addItem",
      "Inspector.open",
      "Navigator.showLens",
      "RunsView.clear",
    ])
  );

  await call(agent!, "Navigator.showLens", {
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

  // A search in progress does not stop the agent from opening a run card,
  // and the card's own actions come alive with it.
  await call(agent!, "Navigator.search", {
    id: await app.id("Navigator"),
    args: { query: "addItem" },
  });
  await call(agent!, "Inspector.tool", { name: "ListPage.addItem" });
  await expect(inspector.detail.toolPage.title).toHaveText("ListPage.addItem");
  await expect.poll(() => agent!.toolNames()).toContain("RunCard.fillJson");
});

test("an agent opens a tool's form, whose actions then list", async ({
  page,
  agent,
  inspector,
}) => {
  const app = new AppView(page);
  const toolNames = () => agent!.toolNames();
  const card = "RunCard";
  /** Opens a tool's card and its form, whose tools then list. */
  const openForm = async (tool: string, ...actions: string[]) => {
    await call(agent!, "Inspector.tool", { name: tool });
    await expect.poll(toolNames).toContain(`${card}.openArguments`);
    await call(agent!, `${card}.openArguments`, {
      id: await app.id("RunCard"),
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
  agent,
  inspector,
}) => {
  await call(agent!, "Inspector.tool", { name: "Navigator.search" });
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
