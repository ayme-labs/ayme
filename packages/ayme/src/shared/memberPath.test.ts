import { describe, expect, it } from "vitest";

import {
  isCollectionElement,
  itemPath,
  joinPath,
  parentPaths,
  pathBelow,
  rootObservationPath,
  rootTargetPath,
  splitMemberPath,
} from "./memberPath";

// Unit tests: how a Page Object Child's path is written and read. Page state
// answers, Runs and the Inspector show these paths, so they are written out.

describe("a path from the registered Page Object", () => {
  it("goes through each member, and a collection's element at its index", () => {
    expect(joinPath(itemPath("ListPage.items", 1), "nameButton")).toBe(
      "ListPage.items[1].nameButton"
    );
    expect(itemPath("ListPage.items")).toBe("ListPage.items[]");
  });

  it("is empty at the registered Page Object itself", () => {
    expect(joinPath("", "items")).toBe("items");
    expect(joinPath("ListPage", "")).toBe("ListPage");
    expect(pathBelow("ListPage", "ListPage")).toBe("");
  });
});

it("names a root's observation and its target apart from a member named root", () => {
  expect(rootObservationPath("items[0]")).toBe("items[0].root");
  expect(rootObservationPath("")).toBe("root");
  expect(rootTargetPath("ListPage.items[0]")).toBe("ListPage.items[0].@root");
});

describe("reading a path", () => {
  it("splits it at the Page Object that declares its last member", () => {
    expect(splitMemberPath("RunsTable.rows[1]")).toEqual({
      owner: "RunsTable",
      member: "rows[1]",
    });
    expect(splitMemberPath("A.items[1].b")).toEqual({
      owner: "A.items[1]",
      member: "b",
    });
    expect(splitMemberPath("header")).toEqual({ owner: "", member: "header" });
  });

  it("gives the paths above it, closest first", () => {
    expect(parentPaths("A.items[1].b")).toEqual(["A.items[1]", "A.items", "A"]);
    expect(parentPaths("A.items[12]")).toEqual(["A.items", "A"]);
    expect(parentPaths("A")).toEqual([]);
  });

  it("gives what it reads as below a path above it", () => {
    expect(pathBelow("ListPage", "ListPage.items[0].tags[1]")).toBe(
      "items[0].tags[1]"
    );
    expect(pathBelow("ListPage.items", "ListPage.items[0].tags")).toBe(
      "[0].tags"
    );
  });

  it("says whether it goes through a collection's element", () => {
    expect(isCollectionElement("ListPage.items[12].nameButton")).toBe(true);
    expect(isCollectionElement("ListPage.items")).toBe(false);
    expect(isCollectionElement("ListPage.items[]")).toBe(false);
  });
});
