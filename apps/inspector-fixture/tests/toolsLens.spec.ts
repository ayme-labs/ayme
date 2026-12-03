import { AppView } from "./appView";
import { callAsAgent, expect, INSPECTOR, test } from "./fixtures";

// E2E: the panel shows the page's live tools as the runtime lists them, and a
// Page Object Tool as an agent gets it through WebMCP. The expected values
// come from the page's runtime and the agent, never from the panel.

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

test.describe("connected to an agent", () => {
  test.use({ connected: true });

  test("each tool's page shows the description, schema and destructive mark an agent gets", async ({
    page,
    inspector,
    agent,
  }) => {
    const liveTools = await new AppView(page).tools();
    // The Page Object Tools reach the agent as the runtime lists them; WebMCP
    // needs a description, so a tool without one is named by its action.
    const pageObjectTools = liveTools.filter(({ name }) =>
      name.startsWith("ListPage.")
    );
    expect(
      (await agent!.toolNames()).filter((name) => name.startsWith("ListPage."))
    ).toEqual(pageObjectTools.map(({ name }) => name));
    // WebMCP publishes every tool the runtime lists; this page has no Peek.
    await expect
      .poll(async () => (await agent!.toolNames()).sort())
      .toEqual(
        liveTools
          .filter(({ group }) => group !== "peek")
          .map(({ name }) => name)
          .sort()
      );
    for (const {
      name,
      agentDescription,
      inputSchema,
      destructive,
    } of pageObjectTools)
      expect(await agent!.tool(name)).toEqual({
        name,
        description: agentDescription ?? `Run ${name.split(".").at(-1)}.`,
        inputSchema,
        ...(destructive && { annotations: { consequentialHint: true } }),
      });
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
      expect(await inspector.navigator.tools.markedDestructive(tool.name)).toBe(
        destructive
      );
    }
    // The fixture's ListPage.clear is the one marked.
    expect(
      liveTools.filter(({ destructive }) => destructive).map(({ name }) => name)
    ).toEqual(["ListPage.clear"]);
  });

  test("reading What the model sees leaves the agent's view of the page alone", async ({
    page,
    inspector,
    agent,
  }) => {
    const { modelSees } = inspector.detail.toolPage;
    // The agent receives the page.
    expect(await callAsAgent(agent!, "snapshot")).not.toHaveProperty("isError");

    // A toast appears, and then the panel reads What the model sees.
    await page.evaluate(() => {
      const toast = document.createElement("p");
      toast.setAttribute("role", "status");
      toast.textContent = "Saved";
      document.body.append(toast);
    });
    await inspector.tool("ListPage.addItem");
    await modelSees.open();
    await expect(modelSees.definitions).toHaveText(/^ListPage\b/);

    // The agent's next action changes nothing, and reports the toast as what
    // changed since it last received the page. Had the panel's read become
    // the agent's view, the toast would be missing from it.
    const result = await callAsAgent(agent!, "press_key", { key: "Shift" });
    expect(result).not.toHaveProperty("isError");
    expect(result).toHaveProperty(
      "changes_before",
      expect.stringContaining("Saved")
    );
    expect(result).not.toHaveProperty("changes");
  });
});

test("a Page Object tool's page shows its model's definition as snapshot returns it", async ({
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

test.describe("with WebMCP publication off", () => {
  test.use({ fixturePath: "/unpublished.html" });

  test("the Tools lens still lists the live tools", async ({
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

test.describe("with the inspector option on", () => {
  // The session's inspector option turns the page's Peeks on; the other
  // fixture pages mount the panel themselves.
  test.use({ fixturePath: "/session.html" });

  test("the page's own Peek lists under Peek tools, and its tool page reads it", async ({
    page,
    inspector,
    listPage,
  }) => {
    const app = new AppView(page);
    const peeks = (await app.tools())
      .filter(({ group }) => group === "peek")
      .map(({ name }) => name);
    // Only /session.html's runtime registers a Peek: its list's.
    expect(peeks).toEqual(["peek.list"]);
    await listPage.addItem("Milk");

    await inspector.navigator.showLens("Tools");
    await expect
      .poll(
        async () => (await inspector.navigator.tools.listed())["Peek tools"]
      )
      .toEqual(peeks);
    await (await inspector.tool("peek.list")).runButton.click();

    const run = inspector.runs.latest("peek.list");
    await expect.poll(() => run.status()).toBe("Succeeded");
    await run.resultToggle.click();
    expect(JSON.parse((await run.result.textContent()) ?? "")).toEqual(
      await app.run("peek.list")
    );
  });
});
