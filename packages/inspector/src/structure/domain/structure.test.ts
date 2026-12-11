import { describe, expect, it } from "vitest";
import { rootTargetPath } from "@ayme-dev/ayme/inspector";

import { indexMembers } from "../../page-model/domain";
import { forest, node } from "../../../testing/structure/projected";
import {
  collection,
  model,
  page,
  type Contents,
} from "../../../testing/page-model/pageModel";
import { buildStructureTree } from "./structure";

// Unit tests: the structure model built from the projected page state of the
// Inspector's look. The fixture is hand-written.

// As the page state text renders it:
// - e56:
//   - e57 main:
//     - e58 heading "Groceries" [level=1]
//     - e1 ListPage:
//       - text: New item
//       - e2 textbox "New item"
//     - e3 button "Add item" [cursor=pointer]
//     - e59 list "Items":
//       - e74 listitem: Milk
//       - e75 link "Say \"hi\"":
//         - /pom: ["ListItem","Other"]
//         - text: "Note: one"
const pageState = forest(
  node(
    { ref: "e56" },
    node(
      { ref: "e57", role: "main" },
      node({
        ref: "e58",
        role: "heading",
        name: "Groceries",
        state: { level: 1 },
      }),
      node(
        { ref: "e1", mark: "ListPage" },
        "New item",
        node({ ref: "e2", role: "textbox", name: "New item" })
      ),
      node({
        ref: "e3",
        role: "button",
        name: "Add item",
        cursorPointer: true,
      }),
      node(
        { ref: "e59", role: "list", name: "Items" },
        node({ ref: "e74", role: "listitem" }, "Milk"),
        node(
          {
            ref: "e75",
            role: "link",
            name: 'Say "hi"',
            pom: ["ListItem", "Other"],
          },
          "Note: one"
        )
      )
    )
  )
);

it("builds the tree of nodes with their refs, roles and names", () => {
  const { roots } = buildStructureTree(pageState, new Map());

  expect(roots).toEqual([
    {
      ref: "e56",
      role: "generic",
      name: "",
      members: [],
      children: [
        {
          ref: "e57",
          role: "main",
          name: "",
          members: [],
          children: [
            {
              ref: "e58",
              role: "heading",
              name: "Groceries",
              members: [],
              children: [],
            },
            {
              ref: "e1",
              role: "generic",
              name: "",
              members: [],
              children: [
                { role: "text", name: "New item", members: [], children: [] },
                {
                  ref: "e2",
                  role: "textbox",
                  name: "New item",
                  members: [],
                  children: [],
                },
              ],
            },
            {
              ref: "e3",
              role: "button",
              name: "Add item",
              members: [],
              children: [],
            },
            {
              ref: "e59",
              role: "list",
              name: "Items",
              members: [],
              children: [
                {
                  ref: "e74",
                  role: "listitem",
                  name: "",
                  members: [],
                  children: [
                    { role: "text", name: "Milk", members: [], children: [] },
                  ],
                },
                {
                  ref: "e75",
                  role: "link",
                  name: 'Say "hi"',
                  members: [],
                  children: [
                    {
                      role: "text",
                      name: "Note: one",
                      members: [],
                      children: [],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  ]);
});

it("tags each node with the Page Object members it maps to", () => {
  const { roots } = buildStructureTree(
    pageState,
    new Map([
      ["e2", ["ListPage.newItemInput"]],
      ["e74", ["ListPage.items[0].@root"]],
      // A target the page model does not know is no member.
      ["e3", ["ListPage.addItemButton"]],
    ]),
    indexMembers(
      {
        objects: [
          page("ListPage", {
            locators: ["newItemInput"],
            children: [collection("items", "ListItem", [{}])],
          }),
        ],
        models: [],
      },
      rootTargetPath
    )
  );

  const main = roots[0]!.children[0]!;
  expect(main.children[1]!.children[1]).toMatchObject({
    ref: "e2",
    members: ["ListPage.newItemInput"],
  });
  expect(main.children[3]!.children[0]).toMatchObject({
    ref: "e74",
    members: ["ListPage.items[0]"],
  });
  expect(main.children[2]!.members).toEqual([]);
});

describe("when several members locate the same elements", () => {
  // Two collections over the same list items, and a locator over them too,
  // as the registry lists their targets.
  const listState = forest(
    node(
      { ref: "e1", role: "list", name: "Items" },
      node({ ref: "e2", role: "listitem" }, "Milk"),
      node({ ref: "e3", role: "listitem" }, "Eggs")
    )
  );
  // The look maps each ref to every target whose element it is.
  const targetsByRef = new Map([
    [
      "e2",
      ["ListPage.rows", "ListPage.items[0].@root", "ListPage.entries[0].@root"],
    ],
    [
      "e3",
      ["ListPage.rows", "ListPage.items[1].@root", "ListPage.entries[1].@root"],
    ],
  ]);
  const twoItems: Contents[] = [{}, {}];
  const index = indexMembers(
    {
      objects: [
        page("ListPage", {
          locators: ["rows"],
          children: [
            collection("items", "ListItem", twoItems),
            collection("entries", "ListItem", twoItems),
          ],
        }),
      ],
      models: [model("ListPage", ["rows", "items", "entries"])],
    },
    rootTargetPath
  );
  const structure = buildStructureTree(listState, targetsByRef, index);
  const [milkNode, eggsNode] = structure.roots[0]!.children;

  it("maps each element to every member that locates it", () => {
    expect(milkNode!.members).toEqual([
      "ListPage.rows",
      "ListPage.items[0]",
      "ListPage.entries[0]",
    ]);
    expect(eggsNode!.members).toEqual([
      "ListPage.rows",
      "ListPage.items[1]",
      "ListPage.entries[1]",
    ]);
  });
});
