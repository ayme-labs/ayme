import { expect, it } from "vitest";

import { anInteraction, aRun } from "../../../testing/runs/runs";
import { type LogRun, shownRuns } from "./logRuns";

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

it("keeps a kept row's item as it was, whatever its Page Object id names now", () => {
  const item = (name: string) => ({
    path: "ListPage.items[0]",
    name: "items[0]",
    pathBelowPage: "items[0]",
    id: "po1",
    ref: "e2",
    label: name,
    available: true,
  });
  const log: LogRun[] = [
    {
      id: "1",
      tool: "ListItem.rename",
      by: "ayme-command",
      status: "succeeded",
      startedAt: 1000,
      interactions: [],
    },
  ];
  const [shown] = shownRuns({
    log,
    notes: new Map([["1@1000", { item: item("Bread") }]]),
    earlier: [
      aRun({
        id: "1@1000",
        toolName: "ListItem.rename",
        item: item("Milk"),
      }),
    ],
    clearedAt: 0,
  });
  expect(shown?.item?.label).toBe("Milk");
});

it("shows what a Run's Caller received besides an error: a succeeded Run's result, a failed one's Page Object Tree change", () => {
  const run = (fields: Partial<LogRun>): LogRun =>
    ({
      id: "1",
      tool: "Basket.add",
      by: "webmcp",
      status: "succeeded",
      startedAt: 1000,
      interactions: [],
      ...fields,
    }) as LogRun;
  const shown = (fields: Partial<LogRun>) =>
    shownRuns({
      log: [run(fields)],
      earlier: [],
      notes: new Map(),
      clearedAt: 0,
    })[0]?.result;
  const changes = "Basket po1\n  items:\n    + - listitem: Eggs";

  expect(shown({ result: { settled: true, changes } })).toBe(
    JSON.stringify({ settled: true, changes }, null, 2)
  );
  expect(
    shown({ status: "failed", error: "The basket is full.", changes })
  ).toBe(JSON.stringify({ changes }, null, 2));
  expect(shown({ status: "failed", error: "The basket is full." })).toBe(
    undefined
  );
});

it("keeps what the Session says under a failed Run's error", () => {
  const note = "Use a full URL.";
  const [shown] = shownRuns({
    log: [
      {
        id: "1",
        tool: "ListPage.openShop",
        by: "inspector",
        status: "failed",
        error: "Cannot navigate to invalid URL",
        note,
        startedAt: 1000,
        interactions: [],
      } as LogRun,
    ],
    earlier: [],
    notes: new Map(),
    clearedAt: 0,
  });

  expect(shown).toMatchObject({ note });
});

it("keeps the error a failed Run's action failed with, when its Caller was told another", () => {
  const [shown] = shownRuns({
    log: [
      {
        id: "1",
        tool: "Cart.add",
        by: "ayme-command",
        status: "failed",
        error: "The page started loading.",
        cause: "Execution context was destroyed.",
        startedAt: 1000,
        interactions: [],
      } as LogRun,
    ],
    earlier: [],
    notes: new Map(),
    clearedAt: 0,
  });

  expect(shown).toMatchObject({
    error: "The page started loading.",
    cause: "Execution context was destroyed.",
  });
});
