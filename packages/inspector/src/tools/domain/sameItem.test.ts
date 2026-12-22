import { expect, it } from "vitest";

import { anItem } from "../../../testing/runs/runs";
import { sameItem } from "./sameItem";

const eggs = anItem("ListPage.items[1]", {
  id: "po6",
  ref: "e6",
  label: "Eggs",
});
const dialog = anItem("ListPage.dialog", { id: "po8", ref: "e8", label: "" });
const inEggs = anItem("ListPage.items[1].menu", {
  id: "po9",
  ref: "e9",
  label: "",
});

it.each([
  ["an item that moved", eggs, { ...eggs, path: "ListPage.items[0]" }, true],
  ["another item in its place", eggs, { ...eggs, id: "po7" }, false],
  ["a Page Object that came back", dialog, { ...dialog, id: "po9" }, true],
  ["another Page Object", dialog, { ...eggs, path: "ListPage.menu" }, false],
  ["a part of another item", inEggs, { ...inEggs, id: "po12" }, false],
  ["no item and an item", undefined, eggs, false],
  ["an item and no item", eggs, undefined, false],
  ["no item twice", undefined, undefined, true],
])("%s: same item is $3", (_, one, other, same) => {
  expect(sameItem(one, other)).toBe(same);
});
