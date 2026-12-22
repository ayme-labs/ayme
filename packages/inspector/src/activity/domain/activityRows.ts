// SPIKE (one window), do not merge: what the Activity region lists, the
// Recorder's steps and the Session's Runs in the order they happened.
import type {
  RecordedVisit,
  RecorderState,
  RecordingOutcome,
  TimelineEntry,
} from "@ayme-dev/recorder/contract";

import type { Run } from "../../runs/domain";

/** Which rows Activity lists: all of them, the recording's steps alone, or
 * the Runs alone. */
export type ActivityShow = "all" | "steps" | "runs";

export type RecordedStep = Extract<TimelineEntry, { kind: "interaction" }>;

/** One recording the window knows: the one that runs or ran last, and
 * the ones before it, each with the last state its Recorder told. */
export type Recorded = {
  /** Counted from 1 in the window, oldest first. */
  readonly number: number;
  readonly state: RecorderState;
  readonly span: RecordingSpan;
};

/** One row of Activity. `at` is when it happened, in epoch milliseconds. */
export type ActivityRow = { readonly key: string; readonly at: number } & (
  | {
      /** Where a recording starts: the rows after it are its stretch. */
      readonly kind: "recording";
      readonly recording: number;
      /** It still runs: it has not ended. */
      readonly live: boolean;
    }
  | {
      readonly kind: "visit";
      readonly visit: RecordedVisit;
      /** Counted from 1 in its recording. */
      readonly number: number;
    }
  | {
      readonly kind: "entry";
      readonly entry: TimelineEntry;
      /** Its recording still runs, so the step can be left out of it. */
      readonly live: boolean;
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
  | { readonly kind: "ended"; readonly outcome: RecordingOutcome }
);

/** When the window saw the recording start and end, where the Recorder does
 * not say: it stamps entries alone. */
export type RecordingSpan = {
  readonly since?: number;
  readonly until?: number;
};

/** The Recorder's clock reads a step a little after the Run's own
 * Interaction made it, and the two clocks are read apart. */
const BEFORE_MS = 150;
const AFTER_MS = 400;

const LAST = Number.MAX_SAFE_INTEGER;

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

/**
 * The Run that made each step, by the step's id. A step stamped while a Run
 * ran is that Run's. The Recorder stamps typed text with the read of the
 * page before it, which can be seconds before the Run, so the steps right
 * before a Run's first one are its too while they are the Run's earlier
 * Interactions, the same operations in the same order.
 */
function makersOf(
  steps: readonly RecordedStep[],
  runs: readonly Run[],
  timeOf: (entry: TimelineEntry) => number
): Map<string, Run> {
  const makers = new Map<string, Run>();
  steps.forEach((step) => {
    const run = runs.find((candidate) => madeBy(candidate, timeOf(step)));
    if (run) makers.set(step.id, run);
  });
  for (const run of runs) {
    const first = steps.findIndex((step) => makers.get(step.id) === run);
    if (first === -1) continue;
    const stamped = steps.filter((step) => makers.get(step.id) === run).length;
    let before = first - 1;
    for (
      let index = run.interactions.length - stamped - 1;
      index >= 0 && before >= 0;
      index -= 1, before -= 1
    ) {
      const step = steps[before]!;
      if (
        makers.has(step.id) ||
        step.interaction.type !== run.interactions[index]!.operation
      )
        break;
      makers.set(step.id, run);
    }
  }
  return makers;
}

/**
 * Activity's rows, oldest first: each recording's stretch, with a heading
 * per Visit, among the Runs. A step a Run made sits in that Run's row, and
 * is listed by itself only when Activity shows steps alone.
 *
 * @param runRows the Runs' rows, newest first, as Runs lists them.
 * @param inScope whether a step belongs to the selection; all do without it.
 */
export function activityRows(
  runRows: readonly (readonly Run[])[],
  recordings: readonly Recorded[],
  {
    show = "all",
    inScope = () => true,
  }: {
    show?: ActivityShow;
    inScope?: (entry: TimelineEntry) => boolean;
  } = {}
): ActivityRow[] {
  const single = runRows.flatMap((row) => (row.length === 1 ? row : []));
  const stepsOf = new Map<Run, RecordedStep[]>();
  const recorded = recordings.flatMap((one) =>
    stretch(one, single, stepsOf, show, inScope)
  );

  const runs: ActivityRow[] = [...runRows].reverse().map((row) => ({
    key: `runs:${row.at(-1)!.id}`,
    kind: "runs",
    runs: row,
    steps: row.length === 1 ? (stepsOf.get(row[0]!) ?? []) : [],
    at: row.at(-1)!.startedAt,
  }));

  const listed =
    show === "runs"
      ? [...recorded.filter((row) => !isStep(row)), ...runs]
      : show === "steps"
        ? recorded
        : [...recorded, ...runs];
  // Stable: rows of one time keep the recording's order, then the Runs'.
  return listed
    .map((row, index) => ({ row, index }))
    .sort((a, b) => a.row.at - b.row.at || a.index - b.index)
    .map(({ row }) => row)
    .filter(
      // With only Runs to show, the recording's marks say nothing.
      (row, _index, all) =>
        show !== "runs" ||
        row.kind === "runs" ||
        (row.kind !== "visit" && all.some((other) => other.kind === "runs"))
    );
}

/** One recording's rows, in its own order. The steps Runs made are put in
 * `stepsOf`. */
function stretch(
  { number, state, span }: Recorded,
  single: readonly Run[],
  stepsOf: Map<Run, RecordedStep[]>,
  show: ActivityShow,
  inScope: (entry: TimelineEntry) => boolean
): ActivityRow[] {
  const origin = state.clockOrigin ?? 0;
  const timeOf = (entry: TimelineEntry) => origin + entry.timestamp;
  const { visits } = state;
  if (visits.length === 0 && !isRecording(state)) return [];
  const makers = makersOf(
    visits.flatMap((visit) =>
      visit.entries.filter(
        (entry): entry is RecordedStep => entry.kind === "interaction"
      )
    ),
    single,
    timeOf
  );
  const live = state.phase !== "ended";
  const key = (rest: string) => `rec${number}:${rest}`;
  const entries = visits.flatMap((visit) => visit.entries.filter(shows));
  const first = entries[0] ? timeOf(entries[0]) : LAST;
  const start = Math.min(span.since ?? LAST, first);
  const rows: ActivityRow[] = [
    {
      key: key("start"),
      kind: "recording",
      recording: number,
      at: start,
      live,
    },
  ];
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
      if (by && show !== "steps") continue;
      if (!inScope(entry)) continue;
      rows.push({
        key: key(`entry:${entry.id}`),
        kind: "entry",
        entry,
        live,
        at,
        ...(by ? { by } : {}),
      });
    }
  });
  if (state.phase === "ended")
    rows.push({
      key: key("ended"),
      kind: "ended",
      outcome: state.outcome,
      at: Math.max(span.until ?? 0, lastAt),
    });
  return rows;
}

const isStep = (row: ActivityRow) =>
  row.kind === "entry" || row.kind === "visit";

const isRecording = (state: RecorderState) =>
  state.phase !== "notRecording" &&
  !(state.phase === "ended" && state.outcome.kind === "empty");

/** How many things happened: the steps and the Runs, not the marks between
 * them. */
export const happened = (rows: readonly ActivityRow[]): number =>
  rows.filter((row) => row.kind === "entry" || row.kind === "runs").length;
