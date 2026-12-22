import { selectors } from "@playwright/test";
import { expect, it } from "vitest";

import {
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";
import { savePageProbes } from "../../../testing/savePageProbes.testSupport";
import { inPage, registerAymeRef } from "../../in-page";
import { instrumentedPage } from "../../runs/infrastructure";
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

it("finds where the calls that made a Locator take an item of a collection", async () => {
  const page = instrumentedPage(await pageShowing(""), undefined);
  const rows = page.getByRole("list", { name: "Projects" }).locator("li");
  /** Each item with the calls made on it since, as `[method, ...args]`. */
  const items = (locator: Parameters<typeof itemsOf>[0]) =>
    itemsOf(locator).map(({ collection, index, rest }) => ({
      collection,
      index,
      rest: rest.map(({ method, args }) => [method, ...args]),
    }));

  expect(items(rows.nth(3).getByRole("button"))).toEqual([
    { collection: rows, index: 3, rest: [["getByRole", "button"]] },
  ]);
  expect(items(rows.first())).toEqual([
    { collection: rows, index: 0, rest: [] },
  ]);
  // Each item of `all()` is the collection's item at its place.
  await page.setContent("<ul aria-label='Projects'><li>A</li><li>B</li></ul>");
  expect((await rows.all()).map(items)).toEqual([
    [{ collection: rows, index: 0, rest: [] }],
    [{ collection: rows, index: 1, rest: [] }],
  ]);
  // The nth inside the `has` is not the collection's.
  const withSecond = page
    .locator("li")
    .filter({ has: page.locator("b").nth(1) });
  expect(items(withSecond.nth(2))).toEqual([
    { collection: withSecond, index: 2, rest: [] },
  ]);
  // A cell of a row: the outer collection first.
  const cells = rows.nth(1).locator("td");
  expect(items(cells.nth(2))).toEqual([
    {
      collection: rows,
      index: 1,
      rest: [
        ["locator", "td"],
        ["nth", 2],
      ],
    },
    { collection: cells, index: 2, rest: [] },
  ]);
  // A selector's own `nth=` part is no call: the Locator stays as it is.
  expect(items(page.locator("li >> nth=1"))).toEqual([]);
  // `last()` counts from the end: no ref list says which element that is.
  expect(items(rows.last())).toEqual([]);
  expect(items(rows.nth(-1))).toEqual([]);
  // An `ayme-ref` names only elements of the page's own document.
  expect(items(page.frameLocator("iframe").locator("li").nth(1))).toEqual([]);
  expect(
    items(page.locator("iframe").contentFrame().locator("li").nth(1))
  ).toEqual([]);
});

it("reads an item afresh once a re-render replaced the elements its read pinned", async () => {
  await registerAymeRef(selectors);
  const shown = await pageShowing("<ul><li>A</li><li>B</li><li>C</li></ul>");
  const page = instrumentedPage(shown, undefined);
  const reading = inPageDriver(() => inPage(shown)).reading();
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
  const shown = await pageShowing(
    "<main><ul><li>A</li><li>B</li></ul><ul><li>C</li><li>D</li></ul></main>"
  );
  const page = instrumentedPage(shown, undefined);
  const reading = inPageDriver(() => inPage(shown)).reading();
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

it("pins one collection for the Locators equal calls made, whatever their arguments are", async () => {
  await registerAymeRef(selectors);
  const shown = await pageShowing(
    "<ul><li><b>A</b></li><li><b>B</b></li><li>C</li></ul>"
  );
  const page = instrumentedPage(shown, undefined);
  const module = inPage(shown);
  let pins = 0;
  const reading = inPageDriver(() => ({
    ...module,
    pin: (target) => {
      pins += 1;
      return module.pin(target);
    },
  })).reading();
  // Made afresh on every read, as a getter makes its Locator.
  const rows = (text: RegExp) =>
    page.locator("li").filter({ hasText: text, has: page.locator("b") });

  for (const index of [0, 1, 0, 1])
    expect((await reading.probe(rows(/A|B/).nth(index), "row")).count).toBe(1);
  expect(pins).toBe(1);

  // Another argument makes another collection.
  for (const index of [0, 1])
    await reading.probe(rows(/B|A/).nth(index), "row");
  expect(pins).toBe(2);
});
