import { expect, it } from "vitest";

import { anItem } from "../../../testing/runs/runs";
import { groupByReason, movedReasons } from "./reasonGroups";

it("puts those that can run apart, and the others under their reason, in the order given", () => {
  const all = [
    { name: "a", available: false, reason: "Covered" },
    { name: "b", available: true, reason: "Stale" },
    { name: "c", available: false },
    { name: "d", available: false, reason: "Covered" },
    { name: "e" },
  ];

  const { runs, refused } = groupByReason(all, (one) => one);

  expect(runs.map(({ name }) => name)).toEqual(["b", "e"]);
  expect(
    refused.map(({ reason, members }) => [
      reason,
      members.map(({ name }) => name),
    ])
  ).toEqual([
    ["Covered", ["a", "d"]],
    ["No reason given.", ["c"]],
  ]);
});

it("follows the items of a reason that is gone to the one they have now", () => {
  const item = (id: string, reason?: string) => ({
    ...anItem(`ListPage.items[${id}]`, { id, ref: id, label: id }),
    available: reason === undefined,
    reason,
  });
  const groupsOf = (...items: ReturnType<typeof item>[]) =>
    groupByReason(items, (one) => one).refused;

  expect([
    ...movedReasons(
      groupsOf(
        item("0", "9 seconds left"),
        item("1", "Covered"),
        item("2", "Stale"),
        item("3", "Covered"),
        item("4", "Locked")
      ),
      groupsOf(
        item("0", "8 seconds left"),
        item("1"),
        item("2"),
        item("3", "Busy"),
        item("4", "Locked"),
        item("5", "Busy"),
        item("6", "New")
      )
    ),
  ]).toEqual([
    ["9 seconds left", "8 seconds left"],
    ["Covered", "Busy"],
  ]);
});
