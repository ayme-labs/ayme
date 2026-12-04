import { expect, outline, test } from "./fixtures";

// E2E: the Page lens's Page Structure tree on the fixture page, with the real
// runtime.

test("hovering a structure node highlights it on the page, and selecting it keeps it highlighted", async ({
  inspector,
  listPage,
}) => {
  await inspector.navigator.showStructure();

  await inspector.structure.nodeOf("ListPage.newItemInput").hover();
  await expect.poll(outline(listPage.newItemInput)).toBe("dashed");

  await inspector.structure.nodeOf("ListPage.newItemInput").click();
  await inspector.navigator.searchBox.hover();
  await expect.poll(outline(listPage.newItemInput)).toBe("solid");
});

test("a text field's node offers fill, and a button's does not", async ({
  inspector,
}) => {
  await inspector.navigator.showStructure();

  await inspector.structure.nodeOf("ListPage.newItemInput").click();
  await expect(inspector.detail.node.tool("fill")).toHaveCount(1);

  await inspector.structure.nodeOf("ListPage.addItemButton").click();
  await expect(inspector.detail.node.tool("click")).toHaveCount(1);
  await expect(inspector.detail.node.tool("fill")).toHaveCount(0);
});
