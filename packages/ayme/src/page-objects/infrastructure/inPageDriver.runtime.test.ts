import { selectors } from "@playwright/test";
import { expect, it } from "vitest";

import {
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";
import { savePageProbes } from "../../../testing/savePageProbes.testSupport";
import { inPage, registerAymeRef } from "../../in-page";
import { inPageDriver, itemsOf } from "./inPageDriver";

// Playwright's highlight adds an overlay host under <html>. That is no change
// of the page: the registry must not probe again for it.

useChromium();

it("leaves the registry's page driver idle while a highlight's overlay comes and goes", async () => {
  const { page, probesWhenQuiet, highlight } = await savePageProbes();
  const started = await probesWhenQuiet();
  expect(started).toBeGreaterThan(0);

  // The Inspector highlights through Playwright's `locator.highlight`.
  await highlight(true);
  expect(await page.locator("x-pw-glass").count()).toBeGreaterThan(0);
  expect(await probesWhenQuiet()).toBe(started);
  await highlight(false);

  expect(await probesWhenQuiet()).toBe(started);
});

it("finds where a Locator reads an item of a collection, and only outside quotes", async () => {
  const page = await pageShowing("");
  const splitsOf = (locator: Parameters<typeof itemsOf>[0]) =>
    itemsOf(locator)?.splits;
  const rows = page.getByRole("list", { name: "Projects" }).locator("li");

  expect(splitsOf(rows.nth(3).getByRole("button"))).toEqual([
    {
      prefix: 'internal:role=list[name="Projects"i] >> li',
      index: 3,
      rest: " >> internal:role=button",
    },
  ]);
  // The nth inside the quoted `has` is not the collection's.
  expect(
    splitsOf(
      page
        .locator("li")
        .filter({ has: page.locator("b").nth(1) })
        .nth(2)
    )
  ).toEqual([
    { prefix: 'li >> internal:has="b >> nth=1"', index: 2, rest: "" },
  ]);
  // Only a part that is `nth=k` reads an item, not one that ends or starts
  // like it: Playwright finds no element for `nth=1abc`.
  expect(splitsOf(rows.locator("text=nth=2"))).toBeUndefined();
  expect(splitsOf(page.locator("li >> nth=1abc"))).toBeUndefined();
  // A selector that starts with the part names no collection before it.
  expect(splitsOf(page.locator("nth=1"))).toBeUndefined();
  // `last()` counts from the end: no ref list says which element that is.
  expect(splitsOf(rows.last())).toBeUndefined();
  // An `ayme-ref` names only elements of the page's own document.
  expect(
    splitsOf(page.frameLocator("iframe").locator("li").nth(1))
  ).toBeUndefined();
  // An escaped quote does not end the quote, nor does another kind of quote.
  expect(
    splitsOf(page.locator("li").filter({ hasText: 'a" >> nth=1 >> b' }).nth(2))
  ).toEqual([
    {
      prefix: 'li >> internal:has-text="a\\" >> nth=1 >> b"i',
      index: 2,
      rest: "",
    },
  ]);
  expect(splitsOf(page.locator("text=`it's >> nth=1` >> nth=2"))).toEqual([
    { prefix: "text=`it's >> nth=1`", index: 2, rest: "" },
  ]);
  // A quote this cannot place hides the split; the Locator stays as it is.
  expect(
    splitsOf(page.getByRole("listitem", { name: /it's/ }).nth(1))
  ).toBeUndefined();
});

it("reads an item afresh once a re-render replaced the elements its read pinned", async () => {
  await registerAymeRef(selectors);
  const page = await pageShowing("<ul><li>A</li><li>B</li><li>C</li></ul>");
  const reading = inPageDriver(() => inPage(page)).reading();
  const rows = page.locator("li");
  await reading.probe(rows.nth(0), "row");
  await reading.probe(rows.nth(1), "row");

  await page
    .locator("ul")
    .evaluate((list) =>
      list.replaceChildren(
        ...[...list.children].map((row) => row.cloneNode(true))
      )
    );

  expect((await reading.probe(rows.nth(2), "row")).count).toBe(1);
});

it("reads the first item of a nested collection afresh once a re-render replaced both collections", async () => {
  await registerAymeRef(selectors);
  const page = await pageShowing(
    "<main><ul><li>A</li><li>B</li></ul><ul><li>C</li><li>D</li></ul></main>"
  );
  const reading = inPageDriver(() => inPage(page)).reading();
  const lists = page.locator("ul");
  const rows = lists.nth(1).locator("li");
  for (const root of [lists.nth(0), lists.nth(1), rows.nth(0), rows.nth(1)])
    await reading.probe(root, "item");

  await page.locator("main").evaluate((main) => {
    const copy = main.cloneNode(true);
    main.replaceChildren(...copy.childNodes);
  });

  expect((await reading.probe(rows.nth(0), "item")).count).toBe(1);
});
