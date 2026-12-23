import {
  projectStructuralNodeForest,
  renderCompactStructuralNodeForest,
  StructuralNodeForest,
  structuralNodeForest,
  type StructuralNode,
  type StructuralTree,
} from "@ayme-dev/core/structural-observation";
import { stringify } from "yaml";

import type {
  EntryId,
  InteractionDetails,
  RecordedDialog,
  RecordedVisit,
  TimelineEntry,
  UnverifiedPlaywright,
} from "../../contract";
import type {
  InteractionReport,
  MissedInput,
  PageId,
  TraceCallId,
} from "./recorded";
import { roleWords } from "./elementNames";
import type { FirstRef } from "./refs";

// The text of a Recording Package, in the released format: the layout the
// `ayme-capture` skill and the 0.1 recorder's readers know. Trees are core's
// compact notation; everything else is written as YAML.

/** What a recording is filed under. */
export type PackageHeader = {
  readonly recordingId: string;
  /** ISO 8601. */
  readonly createdAt: string;
  /** Relative to the project folder; null when the recording has no trace. */
  readonly tracePath: string | null;
  /** The project's Playwright, when it is newer than the versions the
   * recorder is verified on. Absent when it is within them, and so is the
   * package's `playwright`. */
  readonly playwright?: UnverifiedPlaywright;
  /** SPIKE (recorder Page Objects): a Session read the project's Page
   * Objects beside this recording. Absent when none did: the package is
   * then the same as without them. */
  readonly pageObjects?: "read" | "tooSlow" | "readUntilTooSlow";
  /** SPIKE: the Page Object Actions of each class the package names. */
  readonly pageObjectActions?: Readonly<Record<string, readonly string[]>>;
};

/**
 * An entry as the timeline keeps it until the recording is saved: the entry
 * as subscribers are told it, and what it changed as core's Change Tree,
 * which keeps how each node stood before. The tree is null when the entry
 * changed nothing, or its page was gone before that could be seen.
 */
export type KeptEntry = {
  readonly entry: TimelineEntry;
  readonly change: StructuralTree | null;
  /** The Recorder's own error that left the entry short, for a bug report:
   * written in the package only. Absent when there is none. */
  readonly detail?: string;
  /** What a Recording Gap missed, as far as the Recorder knows it: written
   * in the package only. Absent when it knows nothing of it. */
  readonly missed?: MissedInput;
  /** SPIKE (recorder Page Objects): how the Page Objects changed with the
   * entry, in the notation of a Page Object Tool's `changes`: "" for
   * nothing, null when it is not known. Absent in a recording without Page
   * Objects, and for an entry between no two reads of its Visit. */
  readonly pageObjectChanges?: string | null;
  /** SPIKE: who holds the entry's target: `Class.member (po1)`, the same
   * after `inside` for an element under it, a Page Object Root alone, or
   * nobody. Null when it is not known. Absent in a recording without Page
   * Objects and for an entry without a target. */
  readonly pageObjectTarget?: string | null;
};

/** A Visit as the package shows it: with its starting picture, and its
 * entries with their Change Trees. */
export type PackageVisit = Omit<RecordedVisit, "entries"> & {
  readonly baselineTree: string;
  /** Its parts the recorder could not read or work out, by their name in
   * the package. Absent when none is. */
  readonly incomplete?: readonly "baselineTree"[];
  /** SPIKE (recorder Page Objects): the Page Object Tree where the Visit
   * starts, long collections cut short. Absent when it was not read. */
  readonly pageObjects?: string;
  readonly entries: readonly KeptEntry[];
};

/**
 * Where the trace holds one Interaction: the call ids the stock trace tool
 * takes to open the snapshots around it, in the released fields.
 */
export type TracePoint = {
  readonly interactionId: EntryId;
  readonly pageId: PageId;
  readonly beforeSnapshotId?: TraceCallId;
  /** Absent when the Interaction left its page. */
  readonly afterSnapshotId?: TraceCallId;
  /** Milliseconds on the monotonic clock of the Recorder's process. */
  readonly startedAt: number;
  readonly endedAt: number;
};

/** What Playwright says of an Interaction, in the order the package lists it. */
const INTERACTION_VALUES = [
  "url",
  "value",
  "text",
  "button",
  "modifiers",
  "clickCount",
  "position",
  "key",
  "files",
  "options",
];

/** An Interaction or a Recorded Assertion as the package lists it, in the
 * released order of fields. */
