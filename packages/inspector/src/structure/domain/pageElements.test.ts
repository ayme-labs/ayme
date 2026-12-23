import { expect, it } from "vitest";
import { rootTargetPath } from "@ayme-dev/ayme/inspector";

import { indexMembers } from "../../page-model/domain";
import { collection, page } from "../../../testing/page-model/pageModel";
import { pageElements } from "./pageElements";

// Unit tests: which members each element of a look is. Fixtures are
// hand-written: two collections over the same items, and a locator over them.
const index = indexMembers(
  {
    objects: [
      page("ListPage", {
        locators: ["rows"],
        children: [
          collection("items", "ListItem", [{}, {}]),
          collection("entries", "ListItem", [{}, {}]),
        ],
      }),
    ],
    models: [],
  },
  rootTargetPath
);

it("gives each element every member that locates it, a root as its Page Object", () => {
  const milk = { ref: "e2", label: "Milk" };
  const eggs = { ref: "e3", label: "Eggs" };

  expect(
    pageElements(
      [milk, eggs],
      new Map([
        ["e2", ["ListPage.rows", "ListPage.items[0].@root"]],
        ["e3", ["ListPage.items[1].@root", "ListPage.entries[1].@root"]],
      ]),
      index
    )
  ).toEqual([
    { ...milk, members: ["ListPage.rows", "ListPage.items[0]"] },
    { ...eggs, members: ["ListPage.items[1]", "ListPage.entries[1]"] },
  ]);
});

it("gives none to an element whose target the page model does not know", () => {
  const add = { ref: "e3", label: "Add item" };

  expect(
    pageElements([add], new Map([["e3", ["ListPage.addItemButton"]]]), index)
  ).toEqual([{ ...add, members: [] }]);
});
