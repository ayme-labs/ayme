import { expect } from "e2e";

import {
  outline,
  testIn,
  confirmGoalRecordings,
  movePointerTo,
} from "../e2e/fixtures";
import type { Tab } from "../e2e/tab";

// The goal suite's tests of the Page lens's Page Structure view: each action on the panel is
// an agent goal, and each check reads the panel with locators.
//
// E2E: the Page lens's Page Structure view and its tool offers on the fixture page.

const test = testIn();

/** The fixture page's New item field: the one in main, not fill_form's. */
const newItemInput = (page: Tab) =>
  page.on((screen) =>
    screen.getByRole("main").getByRole("textbox", "New item")
  );
/** The run slot of one tool the selected node offers, by the tool's name. */
const nodeTool = (page: Tab, name: string) =>
  page.on((screen) =>
    screen
      .getByRole("complementary", "ayme")
      .getByRole("region", "Selected")
      .getByRole("region", "Tools")
      .getByRole("group", name)
  );

test("hovering a structure node highlights it on the page, and selecting it keeps it highlighted", async ({
  agent,
  browser,
  page,
}) => {
  await agent.act("show the {view} view of the {lens} lens", {
    params: { view: "Page Structure", lens: "Page" },
  });

  await agent.act(
    "hover the node tagged {tag} in the Page Structure view of the Page lens",
    {
      params: { tag: ".newItemInput" },
    }
  );
  await expect.poll(outline(newItemInput(page), browser)).toBe("dashed");

  await agent.act(
    "select the node tagged {tag} in the Page Structure view of the Page lens",
    {
      params: { tag: ".newItemInput" },
    }
  );
  await movePointerTo(
    page.on((screen) =>
      screen
        .getByRole("complementary", "ayme")
        .getByRole("navigation", "Navigator")
        .getByRole("searchbox")
    )
  );
  await expect.poll(outline(newItemInput(page), browser)).toBe("solid");

  await confirmGoalRecordings(browser);
});

test("a text field's node offers fill, and a button's does not", async ({
  browser,
  agent,
  page,
}) => {
  await agent.act("show the {view} view of the {lens} lens", {
    params: { view: "Page Structure", lens: "Page" },
  });

  await agent.act(
    "select the node tagged {tag} in the Page Structure view of the Page lens",
    {
      params: { tag: ".newItemInput" },
    }
  );
  await expect(await nodeTool(page, "fill").front()).toHaveCount(1);

  await agent.act(
    "select the node tagged {tag} in the Page Structure view of the Page lens",
    {
      params: { tag: ".addItemButton" },
    }
  );
  await expect(await nodeTool(page, "click").front()).toHaveCount(1);
  await expect(await nodeTool(page, "fill").front()).toHaveCount(0);

  await confirmGoalRecordings(browser);
});
