import { expect, it } from "vitest";
import type { Run as LogRun } from "@ayme-dev/ayme";

import { anInteraction, aRun } from "../../../testing/runs/runs";
import { shownRuns } from "./logRuns";

it("shows the Interactions as the log recorded them, members included, also for a kept row the log still lists", () => {
  const named = anInteraction({ member: "Editor.saveButton" });
  const unnamed = anInteraction({ locator: "locator('#save')" });
  const parent: LogRun = {
    id: "1",
    tool: "save_draft",
    by: "webmcp",
    status: "succeeded",
    startedAt: 1000,
    interactions: [],
  };
  const child: LogRun = {
    id: "2",
    parent: "1",
    tool: "Editor.save",
    status: "succeeded",
    startedAt: 1001,
    interactions: [named, unnamed],
  };
  const options: Parameters<typeof shownRuns>[0] = {
    log: [parent, child],
    earlier: [],
    notes: new Map(),
    clearedAt: 0,
  };
  expect(shownRuns(options)[0]?.children[0]?.interactions).toEqual([
    named,
    unnamed,
  ]);
  options.earlier = [
    aRun({
      id: "1@1000",
      toolName: "save_draft",
      children: [aRun({ id: "2@1001", interactions: [named, unnamed] })],
    }),
  ];
  expect(shownRuns(options)[0]?.children[0]?.interactions).toEqual([
    named,
    unnamed,
  ]);
});
