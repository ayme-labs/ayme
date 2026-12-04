import { expect } from "e2e";

import {
  outline,
  testIn,
  confirmGoalRecordings,
  movePointerTo,
} from "../e2e/fixtures";

// The goal-driven twin of ../modelLens.e2e.ts: the same tests, with each
// action on the panel an agent goal.
//
// E2E: the Model lens and the Page lens's Page Objects tree on a fixture
// page whose Page Object has child Page Objects, a collection, and a child
// that is not on the page, with the ayme runtime.

const test = testIn("/models.html");

test("hovering a Page Object highlights it dashed on the page, and selecting it highlights it solid", async ({
  agent,
  browser,
  page,
  inspector,
}) => {
  const secondItem = outline(
    page.locator("#todo-items > li").within((rows) => rows.nth(1)),
    browser
  );

  await agent.act(
    'hover the row labelled "{item}", the {ordinal} row of the {collection} collection, in the Page lens\'s Page Objects tree',
    {
      params: { item: "[1]", ordinal: "second", collection: "items" },
    }
  );
  await expect.poll(secondItem).toBe("dashed");
  await movePointerTo(inspector.header.title);
  await expect.poll(secondItem).toBe("none");

  await agent.act(
    'select the row labelled "{item}", the {ordinal} row of the {collection} collection, in the Page lens\'s Page Objects tree',
    {
      params: { item: "[1]", ordinal: "second", collection: "items" },
    }
  );
  await movePointerTo(inspector.header.title);

  await expect.poll(secondItem).toBe("solid");

  await confirmGoalRecordings(browser);
});

test("clicking a member selects it: the page highlights it solid and the panel shows it", async ({
  agent,
  browser,
  page,
  inspector,
}) => {
  const input = outline(page.locator("#todo-new"), browser);
  const { model: detail } = inspector.detail;
  await agent.act("select {object} in the Page lens's Page Objects tree", {
    params: { object: "TodoPage" },
  });

  await agent.act("select its {member} member", {
    params: { member: "newItemInput" },
  });
  await movePointerTo(inspector.header.title);

  await expect.poll(input).toBe("solid");
  await expect(await detail.title.front()).toHaveText("TodoPage.newItemInput");
  await expect(await detail.fact("On the page").front()).toHaveText("1 match");

  await confirmGoalRecordings(browser);
});
