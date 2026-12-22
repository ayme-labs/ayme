import type { RecorderState, TimelineEntry } from "@ayme-dev/recorder/contract";
import { expect, it } from "vitest";

import type { Run } from "../../runs/domain";
import { activityBlocks, rowsOf, type Recorded } from "./activityRows";
import { changeCounts, changeLines } from "./pageObjectChanges";
import { removalCauses } from "./runChanges";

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

const keys = (blocks: ReturnType<typeof activityBlocks>) =>
  blocks.map((block) =>
    block.kind === "chapter"
      ? [block.key, ...block.rows.map((row) => row.key)]
      : block.key
  );

it("holds a recording's steps and Runs in its chapter, oldest first", () => {
  // The Recorder stamps typed text with the read of the page before it:
  // the fill carries a time well before the Run that made it.
  const state = recording(
    step("mine", "click", 1_000),
    step("typed", "fill", 5_600),
    step("pressed", "click", 7_500)
  );
  const add = run("add", 7_300, ["fill", "click"]);

  const blocks = activityBlocks([[add], [run("earlier", 0, ["click"])]], state);

  expect(keys(blocks)).toEqual([
    "runs:earlier",
    ["rec1", "rec1:visit:v1", "rec1:entry:mine", "runs:add"],
  ]);
  expect(
    rowsOf(blocks).flatMap((row) =>
      row.kind === "runs" ? [row.steps.map((made) => made.id)] : []
    )
  ).toEqual([[], ["typed", "pressed"]]);
  expect(blocks[1]).toMatchObject({ summary: { steps: 3, runs: 1 } });
});

it("keeps a person's step that only looks like a Run's earlier one", () => {
  const state = recording(
    step("mine", "click", 5_600),
    step("pressed", "click", 7_500)
  );

  const blocks = activityBlocks(
    [[run("add", 7_300, ["fill", "click"])]],
    state
  );

  expect(rowsOf(blocks).map((row) => row.key)).toContain("rec1:entry:mine");
});

it("gives typed text stamped in an earlier Run's time to the Run that typed it", () => {
  // The fill carries the time of the page read after the star Run, long
  // before the Run that typed it.
  const state = recording(
    step("starred", "click", 1_100),
    step("typed", "fill", 1_300),
    step("added", "click", 60_200)
  );
  const star = run("star", 1_000, ["click"]);
  const add = run("add", 60_000, ["fill", "click"]);

  const blocks = activityBlocks([[add], [star]], state);

  expect(
    rowsOf(blocks).flatMap((row) =>
      row.kind === "runs" ? [row.steps.map((made) => made.id)] : []
    )
  ).toEqual([["starred"], ["typed", "added"]]);
});

it("lists the newest first when asked, inside a chapter too", () => {
  const state = recording(
    step("one", "click", 1_000),
    step("two", "click", 2_000)
  );

  const blocks = activityBlocks([[run("later", 9_000, [])]], state, {
    order: "newest",
  });

  expect(keys(blocks)).toEqual([
    ["rec1", "runs:later", "rec1:entry:two", "rec1:entry:one", "rec1:visit:v1"],
  ]);
});

it("leaves a recording without failures out of the failed Runs", () => {
  const ended: Recorded[] = [
    {
      number: 1,
      span: { since: ORIGIN, until: ORIGIN + 3_000 },
      state: {
        phase: "ended",
        outcome: { kind: "saved", folder: "/r", steps: 1 },
        clockOrigin: ORIGIN,
        visits: [{ visitId: "v1", entries: [step("one", "click", 1_000)] }],
      } as unknown as RecorderState,
    },
  ];
  const failed = { ...run("bad", 9_000, []), status: "failed" } as Run;

  const blocks = activityBlocks([[failed], [run("fine", 2_000, [])]], ended, {
    failedOnly: true,
  });

  expect(keys(blocks)).toEqual(["runs:bad"]);
});

it("names what removed the Page Object a failed Run asked for", () => {
  const archive = {
    ...run("archive", 1_000, []),
    toolName: "InboxMessage.archive",
    status: "succeeded",
    result: JSON.stringify({
      changes: "InboxPage\n  messages:\n    - InboxMessage po2 (removed)",
    }),
    arguments: {},
  } as unknown as Run;
  const open = {
    ...run("open", 5_000, []),
    status: "failed",
    arguments: { id: "po2" },
  } as unknown as Run;

  const causes = removalCauses(activityBlocks([[open], [archive]], []));

  expect(causes.get("open")).toMatchObject({
    id: "po2",
    by: "InboxMessage.archive",
  });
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

it("counts what came, went and changed, each Page Object once", () => {
  expect(
    changeCounts(
      [
        "InboxPage",
        "  + archiveDialog: ArchiveDialog po6",
        '      question: paragraph: "Archive?"',
        "  count: paragraph: 5 messages → 4 messages",
        "    - InboxMessage po2 (removed)",
      ].join("\n")
    )
  ).toEqual({ added: 1, removed: 1, changed: 1 });
});
