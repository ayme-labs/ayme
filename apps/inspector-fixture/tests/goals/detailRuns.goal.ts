import { expect } from "e2e";

import { INSPECTOR, testIn, confirmGoalRecordings } from "../e2e/fixtures";
import { panelAttributes, panelTexts } from "../e2e/panel";

// The goal suite's tests of a detail view's runs: each action on the panel
// is an agent goal, and each check reads the panel with locators.
//
// E2E: the lenses, the run card, Runs and What the model sees working
// together on the fixture page with its runtime. Expected values come from
// the page and its runtime, never from the panel.

const test = testIn();

test("a structure node's Browser tool runs on that node, and Runs shows the run as yours", async ({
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

  await agent.act(
    "run {tool} from the selected Page Structure node's card with the text {text}",
    {
      params: { tool: "fill", text: "Bread" },
    }
  );

  await expect(
    await page
      .on((screen) => screen.getByRole("main").getByRole("textbox", "New item"))
      .front()
  ).toHaveValue("Bread");
  // The newest fill run in Runs, and its own card.
  const run =
    '[aria-label="Runs timeline"] > li:nth-child(1 of [aria-label="fill"])';
  await expect
    .poll(
      async () =>
        (
          await panelAttributes(
            page,
            `${run}:has(> * > [data-run-card]) [role="img"]:is([aria-label="Running"], [aria-label="Succeeded"], [aria-label="Failed"])`,
            ["aria-label"]
          )
        )[0]?.["aria-label"]
    )
    .toBe("Succeeded");
  expect(
    (
      await panelAttributes(
        page,
        `${run} > * > [data-run-card] [title^="Run by "]`,
        ["role", "aria-label"]
      )
    )[0]
  ).toEqual({ role: "img", "aria-label": INSPECTOR.icon });

  await confirmGoalRecordings(browser);
});

test("a checked checkbox reads as checked in its node's What the model sees, as in the page state snapshot gives", async ({
  browser,
  agent,
  appView,
  page,
}) => {
  await agent.act("show the {view} view of the {lens} lens", {
    params: { view: "Page Structure", lens: "Page" },
  });
  await agent.act(
    "select the {role} {name} node in the Page Structure view of the Page lens",
    {
      params: { role: "checkbox", name: "Urgent" },
    }
  );
  await agent.act("open What the model sees");

  await page
    .on((screen) => screen.getByRole("main").getByRole("checkbox", "Urgent"))
    .check();

  // The node's own lines of the page state, in What the model sees.
  await expect(
    await page
      .on((screen) =>
        screen
          .getByRole("complementary", "ayme")
          .getByRole("region", "Selected")
          .getByRole("region", "What the model sees")
          .getByLabel("Page state")
      )
      .front()
  ).toContainText("[checked]");
  const structure = await appView.structure();
  const snapshotLines = structure.split("\n").map((line) => line.trim());
  const [pageState] = await panelTexts(
    page,
    'section[aria-label="Selected"] section[aria-label="What the model sees"] [aria-label="Page state"]'
  );
  const [nodeLine] = pageState!.split("\n");
  expect(snapshotLines).toContain(nodeLine);

  await confirmGoalRecordings(browser);
});
