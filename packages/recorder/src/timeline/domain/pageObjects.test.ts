import { expect, it } from "vitest";
import {
  StructuralTree,
  SyntheticAriaRefFactory,
  type AriaRef,
} from "@ayme-dev/core/structural-observation";
import {
  OUTSIDE_PAGE_OBJECTS,
  pageObjectTargetAt,
  targetPlace,
  type PageObjectTargets,
} from "./pageObjects";

// SPIKE (recorder Page Objects): a step's target, found in a Session's read
// by its role, its name and its place, since the two share no ref (#1517).

const recorded = StructuralTree.fromAriaSnapshotYaml(
  [
    '- button "Redraw" [ref=e1]',
    "- list [ref=e2]:",
    "  - listitem [ref=e3]:",
    '    - button "Star" [ref=e4]',
    "  - listitem [ref=e5]:",
    '    - button "Star" [ref=e6]',
  ].join("\n"),
  new SyntheticAriaRefFactory()
);

// The Session's read of the same page: it keeps a member's text as a node
// of its own, and gives every element another ref.
const session: PageObjectTargets = {
  owners: ["InboxMessage.starButton (po1)", "InboxMessage.starButton (po2)"],
  nodes: [
    ["button", "Redraw", -1],
    ["list", "", -1],
    ["listitem", "", -1],
    ["generic", "", -1],
    ["button", "Star", 0],
    ["listitem", "", -1],
    ["generic", "", -1],
    ["button", "Star", 1],
  ],
};

const placeOf = (ref: string) => targetPlace(recorded, ref as AriaRef)!;

it("finds a target by its place among the elements with its role and name", () => {
  expect(placeOf("e6")).toEqual({
    role: "button",
    name: "Star",
    index: 1,
    of: 2,
  });
  expect(targetPlace(recorded, "e99" as AriaRef)).toBeUndefined();
  expect(targetPlace(recorded, undefined)).toBeUndefined();
});

it("says which Page Object member holds a target, or that none does", () => {
  expect(pageObjectTargetAt(session, placeOf("e4"))).toBe(
    "InboxMessage.starButton (po1)"
  );
  expect(pageObjectTargetAt(session, placeOf("e6"))).toBe(
    "InboxMessage.starButton (po2)"
  );
  expect(pageObjectTargetAt(session, placeOf("e1"))).toBe(OUTSIDE_PAGE_OBJECTS);
});

it("does not guess when the two reads list another number of such elements", () => {
  // The Session read the page after a third message arrived.
  const later: PageObjectTargets = {
    ...session,
    nodes: [...session.nodes, ["button", "Star", -1]],
  };

  expect(pageObjectTargetAt(later, placeOf("e6"))).toBeNull();
  expect(pageObjectTargetAt(later, placeOf("e1"))).toBe(OUTSIDE_PAGE_OBJECTS);
});
