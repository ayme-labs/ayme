// SPIKE (one window), do not merge: what the Activity region lists, the
// Recorder's steps and the Session's Runs in the order they happened, with
// each recording as a chapter of the list.
import type {
  RecordedVisit,
  RecorderState,
  RecordingOutcome,
  TimelineEntry,
} from "@ayme-dev/recorder/contract";

import type { Run } from "../../runs/domain";

/** Which rows Activity lists: all of them, the recordings' steps alone, or
 * the Runs alone. */
export type ActivityShow = "all" | "steps" | "runs";

/** Which end of the list is the newest. */
export type ActivityOrder = "oldest" | "newest";

/** The spike's variations, which the window's menu switches between. */
export type ActivitySettings = {
  readonly order: ActivityOrder;
  /** A recording folds into one line once it ended, or stays a marked
   * stretch of the list. */
  readonly shape: "chapter" | "stretch";
  /** Activity takes the window by itself while recording and in a project
   * without Page Objects, or only when asked. */
  readonly room: "auto" | "manual";
  /** A Run is a line that opens into its card, except in the recording
   * that runs; or always a card; or always a line. */
  readonly density: "auto" | "cards" | "lines";
  /** The steps a recording took of a Run: counted under it, listed under
   * it, or cards of their own beside it. */
  readonly runSteps: "count" | "listed" | "apart";
};

export const DEFAULT_SETTINGS: ActivitySettings = {
  order: "oldest",
  shape: "chapter",
  room: "auto",
  density: "auto",
  runSteps: "listed",
};

export type RecordedStep = Extract<TimelineEntry, { kind: "interaction" }>;

/** When the window saw the recording start and end, where the Recorder does
 * not say: it stamps entries alone. */
export type RecordingSpan = {
  readonly since?: number;
  readonly until?: number;
};

/** One recording the window knows: the one that runs, and the ones that
 * ended, each with the last state its Recorder told. */
export type Recorded = {
  /** Counted from 1 in the window, oldest first. */
  readonly number: number;
  readonly state: RecorderState;
  readonly span: RecordingSpan;
};

/** One row of Activity. `at` is when it happened, in epoch milliseconds. */
export type ActivityRow = { readonly key: string; readonly at: number } & (
  | {
      readonly kind: "visit";
      readonly visit: RecordedVisit;
      /** Counted from 1 in its recording. */
      readonly number: number;
    }
  | {
      readonly kind: "entry";
      readonly entry: TimelineEntry;
      /** The Run that made it, for a step an agent's or the window's Run
       * took while the recording ran. */
      readonly by?: Run;
    }
  | {
      /** One Run, or consecutive reads of the Page Object Tree, newest
       * first. */
      readonly kind: "runs";
      readonly runs: readonly Run[];
      /** The steps the recording took of the Run. */
      readonly steps: readonly RecordedStep[];
    }
);

export type RunsRow = Extract<ActivityRow, { kind: "runs" }>;

/** What a recording amounts to, for the one line that stands for it. */
export type ChapterSummary = {
  /** The steps it keeps: the discarded ones are not counted. */
  readonly steps: number;
  readonly discarded: number;
  /** The Runs made while it ran, and how many of them failed. */
  readonly runs: number;
  readonly failed: number;
  /** The address of its first page. */
  readonly url?: string;
  readonly pages: number;
};

/** A block of the list: one recording with everything that happened while
 * it ran, or a row outside any recording. */
export type ActivityBlock = { readonly key: string; readonly at: number } & (
  | {
      readonly kind: "chapter";
      readonly recording: number;
      /** It still runs: its steps can be left out of it. */
      readonly live: boolean;
      readonly paused: boolean;
      /** When it ended, for one that did. */
      readonly until?: number;
      readonly rows: readonly ActivityRow[];
      readonly outcome?: RecordingOutcome;
      readonly summary: ChapterSummary;
    }
  | { readonly kind: "loose"; readonly row: RunsRow }
);

export type Chapter = Extract<ActivityBlock, { kind: "chapter" }>;

/** The Recorder's clock reads a step a little after the Run's own
 * Interaction made it, and the two clocks are read apart. */
const BEFORE_MS = 150;
const AFTER_MS = 400;

const LAST = Number.MAX_SAFE_INTEGER;

/** How many Runs the run log keeps (`KEPT_RUNS` in ayme's `runLog.ts`,
 * which this package cannot import): a list that holds as many has lost
 * older ones. */
export const RUNS_KEPT = 200;

/** Whether the entry is listed: a change no Interaction made that has no
 * row to show is not, as in the Recorder's own window. */
const shows = (entry: TimelineEntry) =>
  entry.kind !== "change" ||
  entry.changes.length > 0 ||
  entry.incomplete !== undefined ||
  entry.changesNotListed === true;

