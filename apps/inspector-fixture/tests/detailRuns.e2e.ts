import { expect } from "e2e";

import { INSPECTOR, testIn, confirmGoalRecordings } from "./e2e/pom/fixtures";

// E2E: the lenses, the run card, Runs and What the model sees working
// together on the fixture page with its runtime. Expected values come from
// the page and its runtime, never from the panel.

const test = testIn();

test("a structure node's Browser tool runs on that node, and Runs shows the run as yours", async ({
  browser,
  inspector,
  listPage,
}) => {
  await inspector.navigator.showLens("Page");
  await inspector.navigator.page.showTree("Page Structure");
  await inspector.structure.nodeOf("ListPage.newItemInput").click();

  await inspector.detail.node.runCard("fill").run({ text: "Bread" });

  await expect(await listPage.newItemInput.front()).toHaveValue("Bread");
  const run = inspector.runs.latest("fill");
  await expect.poll(() => run.status()).toBe("Succeeded");
  expect(await run.caller()).toEqual(INSPECTOR);

  await confirmGoalRecordings(browser);
});

test("a checked checkbox reads as checked in its node's What the model sees, as in the page state snapshot gives", async ({
  browser,
  appView,
  inspector,
  listPage,
}) => {
  await inspector.navigator.showLens("Page");
  await inspector.navigator.page.showTree("Page Structure");
  await inspector.structure.nodeNamed("checkbox", "Urgent").click();
  const { modelSees } = inspector.detail.node;
  await modelSees.open();

  await listPage.urgentCheckbox.check();

  await expect(await modelSees.pageState.front()).toContainText("[checked]");
  const structure = await appView.structure();
  const snapshotLines = structure.split("\n").map((line) => line.trim());
  const [nodeLine] = (await modelSees.pageStateText())!.split("\n");
  expect(snapshotLines).toContain(nodeLine);

  await confirmGoalRecordings(browser);
});
