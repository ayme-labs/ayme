import { expect } from "e2e";

import {
  outline,
  testIn,
  confirmGoalRecordings,
  movePointerTo,
} from "./e2e/fixtures";

// E2E: the Structure lens and its tool offers on the fixture page.

const test = testIn();

test("selecting a structure node highlights it solid on the page", async ({
  browser,
  inspector,
  listPage,
}) => {
  await inspector.navigator.showLens("Structure");

  await inspector.structure.nodeOf("ListPage.newItemInput").click();
  await movePointerTo(inspector.navigator.searchBox);
  await expect.poll(outline(listPage.newItemInput, browser)).toBe("solid");

  await confirmGoalRecordings(browser);
});

test("a text field's node offers fill, and a button's does not", async ({
  browser,
  inspector,
}) => {
  await inspector.navigator.showLens("Structure");

  await inspector.structure.nodeOf("ListPage.newItemInput").click();
  await expect(await inspector.detail.node.tool("fill").front()).toHaveCount(1);

  await inspector.structure.nodeOf("ListPage.addItemButton").click();
  await expect(await inspector.detail.node.tool("click").front()).toHaveCount(
    1
  );
  await expect(await inspector.detail.node.tool("fill").front()).toHaveCount(0);

  await confirmGoalRecordings(browser);
});

test("hovering a structure node highlights it dashed on the page", async ({
  browser,
  inspector,
  listPage,
}) => {
  await inspector.navigator.showLens("Structure");

  await inspector.structure.nodeOf("ListPage.newItemInput").hover();
  await expect.poll(outline(listPage.newItemInput, browser)).toBe("dashed");

  await confirmGoalRecordings(browser);
});
