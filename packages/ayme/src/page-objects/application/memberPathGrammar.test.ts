import {
  StructuralTree,
  SyntheticAriaRefFactory,
} from "@ayme-dev/core/structural-observation";
import type { Locator } from "@playwright/test";
import { expect, it, vi } from "vitest";

import { standInPageDriver } from "../../../testing/pageDriver.testSupport";
import { rooted } from "../../../testing/pomRoot.testSupport";
import { memberPathOf } from "../../runs/domain";
import type { PomManifest } from "../../shared";
import type { PageObjectIds } from "./pageObjectIds";
import { readPageObjectTree } from "./pageObjectTree";
import { observePageObject, resolveTargets } from "./pomTreeWalk";

// Every path the runtime writes and every path it looks up come from
// shared/memberPath.ts. Written another way there, as "Shop/rows<1>/name",
// the walk, the targets, the Page Object Tree and the members Runs name must
// still agree, which a path built anywhere else would break.
vi.mock("../../shared/memberPath", () => {
  const joinPath = (prefix: string, path: string) =>
    prefix && path ? `${prefix}/${path}` : prefix || path;
  return {
    joinPath,
    itemPath: (collection: string, index?: number) =>
      `${collection}<${index ?? ""}>`,
    rootObservationPath: (path: string) => joinPath(path, "ROOT"),
    rootTargetPath: (path: string) => joinPath(path, "TARGET"),
  };
});

/** The elements each locator the test makes holds. */
const elementsOf = new Map<unknown, Element[]>();
const driver = standInPageDriver({
  isLocator: (value) => elementsOf.has(value),
  elementsOf: (value) => elementsOf.get(value) ?? [],
});

/** A locator of `count` elements of its own. */
function locator(count = 1): Locator {
  const elements = Array.from({ length: count }, () => ({}) as Element);
  const made = { count: async () => count, nth: () => locator() };
  elementsOf.set(made, elements);
  return made as unknown as Locator;
}

const shop: PomManifest = {
  className: "Shop",
  members: [
    { memberName: "links", kind: "locator", access: "field", collection: true },
    {
      memberName: "rows",
      kind: "component",
      access: "field",
      componentClassName: "Row",
      collection: true,
    },
    {
      memberName: "footer",
      kind: "component",
      access: "field",
      componentClassName: "Row",
      collection: false,
    },
  ],
  tools: [],
  components: [
    {
      className: "Row",
      members: [
        {
          memberName: "name",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
      tools: [],
    },
  ],
};

it("writes and looks up every path by the one module", async () => {
  const row = () => rooted(locator(), { name: locator() });
  const instance = {
    links: locator(2),
    rows: [row(), row()],
    footer: row(),
  };

  const observed = await observePageObject(driver, instance, shop);

  expect(
    observed.memberObservations.map(({ memberName }) => memberName)
  ).toEqual([
    "links",
    "rows",
    "rows<0>/ROOT",
    "rows<0>/name",
    "rows<1>/ROOT",
    "rows<1>/name",
    "footer/ROOT",
    "footer/name",
  ]);
  const targets = await resolveTargets(driver, observed.targetSources);
  expect(targets.map(({ path }) => path)).toEqual([
    "Shop/links<0>",
    "Shop/links<1>",
    "Shop/rows<0>/TARGET",
    "Shop/rows<0>/name",
    "Shop/rows<1>/TARGET",
    "Shop/rows<1>/name",
    "Shop/footer/TARGET",
    "Shop/footer/name",
  ]);
  expect(memberPathOf(instance.rows[1]!.name)).toBe("Shop/rows<1>/name");

  let looked: readonly string[] = [];
  const { objects } = await readPageObjectTree(
    driver,
    [{ id: "Shop", manifest: shop, ...observed }],
    { rootsOf: async () => [] } as unknown as PageObjectIds,
    async (keep) => {
      looked = keep;
      return {
        tree: StructuralTree.fromAriaSnapshotYaml(
          "",
          new SyntheticAriaRefFactory()
        ),
      };
    }
  );
  // Both links and each row's name.
  expect(looked).toHaveLength(5);
  expect(objects[0]!.children).toMatchObject([
    { name: "links" },
    { name: "rows", objects: [{ className: "Row" }, { className: "Row" }] },
    { name: "footer", object: { className: "Row" } },
  ]);
});
