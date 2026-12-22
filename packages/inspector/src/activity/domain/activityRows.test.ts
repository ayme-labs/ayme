import type { RecorderState, TimelineEntry } from "@ayme-dev/recorder/contract";
import { expect, it } from "vitest";

import type { Run } from "../../runs/domain";
import { activityRows, type Recorded } from "./activityRows";
import { changeLines } from "./pageObjectChanges";

const ORIGIN = 1_000_000;

const step = (id: string, type: string, timestamp: number) =>
  ({ kind: "interaction", id, timestamp, interaction: { id, type } }) as never;

const recording = (...entries: TimelineEntry[]): Recorded[] => [
  {
    number: 1,
    span: {},
    state: {
      phase: "recording",
      clockOrigin: ORIGIN,
      visits: [{ visitId: "v1", entries }],
    } as unknown as RecorderState,
  },
];

const run = (id: string, startedAt: number, operations: string[]) =>
  ({
    id,
    startedAt: ORIGIN + startedAt,
    durationMs: 500,
    interactions: operations.map((operation) => ({ operation })),
    children: [],
  }) as unknown as Run;

it("lists steps and Runs oldest first, and puts a Run's steps in its row", () => {
  // The Recorder stamps typed text with the read of the page before it:
  // the fill carries a time well before the Run that made it.
  const state = recording(
    step("mine", "click", 1_000),
    step("typed", "fill", 5_600),
    step("pressed", "click", 7_500)
  );
  const add = run("add", 7_300, ["fill", "click"]);

  const rows = activityRows([[add], [run("earlier", 0, ["click"])]], state);

  expect(rows.map((row) => row.key)).toEqual([
    "runs:earlier",
    "rec1:start",
    "rec1:visit:v1",
    "rec1:entry:mine",
    "runs:add",
  ]);
  expect(
    rows.flatMap((row) =>
      row.kind === "runs" ? [row.steps.map((made) => made.id)] : []
    )
  ).toEqual([[], ["typed", "pressed"]]);
});

it("keeps a person's step that only looks like a Run's earlier one", () => {
  const state = recording(
    step("mine", "click", 5_600),
    step("pressed", "click", 7_500)
  );

  const rows = activityRows([[run("add", 7_300, ["fill", "click"])]], state);

  expect(rows.map((row) => row.key)).toContain("rec1:entry:mine");
});

it("reads the marks of a tool's changes", () => {
  expect(
    changeLines(
      [
        "InboxPage",
        "  + archiveDialog: ArchiveDialog po6",
        '      question: paragraph: "Archive?"',
        "  count: paragraph: 5 messages → 4 messages",
        "  messages:",
        "    - InboxMessage po2 (removed)",
      ].join("\n")
    ).map(({ text, mark }) => [mark, text])
  ).toEqual([
    [null, "InboxPage"],
    ["added", "archiveDialog: ArchiveDialog po6"],
    ["added", 'question: paragraph: "Archive?"'],
    ["changed", "count: paragraph: 5 messages → 4 messages"],
    [null, "messages:"],
    ["removed", "InboxMessage po2"],
  ]);
});
