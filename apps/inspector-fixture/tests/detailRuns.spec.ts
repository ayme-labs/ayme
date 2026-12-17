import { LIST_PAGE_DEFINITION } from "./definitions";
import { expect, test } from "./fixtures";

// E2E: the lenses, the run card, Runs and What the model sees working
// together in a Session's Inspector window. Expected values come from the
// Session's Tab and the `ayme` command, never from the panel.

test("a tool's page runs it from a card without a head, and What the model sees shows the model's definition", async ({
  session,
  inspector,
  listPage,
}) => {
  const addItem = (await session.tools()).find(
    ({ name }) => name === "ListPage.addItem"
  )!;
  const { toolPage } = inspector.detail;

  const card = await inspector.tool("ListPage.addItem");

  await expect
    .poll(() => toolPage.descriptionText())
    .toBe(addItem.description ?? "");
  await expect(card.argumentsToggle).toHaveCount(0);
  await card.run({ text: "Bread" });
  await expect(listPage.items.filter({ hasText: "Bread" })).toHaveCount(1);
  await toolPage.modelSees.open();
  await expect
    .poll(() => toolPage.modelSees.definitions.textContent())
    .toBe(LIST_PAGE_DEFINITION);
});
