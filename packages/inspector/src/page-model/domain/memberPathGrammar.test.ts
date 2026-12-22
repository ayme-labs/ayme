import type { InspectorPageObject } from "@ayme-dev/ayme/inspector";
import * as ayme from "@ayme-dev/ayme/inspector";
import { expect, it, vi } from "vitest";

import { indexMembers, pathBelowPage } from "./memberIndex";
import { buildPageModel, walk } from "./pageModel";

// The Inspector finds what the runtime registered by the paths ayme writes,
// and only ayme says how one is written. Here ayme writes them another way,
// as "Shop/rows<1>/name": the page model must still find every member, which
// a path the Inspector built or read itself would break.
vi.mock("@ayme-dev/ayme/inspector", async (importOriginal) => {
  const joinPath = (prefix: string, path: string) =>
    prefix && path ? `${prefix}/${path}` : prefix || path;
  return {
    ...(await importOriginal<object>()),
    joinPath,
    itemPath: (collection: string, index: number) => `${collection}<${index}>`,
    rootObservationPath: (path: string) => joinPath(path, "ROOT"),
    rootTargetPath: (path: string) => joinPath(path, "TARGET"),
    splitMemberPath: (path: string) => ({
      owner: path.split("/").slice(0, -1).join("/"),
      member: path.split("/").at(-1),
    }),
    pathBelow: (ancestor: string, path: string) =>
      path.slice(ancestor.length).replace(/^\//, ""),
  };
});

const row = "Row";
const registration: InspectorPageObject = {
  id: "Shop",
  manifest: {
    className: "Shop",
    members: [
      {
        memberName: "links",
        kind: "locator",
        access: "field",
        collection: true,
      },
      {
        memberName: "rows",
        kind: "component",
        access: "field",
        componentClassName: row,
        collection: true,
      },
    ],
    tools: [],
    components: [
      {
        className: row,
        members: [
          {
            memberName: "root",
            kind: "locator",
            access: "field",
            collection: false,
          },
          {
            memberName: "name",
            kind: "locator",
            access: "field",
            collection: false,
          },
          {
            memberName: "parent",
            kind: "component",
            access: "field",
            componentClassName: row,
            collection: false,
          },
        ],
        tools: [],
      },
    ],
  },
  memberObservations: [
    { memberName: "links", kind: "locator", count: 2 },
    { memberName: "rows", kind: "component-collection", count: 1 },
    { memberName: "rows<0>/ROOT", kind: "component-root", count: 1 },
    { memberName: "rows<0>/name", kind: "locator", count: 1 },
    { memberName: "rows<0>/parent/ROOT", kind: "component-root", count: 0 },
  ],
  presentPaths: ["", "rows<0>"],
  rootMemberPaths: ["rows<0>/root"],
  tools: [],
};

const pageModel = buildPageModel(
  [registration],
  new Set(),
  [
    {
      name: row,
      children: registration.manifest.components[0]!.members,
      actions: [],
    },
  ],
  () => "()"
);

it("finds each member the runtime observed, by the paths ayme writes", () => {
  const members = [...walk(pageModel.objects)].flatMap((node) => node.members);

  expect(
    members.map(({ path, live }) => `${path} ${live ? "live" : "gone"}`)
  ).toEqual([
    "Shop/links live",
    "Shop/rows live",
    "Shop/rows<0> live",
    "Shop/rows<0>/name live",
    "Shop/rows<0>/parent gone",
    // The nested row's own members, walked since its root was observed.
    "Shop/rows<0>/parent/root gone",
    "Shop/rows<0>/parent/name gone",
    "Shop/rows<0>/parent/parent gone",
  ]);
  // The member that resolved to the root is the root on the model too.
  expect(pageModel.models[0]!.members.map(({ path }) => path)).toEqual([
    "Row/name",
    "Row/parent",
  ]);
});

it("finds each target the runtime resolved, by the paths ayme writes", () => {
  const index = indexMembers(pageModel, ayme.rootTargetPath);

  expect(index.member("Shop/links<1>")?.locator?.name).toBe("links");
  const item = index.member("Shop/rows<0>/TARGET")!.owner;
  expect(item.kind).toBe("item");
  expect(item.name).toBe("<0>");
  expect(pathBelowPage(item, index)).toBe("rows<0>");
});