export function interactionDetails(
  id: EntryId,
  report: InteractionReport,
  targetRef: FirstRef | null,
  dialog?: RecordedDialog
): InteractionDetails {
  const details: Record<string, unknown> = {
    id,
    type: report.type,
    // Always there: a reader of the released format requires the field, and
    // takes null for a target that is not known.
    targetRef,
    ...(report.selector ? { targetSelector: report.selector } : {}),
  };
  for (const key of INTERACTION_VALUES)
    if (key in report.values) details[key] = report.values[key];
  // The recorder's own mark, not Playwright's: no click followed the press
  // (#1529).
  if (report.pressed) details["pressOnly"] = true;
  // With no ref and no selector, the press's own words are all a reader has
  // to find its element by, as whoever shows the entry names it (#1537).
  const pressed = targetRef === null ? pressedWords(report.pressed) : undefined;
  if (pressed) details["pressedElement"] = pressed;
  if (dialog) details["dialog"] = dialog;
  return details as InteractionDetails;
}

/** A press no click followed in words: the nearest pressed element the page
 * gave a role that says something of it, by that role and its name, or a
 * paragraph's own text, as a read's label names one with no name (#1552). */
export function pressedWords(pressed: InteractionReport["pressed"] = []) {
  for (const { role, name, text } of pressed) {
    const words = role === null ? "" : roleWords(role, name || (text ?? ""));
    if (words) return words;
  }
  return undefined;
}

const fields = (value: object) =>
  stringify(value, { indent: 2, lineWidth: 0, defaultStringType: "PLAIN" })
    .trimEnd()
    .split("\n");
const list = (key: string, items: readonly string[][]) =>
  items.length === 0
    ? [`${key}: []`]
    : [
        `${key}:`,
        ...items.flatMap((item) =>
          item.map((line, index) => (index === 0 ? "  - " : "    ") + line)
        ),
      ];
const tree = (key: string, text: string) =>
  text === ""
    ? [`${key}: []`]
    : [`${key}:`, ...text.split("\n").map((line) => "  " + line)];

/** Whether a node of a Change Tree was added, removed or changed itself,
 * and does not only lead to a change below it. */
export const changedItself = (node: StructuralNode) => {
  // Only a node that was updated says whether it changed itself.
  const { kind, selfChanged } = {
    kind: undefined,
    selfChanged: false,
    ...node.status,
  };
  return kind === "added" || kind === "removed" || selfChanged;
};
const isNode = (child: StructuralNode | string) => typeof child !== "string";

/** Whether a node of a Change Tree changed itself, or has a node below it
 * that did. */
export const leadsToChange = (node: StructuralNode): boolean =>
  changedItself(node) ||
  node.children.some((child) => isNode(child) && leadsToChange(child));

/** The package's trees list no property of a node, such as a link's URL. */
// Stryker disable next-line ArrayDeclaration: equivalent, since a made-up name of a property selects none either
const noProperties: readonly string[] = [];

/** Every node, with no property such as a link's URL. A snapshot's tree has
 * no status to mark. */
export function wholeTreeText(structuralTree: StructuralTree): string {
  return renderCompactStructuralNodeForest(
    projectStructuralNodeForest(
      structuralNodeForest(structuralTree.getRootNodes()),
      { structuralProperties: noProperties }
    )
  );
}

/** A Change Tree's text: only the ways down to the nodes that were added,
 * removed or changed themselves. Empty when there is none. */
export function changeText(change: StructuralTree): string {
  const forest = new StructuralNodeForest<StructuralNode>({
    roots: change.getRootNodes(),
    // A node that only leads to a change keeps no text of its own.
    children: (node) =>
      changedItself(node) ? node.children : node.children.filter(isNode),
    structuralNode: (node) => node,
    withChildren: (node, children) => node.copy({ children: [...children] }),
  }).filter(leadsToChange);
  return renderCompactStructuralNodeForest(
    projectStructuralNodeForest(forest, { structuralProperties: noProperties })
  );
}

/** SPIKE (recorder Page Objects): text in the notation of a Page Object
 * Tool's answer, as a block of its own: its lines are not YAML's. */
const block = (key: string, text: string) => [
  `${key}: |`,
  ...text.split("\n").map((line) => "  " + line),
];

/** SPIKE: how the Page Objects changed with an entry: nothing when they
 * did not, or the recording has none; a line when it is not known. */
const pageObjectChangeLines = (changes: string | null | undefined) =>
  changes === undefined || changes === ""
    ? []
    : changes === null
      ? ["pageObjectChanges: not read"]
      : block("pageObjectChanges", changes);

