import { expect, it } from "vitest";

import { itemsSummary, toolAvailability } from "./availability";

const can = { available: true };
const locked = { available: false, reason: "Someone is editing it" };
const covered = { available: false, reason: "A click would not reach it" };

it.each([
  ["a tool that can run", can, { available: true }],
  [
    "a tool that can't",
    locked,
    {
      available: false,
      reason: "Someone is editing it",
      sentence: "Can't run: Someone is editing it",
    },
  ],
  [
    "a tool refused without a reason",
    { available: false },
    {
      available: false,
      reason: "No reason given.",
      sentence: "Can't run: No reason given.",
    },
  ],
  [
    "a tool that can run on each item",
    { ...can, items: [can, can] },
    { available: true },
  ],
  [
    "a tool that can run on some items, the first not among them",
    { ...can, items: [locked, can, can] },
    {
      available: true,
      count: "2 of 3",
      sentence: "Can run on 2 of 3 items",
    },
  ],
  [
    "a tool that can run on none of its items for one reason",
    { ...can, items: [locked, locked] },
    {
      available: false,
      reason: "Someone is editing it",
      sentence: "Can't run on any of 2 items: Someone is editing it",
    },
  ],
  [
    "a tool that can run on none of its items for different reasons",
    { ...locked, items: [locked, covered, locked] },
    {
      available: false,
      sentence: "Can't run on any of 3 items, for 2 reasons",
    },
  ],
  [
    "a tool that can't run on its one item",
    { ...can, items: [locked] },
    {
      available: false,
      reason: "Someone is editing it",
      sentence: "Can't run: Someone is editing it",
    },
  ],
])("says how %s stands", (_, tool, said) => {
  expect(toolAvailability(tool)).toEqual(said);
});

it.each([
  ["nothing when each item can run", [can, can], undefined],
  ["nothing without items", [], undefined],
  ["nothing for one item, whose reason shows", [locked], undefined],
  ["how many can run", [locked, can, can], "Can run on 2 of 3"],
  ["that none can run", [locked, covered], "Can't run on any of 2"],
])("sums the picker's items up: %s", (_, items, summary) => {
  expect(itemsSummary(items)).toBe(summary);
});
