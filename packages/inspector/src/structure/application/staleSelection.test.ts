import { expect, it } from "vitest";
import { rootTargetPath } from "@ayme-dev/ayme/inspector";

import { indexMembers } from "../../page-model/domain";
import { page } from "../../../testing/page-model/pageModel";
import { forest, node } from "../../../testing/structure/projected";
import { buildStructureTree, emptyStructure } from "../domain/structure";
import { isStaleSelection } from "./staleSelection";

// Unit tests: which selections the app sends back to the page. Fixtures
// are hand-written.

const index = indexMembers(
  {
    objects: [page("ListPage", { locators: ["newItemInput"] })],
    models: [],
  },
  rootTargetPath
);
const structure = buildStructureTree(
  forest(node({ ref: "e1", role: "textbox", name: "New item" })),
  new Map([["e1", ["ListPage.newItemInput"]]]),
  index
);
const within = (path: string) => index.within(path);
const nothingKnown = () => false;
const read = {
  structure,
  pageStateRead: true,
  within,
  known: nothingKnown,
  ofPage: () => false,
};

it("keeps a member that is on the page, even when no lens shows it", () => {
  expect(
    isStaleSelection(
      { kind: "member", path: "ListPage.newItemInput" },
      { ...read, hasView: false }
    )
  ).toBe(false);
});

it("drops a member once it is gone from the page", () => {
  expect(
    isStaleSelection(
      { kind: "member", path: "ListPage.archiveDialog" },
      { ...read, hasView: true }
    )
  ).toBe(true);
});

it("keeps a member the page model knows, though it is not on the page", () => {
  expect(
    isStaleSelection(
      { kind: "member", path: "ListPage.archiveDialog" },
      {
        ...read,
        hasView: true,
        known: (path) => path === "ListPage.archiveDialog",
      }
    )
  ).toBe(false);
});

it.each([
  ["keeps a page's child", true],
  ["drops a model's child", false],
])("%s the page model knows while no lens shows it", (_, ofPage) => {
  expect(
    isStaleSelection(
      { kind: "member", path: "ListPage.newItemInput" },
      {
        ...read,
        hasView: false,
        known: (path) => path === "ListPage.newItemInput",
        ofPage: (path) => ofPage && path === "ListPage.newItemInput",
      }
    )
  ).toBe(!ofPage);
});

it("keeps a member until the page state has been read", () => {
  expect(
    isStaleSelection(
      { kind: "member", path: "ListPage.newItemInput" },
      {
        structure: emptyStructure,
        pageStateRead: false,
        hasView: false,
        within,
        known: nothingKnown,
        ofPage: () => false,
      }
    )
  ).toBe(false);
});

it("drops any other selection that no lens can show", () => {
  const tool = { kind: "tool", name: "ListPage.addItem" } as const;

  expect(isStaleSelection(tool, { ...read, hasView: false })).toBe(true);
  expect(isStaleSelection(tool, { ...read, hasView: true })).toBe(false);
});

it("never drops the page", () => {
  expect(isStaleSelection({ kind: "page" }, { ...read, hasView: false })).toBe(
    false
  );
});
