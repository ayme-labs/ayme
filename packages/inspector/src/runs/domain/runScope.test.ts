import { expect, it } from "vitest";
import { rootTargetPath } from "@ayme-dev/ayme/inspector";

import { indexMembers } from "../../page-model/domain";
import { collection, page } from "../../../testing/page-model/pageModel";
import {
  aChildRun,
  anInteraction,
  anItem,
  aRun,
} from "../../../testing/runs/runs";
import { runScope as scopeOf } from "./runScope";

// Unit tests: which runs Runs shows for the selection. The runs are one on
// the page's own action and one on an item of its list.

const addItem = aRun({ id: "1" });
const archiveMilk = aRun({
  id: "2",
  toolName: "ListItem.archive",
  className: "ListItem",
  item: anItem("ListPage.items[1]", { id: "po12", ref: "e12", label: "Milk" }),
  arguments: { id: "po12", args: {} },
});
const runs = [archiveMilk, addItem];
const index = indexMembers(
  {
    objects: [
      page("ListPage", {
        locators: ["addItemButton", "newItemInput"],
        children: [collection("items", "ListItem", [{}, {}])],
      }),
    ],
    models: [],
  },
  rootTargetPath
);
const runScope = (selection: Parameters<typeof scopeOf>[0]) =>
  scopeOf(selection, (path) => index.within(path));

function shown(scope: ReturnType<typeof runScope>) {
  return runs.filter(scope.includes).map((shownRun) => shownRun.id);
}

it("shows every run on the page", () => {
  const scope = runScope({ kind: "page" });

  expect(scope.label).toBe("This page");
  expect(shown(scope)).toEqual(["2", "1"]);
});

it("shows the runs on a Page Object and on the objects inside it", () => {
  const page = runScope({ kind: "object", path: "ListPage" });
  const items = runScope({ kind: "object", path: "ListPage.items" });
  const otherItem = runScope({ kind: "object", path: "ListPage.items[0]" });

  expect(page.label).toBe("This object");
  expect(shown(page)).toEqual(["2", "1"]);
  expect(shown(items)).toEqual(["2"]);
  expect(shown(otherItem)).toEqual([]);
});

it("shows the runs on a member, or whose Interactions acted on it", () => {
  // Fills the new item's text, then presses Add item.
  const fillAndAdd = aRun({
    id: "3",
    interactions: [
      anInteraction({ operation: "fill", member: "ListPage.newItemInput" }),
      anInteraction({ member: "ListPage.addItemButton" }),
    ],
  });
  // On the same Page Object, with an Interaction that names no member and
  // one on another member.
  const unnamedThenAdd = aRun({
    id: "6",
    interactions: [
      anInteraction({ member: undefined }),
      anInteraction({ member: "ListPage.addItemButton" }),
    ],
  });
  // On an object whose path only begins like the list's, with an
  // Interaction that names no member.
  const elsewhere = aRun({
    id: "5",
    toolName: "ListPage.archive",
    item: anItem("ListPage.itemsArchive", {
      id: "po5",
      ref: "e5",
      label: "Archive",
    }),
    interactions: [anInteraction({ member: undefined })],
  });
  const onMember = (path: string) =>
    [archiveMilk, addItem, fillAndAdd, elsewhere, unnamedThenAdd]
      .filter(runScope({ kind: "member", path }).includes)
      .map((shownRun) => shownRun.id);

  expect(onMember("ListPage.addItemButton")).toEqual(["3", "6"]);
  expect(onMember("ListPage.newItemInput")).toEqual(["3"]);
  expect(onMember("ListPage.items")).toEqual(["2"]);
});

it("names a pinned child's scope after it, since its page is its parent's", () => {
  expect(
    runScope({ kind: "member", path: "ListPage.items[1].archiveButton" }).label
  ).toBe("archiveButton");
  expect(runScope({ kind: "member", path: "ListItem.nameButton" }).label).toBe(
    "nameButton"
  );
});

it("shows the runs of a Page Object Model's actions", () => {
  expect(shown(runScope({ kind: "model", className: "ListItem" }))).toEqual([
    "2",
  ]);
});

it("shows a tree of runs when a run nested in it belongs to the selection", () => {
  const parent = aRun({
    id: "4",
    toolName: "save_draft",
    children: [
      aChildRun({
        toolName: "ListPage.fill",
        children: [
          aChildRun({
            interactions: [anInteraction({ member: "ListPage.addItemButton" })],
          }),
        ],
      }),
    ],
  });
  const shownOf = (selection: Parameters<typeof runScope>[0]) =>
    [parent, addItem]
      .filter(runScope(selection).includes)
      .map((shownRun) => shownRun.id);

  expect(shownOf({ kind: "tool", name: "ListPage.fill" })).toEqual(["4"]);
  expect(shownOf({ kind: "tool", name: "save_draft" })).toEqual(["4"]);
  expect(shownOf({ kind: "member", path: "ListPage.addItemButton" })).toEqual([
    "4",
  ]);
  expect(shownOf({ kind: "tool", name: "ListPage.clear" })).toEqual([]);
});

it("shows a tool's runs", () => {
  const scope = runScope({ kind: "tool", name: "ListPage.addItem" });

  expect(scope.label).toBe("This tool");
  expect(shown(scope)).toEqual(["1"]);
});
