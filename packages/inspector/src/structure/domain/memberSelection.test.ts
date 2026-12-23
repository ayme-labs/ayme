import { describe, expect, it } from "vitest";
import { rootTargetPath } from "@ayme-dev/ayme/inspector";

import { indexMembers } from "../../page-model/domain";
import { collection, model, page } from "../../../testing/page-model/pageModel";
import { pageElements } from "./pageElements";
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
const elements = pageElements(
  [
    { ref: "e1", label: "New item" },
    { ref: "e3", label: "Milk" },
    { ref: "e4", label: "Eggs" },
  ],
  new Map([
    ["e1", ["ListPage.newItemInput"]],
    ["e3", ["ListPage.items[0].@root"]],
    ["e4", ["ListPage.items[1].@root"]],
  ]),
  index
);
const memberResolves = (path: string) =>
  resolvesIn(elements, index.within(path));

describe("a member selection", () => {
  it("resolves while the member is on the page", () => {
    expect(memberResolves("ListPage.newItemInput")).toBe(true);
    expect(memberResolves("ListPage.items")).toBe(true);
  });

  it("resolves a model's member while it is on one of the instances", () => {
    expect(
      resolvesIn(
        pageElements(
          [{ ref: "e1", label: "Milk" }],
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
