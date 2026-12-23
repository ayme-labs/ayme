import { selectors, type Locator, type Page } from "@playwright/test";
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

/** What one read of `locators`, in turn, finds: the text of each element. */
async function textsInOneRead(shown: Page, locators: Locator[]) {
  const reading = inPageDriver(() => inPage(shown)).reading();
  const texts: (string | null)[] = [];
  for (const locator of locators)
    for (const ref of await reading.refs(locator))
      texts.push(await shown.locator(`ayme-ref=${ref}`).textContent());
  return texts;
}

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

it("reads the rest of a collection as it stood when the read pinned it, though rows are inserted and moved meanwhile", async () => {
  await registerAymeRef(selectors);
  const shown = await pageShowing(
    "<ul><li>A</li><li>B</li><li>C</li><li>D</li></ul>"
  );
  const reading = inPageDriver(() => inPage(shown)).reading();
  const rows = instrumentedPage(shown, undefined).locator("li");
  const textOf = async (index: number) => {
    const [ref] = await reading.refs(rows.nth(index));
    return shown.locator(`ayme-ref=${ref}`).textContent();
  };
  const before = [await textOf(0), await textOf(1)];

  await shown.locator("ul").evaluate((list) => {
    list.insertAdjacentHTML("afterbegin", "<li>New</li>");
    list.append(list.children[3]!);
  });

  expect(await rows.allTextContents()).toEqual(["New", "A", "B", "D", "C"]);
  // Each row once: by place, the read would find B again.
  expect([...before, await textOf(2), await textOf(3)]).toEqual([
    "A",
    "B",
    "C",
    "D",
  ]);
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
    page.locator("li", undefined).filter({
      hasText: text,
      has: page.locator("b"),
      // Playwright's types take no null, but a Page Object in JavaScript may pass one, and Playwright reads it as left out.
      hasNotText: null as unknown as undefined,
    });

  for (const index of [0, 1, 0, 1])
    expect((await reading.probe(rows(/A|B/).nth(index), "row")).count).toBe(1);
  expect(pins).toBe(1);

  // Another argument makes another collection.
  for (const index of [0, 1])
    await reading.probe(rows(/B|A/).nth(index), "row");
  expect(pins).toBe(2);
});

it("reads an item taken within a container inside each container, not in the whole page", async ({
  skip,
}) => {
  await registerAymeRef(selectors);
  const shown = await pageShowing(
    `<table>${["A", "B", "C"]
      .map((row) => `<tr><td>${row}0</td><td>${row}1</td></tr>`)
      .join("")}</table>`
  );
  const page = instrumentedPage(shown, undefined);
  const rows = page.locator("tr");
  const cells = page.locator("td");
  skip(!("within" in cells), "Playwright before 1.64 has no Locator.within()");
  const presence = inPageDriver(() => inPage(shown)).reading();
  const rowB = rows.nth(1);
  await presence.probe(cells.nth(0).within(rowB), "cell");

  expect({
    inEveryRow: await textsInOneRead(shown, [
      cells.nth(0).within(rows),
      cells.nth(1).within(rows),
    ]),
    rowByRow: await textsInOneRead(
      shown,
      [0, 1, 2].flatMap((row) =>
        [0, 1].map((cell) => cells.nth(cell).within(rows.nth(row)))
      )
    ),
    rootInRowB: (await presence.probe(cells.nth(1).within(rowB), "cell")).count,
  }).toEqual({
    inEveryRow: ["A0", "B0", "C0", "A1", "B1", "C1"],
    rowByRow: ["A0", "A1", "B0", "B1", "C0", "C1"],
    rootInRowB: 1,
  });
  // The row is the collection's item, so a read pins the rows, not the cells.
  const [taken, ...others] = itemsOf(cells.nth(1).within(rowB));
  expect(others).toEqual([]);
  expect(taken?.collection).toBe(rows);
  expect(taken?.index).toBe(1);
});

it("keeps apart two collections whose calls were handed one options object, changed between them", async () => {
  await registerAymeRef(selectors);
  const shown = await pageShowing(
    "<ul><li>A<b>A0</b><b>A1</b></li><li>B<b>B0</b><b>B1</b></li></ul>"
  );
  const page = instrumentedPage(shown, undefined);
  const by = { hasText: "A" };
  const inA = page.locator("li", by).locator("b");
  by.hasText = "B";
  const inB = page.locator("li", by).locator("b");

  expect(
    await textsInOneRead(shown, [
      inA.nth(0),
      inA.nth(1),
      inB.nth(0),
      inB.nth(1),
    ])
  ).toEqual(["A0", "A1", "B0", "B1"]);
});

it("keeps apart two collections that differ only in a Locator no wrapped Page answered", async () => {
  await registerAymeRef(selectors);
  const shown = await pageShowing(
    "<ul><li><b>A</b></li><li><b>B</b></li><li><i>C</i></li><li><i>D</i></li></ul>"
  );
  const page = instrumentedPage(shown, undefined);
  // A Frame's Locators do not come out of the Page's wrapper.
  const holding = (selector: string) =>
    page.locator("li").filter({ has: page.mainFrame().locator(selector) });
  const bold = holding("b");
  const italic = holding("i");

  expect(
    await textsInOneRead(shown, [
      bold.nth(0),
      bold.nth(1),
      italic.nth(0),
      italic.nth(1),
    ])
  ).toEqual(["A", "B", "C", "D"]);
});
