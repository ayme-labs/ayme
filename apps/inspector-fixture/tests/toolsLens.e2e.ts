import { expect } from "e2e";

import { LIST_PAGE_DEFINITION } from "./definitions";
import { INSPECTOR, testIn } from "./e2e/fixtures";
import { RUN_LIMIT } from "./session";

// E2E: the window shows the live tools of the Session's Tab as `ayme tools`
// lists them. The expected values come from the command, never from the
// panel.

const test = testIn();

test("the Tools lens lists every live tool of the Tab", async ({
  session,
  inspector,
}) => {
  const liveTools = await session.tools();

  await inspector.navigator.showLens("Tools");

  await expect
    .poll(async () =>
      Object.values(await inspector.navigator.tools.listed())
        .flat()
        .sort()
    )
    .toEqual(liveTools.map(({ name }) => name).sort());
});

test("each tool's page shows the description, schema and destructive mark ayme tools lists", async ({
  session,
  inspector,
}) => {
  const liveTools = await session.tools();
  const { toolPage } = inspector.detail;
  await inspector.navigator.showLens("Tools");

  for (const tool of liveTools) {
    await inspector.navigator.tools.tool(tool.name).click();
    await expect(await toolPage.title.front()).toHaveText(tool.name);
    await toolPage.modelSees.open();

    await expect
      .poll(() => toolPage.descriptionText())
      .toBe(tool.description ?? "");
    expect(await toolPage.modelSees.schemaValue(tool.name)).toEqual(
      tool.parameters
    );
    const destructive = tool.destructive === true;
    expect(await toolPage.destructiveMark.count()).toBe(destructive ? 1 : 0);
  }
  // The fixture's ListPage.clear is the one marked.
  expect(
    liveTools.filter(({ destructive }) => destructive).map(({ name }) => name)
  ).toEqual(["ListPage.clear"]);
});

test("a Page Object tool's page shows its model's definition", async ({
  inspector,
}) => {
  const { toolPage } = inspector.detail;

  await inspector.tool("ListPage.addItem");
  await toolPage.modelSees.open();

  await expect
    .poll(() => toolPage.modelSees.definitionsText())
    .toBe(LIST_PAGE_DEFINITION);
});

test("a tool that can't run now says why on its run card, and Run gives the refusal", async ({
  session,
  inspector,
}) => {
  const clear = (await session.tools()).find(
    ({ name }) => name === "ListPage.clear"
  )!;
  // The fixture's list starts empty, so its ListPage.clear has nothing to
  // clear.
  expect(clear.available).toBe(false);
  // Asked before the panel runs it: the command's own call is a Run too.
  const refusal = await session.failure("ListPage.clear");

  const card = await inspector.tool("ListPage.clear");

  await expect(
    await inspector.navigator.tools.tool("ListPage.clear").front()
  ).toHaveAttribute(
    "aria-description",
    `Destructive. Can't run: ${clear.reason}`
  );
  // The tool's run card gives the reason, at full contrast.
  await expect.poll(() => inspector.detail.cardOpacity()).toBe("1");
  await expect(await card.reason.front()).toHaveText(clear.reason!);
  await expect(await card.runButton.front()).toBeEnabled();
  await card.runButton.click();
  // The newest run of the tool is the command's until the panel's arrives.
  const run = inspector.runs.latest("ListPage.clear");
  await expect.poll(() => run.caller()).toEqual(INSPECTOR);
  await expect.poll(() => run.status(), { timeout: RUN_LIMIT }).toBe("Failed");
  await expect.poll(async () => (await run.read())?.error).toBe(refusal);
});
