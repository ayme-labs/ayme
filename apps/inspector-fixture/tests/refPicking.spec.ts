import type { RefField } from "@ayme-dev/inspector/testing";

import type { ListPage } from "#pom/ListPage";
import { AppView } from "./appView";
import { expect, INSPECTOR, test } from "./fixtures";

// E2E: picking a ref by pointing at the fixture page, with the real ListPage
// Page Object and the ayme runtime. The run card is the single-element
// Browser Tools' own view.

/**
 * Starts picking with `field` and waits until the page picks too. The panel
 * shows picking at once; the page starts when the request reaches it.
 */
async function pickOnPage(field: RefField, listPage: ListPage) {
  await field.pickOnPage();
  // The page's crosshair cursor.
  await expect(listPage.newItemInput).toHaveCSS("cursor", "crosshair");
}

test("a ref picked by clicking the page is the element the tool acts on", async ({
  page,
  inspector,
  listPage,
}) => {
  const fill = await inspector.tool("fill");

  await pickOnPage(fill.refField("target"), listPage);
  await listPage.newItemInput.click();
  await expect
    .poll(() => fill.refField("target").value())
    .toMatch(/textbox "New item"$/);
  await fill.run({ text: "Milk" });

  await expect(listPage.newItemInput).toHaveValue("Milk");

  // The panel's own run, on the element picked.
  await expect
    .poll(() => inspector.runs.latest("fill").caller())
    .toEqual(INSPECTOR);
  const app = new AppView(page);
  const { tool, input } = (await app.runs()).at(-1)!;
  expect(tool).toBe("fill");
  expect(input).toEqual({
    target: await app.ref('textbox "New item"'),
    text: "Milk",
  });
});
