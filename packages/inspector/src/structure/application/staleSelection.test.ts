import { expect, it } from "vitest";
import { rootTargetPath } from "@ayme-dev/ayme/inspector";

import { indexMembers } from "../../page-model/domain";
import { collection, model, page } from "../../../testing/page-model/pageModel";
import { forest, node } from "../../../testing/structure/projected";
import { buildStructureTree, emptyStructure } from "../domain/structure";
import { isStaleSelection } from "./staleSelection";

// Unit tests: which selections the app sends back to the page. Fixtures
// are hand-written.

const index = indexMembers(
  {
    objects: [
      page("ListPage", {
        locators: ["newItemInput"],
        children: [
          collection("items", "ListItem", [
            { locators: ["nameButton"] },
            { locators: ["nameButton"] },
          ]),
        ],
      }),
    ],
    models: [model("ListItem", ["nameButton"])],
  },
  rootTargetPath
);
// The list's items sit inside the list, below the page's top level.
const structure = buildStructureTree(
  forest(
    node({ ref: "e1", role: "textbox", name: "New item" }),
    node(
      { ref: "e2", role: "list", name: "Items" },
      node({ ref: "e3", role: "listitem" }, "Milk"),
      node({ ref: "e4", role: "listitem" }, "Eggs")
    )
  ),
  new Map([
    ["e1", ["ListPage.newItemInput"]],
    ["e3", ["ListPage.items[0].@root"]],
    ["e4", ["ListPage.items[1].@root"]],
  ]),
  index
);
const within = (path: string) => index.within(path);
const nothingKnown = () => false;
const read = { structure, pageStateRead: true, within, known: nothingKnown };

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

it("keeps a collection member while its items are on the page", () => {
  expect(
    isStaleSelection(
      { kind: "member", path: "ListPage.items" },
      { ...read, hasView: true }
    )
  ).toBe(false);
});

it("drops a member whose path only begins like one on the page", () => {
  expect(
    isStaleSelection(
      { kind: "member", path: "ListPage.item" },
      { ...read, hasView: true }
    )
  ).toBe(true);
});

it("keeps a Page Object Model's member while it is on one of the instances, and drops it once on none", () => {
  const onAnInstance = buildStructureTree(
    forest(node({ ref: "e1", role: "button", name: "Milk" })),
    new Map([["e1", ["ListPage.items[1].nameButton"]]]),
    index
  );
  const nameButton = { kind: "member", path: "ListItem.nameButton" } as const;

  expect(
    isStaleSelection(nameButton, {
      ...read,
      structure: onAnInstance,
      hasView: true,
    })
  ).toBe(false);
  expect(isStaleSelection(nameButton, { ...read, hasView: true })).toBe(true);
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
