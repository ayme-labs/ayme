import { expect } from "e2e";

import { LIST_PAGE_DEFINITION } from "./definitions";
import { testIn } from "./e2e/fixtures";

// E2E: the lenses, the run card, Runs and What the model sees working
// together in a Session's Inspector window. Expected values come from the
// Session's Tab and the `ayme` command, never from the panel.

const test = testIn();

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
    .toBe(LIST_PAGE_DEFINITION);
});
