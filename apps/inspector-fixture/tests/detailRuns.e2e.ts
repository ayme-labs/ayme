import { expect } from "e2e";

import { testIn } from "./e2e/fixtures";

// E2E: the lenses, the run card, Runs and What the model sees working
// together on the fixture page with its runtime. Expected values come from
// the page and its runtime, never from the panel.

const test = testIn();

test("a tool's page runs it from a card without a head, and What the model sees shows the definition the runtime gives", async ({
  appView,
  inspector,
  listPage,
}) => {
  const addItem = (await appView.tools()).find(
    ({ name }) => name === "ListPage.addItem"
  )!;
  const definition = await appView.pomDefinitions("ListPage");
  const { toolPage } = inspector.detail;

  const card = await inspector.tool("ListPage.addItem");

  await expect
    .poll(() => toolPage.descriptionText())
    .toBe(addItem.agentDescription ?? "");
  await expect(await card.argumentsToggle.front()).toHaveCount(0);
  await card.run({ text: "Bread" });
  await expect(
    await listPage.items
      .within((items) => items.filter({ hasText: "Bread" }))
      .front()
  ).toHaveCount(1);
  await toolPage.modelSees.open();
  await expect
    .poll(() => toolPage.modelSees.definitionsText())
    .toBe(definition);
});
