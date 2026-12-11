import { AppView } from "./appView";
import { expect, INSPECTOR, test } from "./fixtures";

// E2E: the panel shows the page's live tools as the runtime lists them. The
// expected values come from the page's runtime, never from the panel.

test("the Tools lens lists every live tool of the page", async ({
  page,
  inspector,
}) => {
  const liveTools = await new AppView(page).tools();

  await inspector.navigator.showLens("Tools");

  await expect
    .poll(async () =>
      Object.values(await inspector.navigator.tools.listed())
        .flat()
        .sort()
    )
    .toEqual(liveTools.map(({ name }) => name).sort());
});

test("each tool's page shows the description, schema and destructive mark the runtime lists", async ({
  page,
  inspector,
}) => {
  const liveTools = await new AppView(page).tools();
  const { toolPage } = inspector.detail;
  await inspector.navigator.showLens("Tools");

  for (const tool of liveTools) {
    await inspector.navigator.tools.tool(tool.name).click();
    await expect(toolPage.title).toHaveText(tool.name);
    await toolPage.modelSees.open();

    await expect
      .poll(() => toolPage.descriptionText())
      .toBe(tool.agentDescription ?? "");
    expect(await toolPage.modelSees.schemaValue(tool.name)).toEqual(
      tool.inputSchema
    );
    const destructive = tool.destructive === true;
    expect(await toolPage.destructiveMark.count()).toBe(destructive ? 1 : 0);
  }
  // The fixture's ListPage.clear is the one marked.
  expect(
    liveTools.filter(({ destructive }) => destructive).map(({ name }) => name)
  ).toEqual(["ListPage.clear"]);
});

test("a Page Object tool's page shows its model's definition as the runtime gives it", async ({
  page,
  inspector,
}) => {
  const definition = await new AppView(page).pomDefinitions("ListPage");
  const { toolPage } = inspector.detail;

  await inspector.tool("ListPage.addItem");
  await toolPage.modelSees.open();

  await expect
    .poll(() => toolPage.modelSees.definitions.textContent())
    .toBe(definition);
});

test("a tool that can't run now shows dimmed with its reason, and Run gives the refusal", async ({
  page,
  inspector,
}) => {
  const app = new AppView(page);
  const clear = (await app.tools()).find(
    ({ name }) => name === "ListPage.clear"
  )!;
  // The fixture's list starts empty, so its ListPage.clear has nothing to clear.
  expect(clear.available).toBe(false);
  // Asked before the panel runs it: the app's own run is a Run too.
  const refusal = await app.refusal("ListPage.clear");

  const card = await inspector.tool("ListPage.clear");

  // The tool's run card is dimmed and gives the reason; its row in the
  // Tools lens's list shows neither.
  await expect(card.root).toHaveCSS("opacity", "0.6");
  await expect(card.reason).toHaveText(clear.reason!);
  await expect(card.runButton).toBeEnabled();
  await card.runButton.click();
  // The newest run of the tool is the app's until the panel's arrives.
  const run = inspector.runs.latest("ListPage.clear");
  await expect.poll(() => run.caller()).toEqual(INSPECTOR);
  await expect.poll(() => run.status()).toBe("Failed");
  await expect(run.error).toHaveText(refusal);
});