/** SPIKE: who holds an entry's target, when the recording has Page Objects. */
const pageObjectTargetLines = (target: string | null | undefined) =>
  target === undefined
    ? []
    : [`pageObjectTarget: ${target === null ? "not known" : quoted(target)}`];

// Quoted unless it is plain words: a comma would end it in a YAML flow.
const quoted = (text: string) =>
  /^[\w. ()]+$/.test(text) ? text : JSON.stringify(text);

const entryLines = ({
  entry,
  change,
  detail,
  missed,
  pageObjectChanges,
  pageObjectTarget,
}: KeptEntry) =>
  entry.discarded
    ? stubLines(entry)
    : [
        ...keptLines(entry, change, detail, missed),
        ...pageObjectTargetLines(pageObjectTarget),
        ...pageObjectChangeLines(pageObjectChanges),
      ];

/** What the released recorder keeps of an entry the person left out: where
 * it was, and for an Interaction or a Recorded Assertion its id and type.
 * No target, no value, no Change Tree. */
const stubLines = (entry: TimelineEntry) =>
  fields(
    entry.kind === "interaction"
      ? {
          kind: entry.kind,
          timestamp: entry.timestamp,
          discarded: true,
          interaction: {
            id: entry.interaction.id,
            type: entry.interaction.type,
          },
        }
      : { kind: entry.kind, timestamp: entry.timestamp, discarded: true }
  );

const keptLines = (
  entry: TimelineEntry,
  change: StructuralTree | null,
  detail: string | undefined,
  missed: MissedInput | undefined
) => {
  // A field with no value is left out.
  if (entry.kind === "gap")
    return fields({
      kind: entry.kind,
      timestamp: entry.timestamp,
      missed,
      detail,
    });
  // A change of its own has no Interaction.
  const { kind, timestamp, interaction } = { interaction: undefined, ...entry };
  return [
    ...fields({ kind, timestamp, interaction }),
    // On one line, as a reader takes in the list at a glance.
    ...(entry.incomplete
      ? [`incomplete: [${entry.incomplete.join(", ")}]`]
      : []),
    ...(detail === undefined ? [] : fields({ detail })),
    ...(change === null ? [] : tree("changeTree", changeText(change))),
  ];
};

// SPIKE (recorder Page Objects): what the package says of the reads.
const PAGE_OBJECTS = {
  read: "read",
  tooSlow: "not read: the page is too large to read them beside a recording",
  readUntilTooSlow:
    "read until the page was too large to read them beside a recording",
} as const;

/** The package's text, for a recording with a Visit at least. Its `url` is
 * the first Visit's. */
export function renderPackage(
  header: PackageHeader,
  visits: readonly PackageVisit[],
  tracePoints: readonly TracePoint[]
): string {
  const lines = [
    ...fields({
      recordingId: header.recordingId,
      mode: "structural",
      createdAt: header.createdAt,
      url: visits[0]!.url,
      tracePath: header.tracePath,
      ...(header.playwright
        ? {
            playwright: {
              version: header.playwright.version,
              verified: false,
            },
          }
        : {}),
      // SPIKE (recorder Page Objects): a step that lists no
      // pageObjectChanges changed none.
      ...(header.pageObjects
        ? { pageObjects: PAGE_OBJECTS[header.pageObjects] }
        : {}),
    }),
    // SPIKE: what each class named below can already do, to reuse.
    ...(header.pageObjectActions
      ? [
          "pageObjectActions:",
          ...Object.entries(header.pageObjectActions).map(
            ([className, actions]) => `  ${className}: [${actions.join(", ")}]`
          ),
        ]
      : []),
    ...list(
      "visits",
      visits.map((visit) => [
        ...fields({
          visitId: visit.visitId,
          url: visit.url,
          cause: visit.cause,
          ...(visit.inputsNotRecorded ? { inputsNotRecorded: true } : {}),
        }),
        // On one line, as an entry's.
        ...(visit.incomplete
          ? [`incomplete: [${visit.incomplete.join(", ")}]`]
          : []),
        ...tree("baselineTree", visit.baselineTree),
        ...(visit.pageObjects === undefined
          ? []
          : block("pageObjects", visit.pageObjects)),
        ...list("timelineEntries", visit.entries.map(entryLines)),
      ])
    ),
    ...list(
      "traceActionPoints",
      tracePoints.map((point) => fields(point))
    ),
  ];
  return lines.join("\n") + "\n";
}
