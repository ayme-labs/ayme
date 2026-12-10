import { expect } from "e2e";

import {
  outline,
  testIn,
  confirmGoalRecordings,
  movePointerTo,
} from "../e2e/fixtures";
import type { Tab } from "../e2e/tab";

// The goal suite's tests of the Model lens: each action on the panel is an
// agent goal, and each check reads the panel with locators.
//
// E2E: the Model lens, and the Page lens's Page Objects tree, on a fixture
// page whose Page Object has child Page Objects, a collection, and a child
// that is not on the page, with the ayme runtime.

const test = testIn("/models.html");

/** The panel's header title, where the pointer rests off what it hovered. */
const headerTitle = (page: Tab) =>
  page.on((screen) =>
    screen.getByRole("complementary", "ayme").getByRole("heading", "ayme")
  );

test("the model list shows every Page Object Model snapshot describes, including those not on the page", async ({
  agent,
  appView,
  browser,
  page,
}) => {
  // The Page Object Models snapshot describes, run by the page's runtime.
  const { pomDefinitions } = (await appView.run("snapshot")) as {
    pomDefinitions: string;
  };
  const described = [...pomDefinitions.matchAll(/^(\S+)/gm)].map(
    (match) => match[1]!
  );
  // The fixture's point: one model is described but not on the page.
  if (
    !described.includes("ArchiveDialog") ||
    (await page.locator("#todo-archive").count()) !== 0
  )
    throw new Error(
      "The model fixture needs an ArchiveDialog that is described but not on the page."
    );

  // The panel opens on the Page lens.
  await agent.act("show the {lens} lens", { params: { lens: "Model" } });
  // The class names in the Model lens's model list, in order.
  const models = page.on((screen) =>
    screen
      .getByRole("complementary", "ayme")
      .getByRole("navigation", "Navigator")
      .getByRole("list", "Page object models")
      .getByRole("button")
  );
  await expect
    .poll(async () => {
      const names = [];
      for (const model of await (await models.front()).all())
        names.push((await model.getAttribute("aria-label")) ?? "");
      return names;
    })
    .toEqual(described);

  await confirmGoalRecordings(browser);
});

test("hovering a Page Object highlights it dashed on the page, and selecting it highlights it solid", async ({
  agent,
  browser,
  page,
}) => {
  const secondItem = outline(
    page.locator("#todo-items > li").within((rows) => rows.nth(1)),
    browser
  );

  await agent.act(
    'hover the row labelled "{item}", the {ordinal} row of the {collection} collection, in the Page Objects tree of the Page lens',
    {
      params: { item: "[1]", ordinal: "second", collection: "items" },
    }
  );
  await expect.poll(secondItem).toBe("dashed");
  await movePointerTo(headerTitle(page));
  await expect.poll(secondItem).toBe("none");

  await agent.act(
    'select the row labelled "{item}", the {ordinal} row of the {collection} collection, in the Page Objects tree of the Page lens',
    {
      params: { item: "[1]", ordinal: "second", collection: "items" },
    }
  );
  await movePointerTo(headerTitle(page));

  await expect.poll(secondItem).toBe("solid");

  await confirmGoalRecordings(browser);
});

test("clicking a member selects it: the page highlights it solid and the panel shows it", async ({
  agent,
  browser,
  page,
}) => {
  const input = outline(page.locator("#todo-new"), browser);
  const detail = page.on((screen) =>
    screen.getByRole("complementary", "ayme").getByRole("region", "Selected")
  );
  await agent.act("select {object} in the Page Objects tree of the Page lens", {
    params: { object: "TodoPage" },
  });

  await agent.act("select its {member} member", {
    params: { member: "newItemInput" },
  });
  await movePointerTo(headerTitle(page));

  await expect.poll(input).toBe("solid");
  await expect(
    await detail
      .within((view) => view.getByRole("heading", { level: 3 }))
      .front()
  ).toHaveText("TodoPage.newItemInput");
  // The fact's value, the `<dd>`: e2e's role type leaves out `definition`,
  // which its engine matches as Playwright does.
  await expect(
    await detail
      .within((view) =>
        view.getByRole("group", "On the page").getByRole("definition" as never)
      )
      .front()
  ).toHaveText("1 match");

  await confirmGoalRecordings(browser);
});
