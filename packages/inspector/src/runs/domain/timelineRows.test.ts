import { expect, it } from "vitest";

import { aRun } from "../../../testing/runs/runs";
import type { Run } from "./run";
import { timelineRows } from "./timelineRows";

const read = (id: string, fields: Partial<Run> = {}) =>
  aRun({ id, toolName: "page_objects", by: "ayme-command", ...fields });
const call = (id: string) =>
  aRun({ id, toolName: "ListPage.addItem", by: "ayme-command" });

const ids = (rows: (readonly Run[])[]) =>
  rows.map((row) => row.map((run) => run.id));

it("folds consecutive reads into one row, between the calls", () => {
  expect(
    ids(
      timelineRows([
        read("6"),
        read("5"),
        call("4"),
        read("3"),
        read("2"),
        read("1"),
      ])
    )
  ).toEqual([["6", "5"], ["4"], ["3", "2", "1"]]);
});

it("keeps a lone read on its own row", () => {
  expect(ids(timelineRows([call("2"), read("1")]))).toEqual([["2"], ["1"]]);
});

it("folds a running read with the reads before it", () => {
  expect(
    ids(timelineRows([read("2", { status: "running" }), read("1")]))
  ).toEqual([["2", "1"]]);
});

it.each([
  ["a failed read", read("2", { status: "failed" })],
  ["another Caller's read", read("2", { by: "claude-code" })],
  ["a read before the page loaded", read("2", { earlierDocument: true })],
])("keeps %s apart from the reads beside it", (_, apart) => {
  expect(ids(timelineRows([read("3"), apart, read("1")]))).toEqual([
    ["3"],
    ["2"],
    ["1"],
  ]);
});

it("keeps each of the panel's own reads on its own row, which its run card links to", () => {
  const byPanel = { by: "inspector" } as const;
  expect(ids(timelineRows([read("2", byPanel), read("1", byPanel)]))).toEqual([
    ["2"],
    ["1"],
  ]);
});

it("folds every run, then keeps the rows the scope shows, so a call it leaves out still ends a fold", () => {
  const runs = [read("5"), call("4"), read("3"), read("2"), call("1")];
  const shown = runs.filter((run) => run.toolName === "page_objects");

  expect(ids(timelineRows(runs, shown))).toEqual([["5"], ["3", "2"]]);
});