/** Whether the step was made while the Run ran. */
function madeBy(run: Run, at: number): boolean {
  if (run.interactions.length === 0 && run.children.length === 0) return false;
  const end =
    run.durationMs === undefined ? LAST : run.startedAt + run.durationMs;
  return at >= run.startedAt - BEFORE_MS && at <= end + AFTER_MS;
}

/** What a Run's operation and a Recorder's step type are both called:
 * the two name the same press differently. */
function kindOf(name: string): string {
  if (/^(fill|clear|type)$/.test(name)) return "fill";
  if (/^(click|dblclick|tap|check|uncheck|setChecked)$/.test(name))
    return "click";
  if (/^select/.test(name)) return "select";
  return name;
}

/** Every operation a Run performed, its child Runs' too. */
const operationsOf = (
  run: Pick<Run, "interactions" | "children">
): string[] => [
  ...run.interactions.map(({ operation }) => operation),
  ...run.children.flatMap(operationsOf),
];

/**
 * The Run that made each step, by the step's id. A Run owns a step stamped
 * while it ran, and never more steps of a kind than it performed. The
 * Recorder stamps typed text with the read of the page before it, which can
 * be long before the Run and inside an earlier Run's time, so the steps
 * right before a Run's first one are its too while it has performed that
 * kind of operation and no step for it is found yet.
 */
function makersOf(
  steps: readonly RecordedStep[],
  runs: readonly Run[],
  timeOf: (entry: TimelineEntry) => number
): Map<string, Run> {
  const makers = new Map<string, Run>();
  const oldestFirst = [...runs].sort((a, b) => a.startedAt - b.startedAt);
  for (const run of oldestFirst) {
    const left = new Map<string, number>();
    for (const operation of operationsOf(run))
      left.set(kindOf(operation), (left.get(kindOf(operation)) ?? 0) + 1);
    const take = (step: RecordedStep) => {
      const kind = kindOf(step.interaction.type);
      const count = left.get(kind) ?? 0;
      if (makers.has(step.id) || count === 0) return false;
      left.set(kind, count - 1);
      makers.set(step.id, run);
      return true;
    };
    const stamped = steps.filter(
      (step) => madeBy(run, timeOf(step)) && take(step)
    );
    if (stamped.length === 0) continue;
    for (let before = steps.indexOf(stamped[0]!) - 1; before >= 0; before -= 1)
      if (!take(steps[before]!)) break;
  }
  return makers;
}

export const isFailed = (row: ActivityRow) =>
  row.kind === "runs" && row.runs.some((run) => run.status === "failed");

/**
 * Activity's blocks: each recording as a chapter that holds its steps, a
 * heading per Visit and the Runs made while it ran, among the Runs made
 * outside any recording. A step a Run made sits in that Run's row, and is
 * listed by itself only when Activity shows steps alone.
 *
 * @param runRows the Runs' rows, newest first, as Runs lists them.
 * @param inScope whether a step belongs to the selection; all do without it.
 */
export function activityBlocks(
  runRows: readonly (readonly Run[])[],
  recordings: readonly Recorded[],
  {
    show = "all",
    order = "oldest",
    failedOnly = false,
    stepsApart = false,
    inScope = () => true,
  }: {
    show?: ActivityShow;
    order?: ActivityOrder;
    failedOnly?: boolean;
    /** A step a Run made is listed by itself too, beside the Run. */
    stepsApart?: boolean;
    inScope?: (entry: TimelineEntry) => boolean;
  } = {}
): ActivityBlock[] {
  const single = runRows.flatMap((row) => (row.length === 1 ? row : []));
  const stepsOf = new Map<Run, RecordedStep[]>();
  const stretches = recordings.flatMap((one) => {
    const made = stretch(
      one,
      single,
      stepsOf,
      stepsApart || show === "steps",
      inScope
    );
    return made ? [made] : [];
  });
  const runs: RunsRow[] = [...runRows].reverse().map((row) => ({
    key: `runs:${row.at(-1)!.id}`,
    kind: "runs",
    runs: row,
    steps: row.length === 1 ? (stepsOf.get(row[0]!) ?? []) : [],
    at: row.at(-1)!.startedAt,
  }));
  const wanted = (row: RunsRow) => !failedOnly || isFailed(row);

  const blocks: ActivityBlock[] = [];
  const within = new Map<Stretch, RunsRow[]>();
  for (const row of runs) {
    const chapter = stretches.find(
      (one) => row.at >= one.at && row.at <= one.end
    );
    if (chapter) within.set(chapter, [...(within.get(chapter) ?? []), row]);
    else if (show !== "steps" && wanted(row))
      blocks.push({ key: row.key, kind: "loose", at: row.at, row });
  }
  for (const one of stretches) {
    const inside = within.get(one) ?? [];
    const runsOnly = show === "runs" || failedOnly;
    const listed = byTime([
      ...(runsOnly ? [] : one.rows),
      ...(show === "steps" ? [] : inside.filter(wanted)),
    ]);
    // With only Runs or failures to show, a recording that has none of
    // them says nothing.
    if (runsOnly && listed.length === 0) continue;
    const { state } = one.recording;
    blocks.push({
      key: `rec${one.recording.number}`,
      kind: "chapter",
      at: one.at,
      recording: one.recording.number,
      live: state.phase !== "ended",
      paused: state.phase === "paused",
      ...(one.end === LAST ? {} : { until: one.end }),
      rows: order === "newest" ? [...listed].reverse() : listed,
      ...(state.phase === "ended" ? { outcome: state.outcome } : {}),
      summary: {
        ...one.summary,
        runs: inside.reduce((count, row) => count + row.runs.length, 0),
        failed: inside.filter(isFailed).length,
      },
    });
  }
  const sorted = byTime(blocks);
  return order === "newest" ? sorted.reverse() : sorted;
}

