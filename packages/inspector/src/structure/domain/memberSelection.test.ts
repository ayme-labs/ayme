import { describe, expect, it } from "vitest";
import { rootTargetPath } from "@ayme-dev/ayme/inspector";

import { indexMembers } from "../../page-model/domain";
import { collection, model, page } from "../../../testing/page-model/pageModel";
import { forest, node } from "../../../testing/structure/projected";
import { buildStructureTree } from "./structure";
import { memberResolves as resolvesIn } from "./memberSelection";

// Unit tests: when a member selection is stale. Fixtures are hand-written.

const index = indexMembers(
  {
    objects: [
      page("ListPage", {
        locators: ["newItemInput", "addItemButton"],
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
const memberResolves = (path: string) =>
  resolvesIn(structure, index.within(path));

describe("a member selection", () => {
  it("resolves while the member is on the page", () => {
    expect(memberResolves("ListPage.newItemInput")).toBe(true);
    expect(memberResolves("ListPage.items")).toBe(true);
  });

  it("resolves a model's member while it is on one of the instances", () => {
    expect(
      resolvesIn(
        buildStructureTree(
          forest(node({ ref: "e1", role: "button", name: "Milk" })),
          new Map([["e1", ["ListPage.items[1].nameButton"]]]),
          index
        ),
        index.within("ListItem.nameButton")
      )
    ).toBe(true);
    expect(memberResolves("ListItem.nameButton")).toBe(false);
  });

  it("is stale once the member is gone", () => {
    expect(memberResolves("ListPage.archiveDialog")).toBe(false);
    expect(memberResolves("ListPage.item")).toBe(false);
  });
});
