import { expect, it } from "vitest";

import type { CollectionItem } from "../../runs/domain";
import { filterItems } from "./itemFilter";

const item = (
  index: number,
  given: Partial<CollectionItem> = {}
): CollectionItem => ({
  path: `ListPage.items[${index}]`,
  name: `[${index}]`,
  pathBelowPage: `items[${index}]`,
  id: `po${index}`,
  ref: `e${index}`,
  label: `Item ${index}`,
  ...given,
});
const milk = item(0, {
  label: "Milk",
  available: false,
  reason: "Someone is editing it",
});
const eggs = item(1, { label: "Eggs", available: false });
const jam = item(2, { label: "Jam", available: true, reason: "Stale" });
const nine = [milk, eggs, jam, ...[3, 4, 5, 6, 7, 8].map((i) => item(i))];
const names = (query: string, picked?: CollectionItem, items = nine) => {
  const { shown, found } = filterItems(items, query, picked);
  return [shown.map(({ name }) => name).join(""), found];
};

it.each([
  ["all without a query", "  ", "[0][1][2][3][4][5][6][7][8]", 9],
  ["by its text, whatever the case", " mILk ", "[0]", 1],
  ["by its name", "[4]", "[4]", 1],
  ["by its reason", "EDITING", "[0]", 1],
  ["by the words for no reason", "no reason", "[1]", 1],
  ["none by the reason of one that can run", "stale", "", 0],
])("finds an item: %s", (_, query, shown, found) => {
  expect(names(query)).toEqual([shown, found]);
});

it("lists the picked item in its place too, and does not count it as found", () => {
  expect(names("jam", { ...eggs })).toEqual(["[1][2]", 1]);
  expect(names("nothing like it", eggs)).toEqual(["[1]", 0]);
});

it("filters none of eight items, which show no filter", () => {
  expect(names("milk", undefined, nine.slice(0, 8))).toEqual([
    "[0][1][2][3][4][5][6][7]",
    8,
  ]);
});