/** Oldest first; rows of one time keep the order they were given in. */
function byTime<Row extends { readonly at: number }>(rows: Row[]): Row[] {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => a.row.at - b.row.at || a.index - b.index)
    .map(({ row }) => row);
}

type Stretch = NonNullable<ReturnType<typeof stretch>>;

/** One recording's own rows, in its order, with when it started and ended.
 * The steps Runs made are put in `stepsOf`. Null for a Recorder that has
 * recorded nothing and does not record. */
function stretch(
  recording: Recorded,
  single: readonly Run[],
  stepsOf: Map<Run, RecordedStep[]>,
  apart: boolean,
  inScope: (entry: TimelineEntry) => boolean
) {
  const { state, span } = recording;
  const origin = state.clockOrigin ?? 0;
  const timeOf = (entry: TimelineEntry) => origin + entry.timestamp;
  const { visits } = state;
  if (visits.length === 0 && !isRecording(state)) return null;
  const steps = visits.flatMap((visit) =>
    visit.entries.filter(
      (entry): entry is RecordedStep => entry.kind === "interaction"
    )
  );
  const makers = makersOf(steps, single, timeOf);
  const key = (rest: string) => `rec${recording.number}:${rest}`;
  const entries = visits.flatMap((visit) => visit.entries.filter(shows));
  const first = entries[0] ? timeOf(entries[0]) : LAST;
  const start = Math.min(span.since ?? LAST, first);
  const rows: ActivityRow[] = [];
  let lastAt = start;
  visits.forEach((visit, index) => {
    const listed = visit.entries.filter(shows);
    rows.push({
      key: key(`visit:${visit.visitId}`),
      kind: "visit",
      visit,
      number: index + 1,
      // Where its first entry is, or right after what came before it.
      at: listed[0] ? timeOf(listed[0]) : lastAt,
    });
    for (const entry of listed) {
      const by = makers.get(entry.id);
      const at = timeOf(entry);
      lastAt = at;
      if (by && entry.kind === "interaction")
        stepsOf.set(by, [...(stepsOf.get(by) ?? []), entry]);
      if (by && !apart) continue;
      if (!inScope(entry)) continue;
      rows.push({
        key: key(`entry:${entry.id}`),
        kind: "entry",
        entry,
        at,
        ...(by ? { by } : {}),
      });
    }
  });
  const kept = steps.filter((step) => !step.discarded).length;
  const url = visits[0]?.url;
  return {
    recording,
    at: start,
    end: state.phase === "ended" ? Math.max(span.until ?? 0, lastAt) : LAST,
    rows,
    summary: {
      steps: kept,
      discarded: steps.length - kept,
      pages: visits.length,
      ...(url === undefined ? {} : { url }),
    },
  };
}

const isRecording = (state: RecorderState) =>
  state.phase !== "notRecording" &&
  !(state.phase === "ended" && state.outcome.kind === "empty");

/** Every row of the blocks, in their order. */
export const rowsOf = (blocks: readonly ActivityBlock[]): ActivityRow[] =>
  blocks.flatMap((block) =>
    block.kind === "chapter" ? [...block.rows] : [block.row]
  );

/** What the blocks hold, for the header's counts. */
export function tally(blocks: readonly ActivityBlock[]): {
  runs: number;
  failed: number;
  steps: number;
  recordings: number;
} {
  const rows = rowsOf(blocks);
  const runRows = rows.filter((row): row is RunsRow => row.kind === "runs");
  return {
    runs: runRows.reduce((count, row) => count + row.runs.length, 0),
    failed: runRows.filter(isFailed).length,
    steps: blocks.reduce(
      (count, block) =>
        count + (block.kind === "chapter" ? block.summary.steps : 0),
      0
    ),
    recordings: blocks.filter((block) => block.kind === "chapter").length,
  };
}
