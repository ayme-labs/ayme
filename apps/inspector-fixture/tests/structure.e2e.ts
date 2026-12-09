import { expect } from "e2e";

import {
  outline,
  testIn,
  confirmGoalRecordings,
  movePointerTo,
} from "./e2e/pom/fixtures";

// E2E: the Page lens's Page Structure tree and its tool offers on the fixture page.

const test = testIn();

test("hovering a structure node highlights it on the page, and selecting it keeps it highlighted", async ({
  browser,
  inspector,
  listPage,
}) => {
  await inspector.navigator.showLens("Page");
  await inspector.navigator.page.showTree("Page Structure");

  await inspector.structure.nodeOf("ListPage.newItemInput").hover();
  await expect.poll(outline(listPage.newItemInput, browser)).toBe("dashed");

  await inspector.structure.nodeOf("ListPage.newItemInput").click();
  await movePointerTo(inspector.navigator.searchBox);
  await expect.poll(outline(listPage.newItemInput, browser)).toBe("solid");

  await confirmGoalRecordings(browser);
});

test("a text field's node offers fill, and a button's does not", async ({
  browser,
  inspector,
}) => {
  await inspector.navigator.showLens("Page");
  await inspector.navigator.page.showTree("Page Structure");

  await inspector.structure.nodeOf("ListPage.newItemInput").click();
  await expect(await inspector.detail.node.tool("fill").front()).toHaveCount(1);

  await inspector.structure.nodeOf("ListPage.addItemButton").click();
  await expect(await inspector.detail.node.tool("click").front()).toHaveCount(
    1
  );
  await expect(await inspector.detail.node.tool("fill").front()).toHaveCount(0);

  await confirmGoalRecordings(browser);
});
