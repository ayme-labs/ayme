import { AppView } from "./appView";
import { expect, test } from "./fixtures";

// E2E: the lenses, the run card, Runs and What the model sees working
// together on the fixture page, with the real runtime. Expected values come
// from the page and its runtime, never from the panel.

test("a tool's page runs it from a card without a head, and What the model sees shows the definition the runtime gives", async ({
  page,
  inspector,
  listPage,
}) => {
  const app = new AppView(page);
  const addItem = (await app.tools()).find(
    ({ name }) => name === "ListPage.addItem"
  )!;
  const definition = await app.pomDefinitions("ListPage");
  const { toolPage } = inspector.detail;

  const card = await inspector.tool("ListPage.addItem");

  await expect
    .poll(() => toolPage.descriptionText())
    .toBe(addItem.agentDescription ?? "");
  await expect(card.argumentsToggle).toHaveCount(0);
  await card.run({ text: "Bread" });
  await expect(listPage.items.filter({ hasText: "Bread" })).toHaveCount(1);
  await toolPage.modelSees.open();
  await expect
    .poll(() => toolPage.modelSees.definitions.textContent())
    .toBe(definition);
});
