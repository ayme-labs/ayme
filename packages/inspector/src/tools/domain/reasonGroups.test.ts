import { expect, it } from "vitest";

import { groupByReason } from "./reasonGroups";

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
