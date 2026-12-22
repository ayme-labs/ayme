import type {
  RecorderCommand,
  RecorderCommandType,
  TimelineEntry,
} from "@ayme-dev/recorder/contract";

import { shownRows, type PlacedRow } from "./changeGroups";
import {
  changeTitle,
  chipText,
  effectOf,
  groupEffect,
  groupText,
} from "./changeWording";
import { dialogText, interactionTitle } from "./entryText";

export type EntryIcon =
  "click" | "press" | "fill" | "assertVisible" | "interaction" | "change";

export type Chip = {
  readonly text: string;
  /** Shown on hover: the target's selector, when the chip names it. */
  readonly hint?: string;
  /** What hovering it asks: a highlight of its element on the page, while
   * that applies, whichever Visit it is of; none otherwise. */
  readonly highlight: RecorderCommand | null;
};

/** A row of what an entry changed: an element's chip, and what happened
 * to it. */
export type ChangeLine = { readonly chip: Chip; readonly effect: string };

/** A row as the window lists it: one element's, or one that folds elements
 * of one role (`folded`), listed when it is expanded, and known by what they
 * fold with (`key`) as the rows around it come and go. A folded row's chip
 * highlights nothing; each row it folds highlights its own element. */
export type ChangeItem =
  | ChangeLine
  | (ChangeLine & {
      readonly key: string;
      readonly folded: readonly ChangeLine[];
    });

/** A sentence the window says of an entry. `asks`: it asks the person to
 * act, and is marked with an alert sign; one that does not reads as an
 * aside. */
export type Note = { readonly text: string; readonly asks: boolean };

export type EntryCard = {
  readonly icon: EntryIcon;
  readonly title: string;
  /** The Interaction's target; none on a change no Interaction made, and
   * none for a target known neither by element nor by selector. */
  readonly target: Chip | null;
  /** What leaving a chip asks: no highlight. None while highlighting does
   * not apply. */
  readonly leave: RecorderCommand | null;
  /** The person left it out: it stays where it is, struck through. */
  readonly discarded: boolean;
  /** Discard, when it applies now to an entry that is kept. */
  readonly discard: RecorderCommand | null;
  /** Restore, when it applies now to an entry that is discarded. */
  readonly restore: RecorderCommand | null;
  /** The roots of what it changed, folded as the window lists them
   * (`shownRows`); none shown while it is discarded. */
  readonly changes: readonly ChangeItem[];
  /** What the window says in place of its change rows, as when what it
   * changed is missing. Absent when it says nothing, and while the entry is
   * discarded. */
  readonly note?: Note;
  /** The dialog the Interaction opened and the person's answer, in words
   * (`dialogText`). Absent when it opened none. */
  readonly dialog?: string;
  /** SPIKE (recorder Page Objects): how the project's Page Objects changed
   * with the entry: the ones it names, for a line that stays short, and the
   * changes in full, in the notation of a Page Object Tool's answer. Null
   * when they could not be read. Absent when none changed, in a recording
   * without Page Objects, and while the entry is discarded. */
  readonly pageObjects?: PageObjectsChanged | null;
  /** SPIKE (recorder Page Objects): who holds the entry's target, in the
   * Session's words: a Page Object member, a Page Object Root, or nobody.
   * Absent when it is not known, in a recording without Page Objects, and
   * while the entry is discarded. */
  readonly pageObjectTarget?: string;
};

export type PageObjectsChanged = {
  readonly summary: string;
  readonly text: string;
};

/** The Page Objects a text of changes names, each once, in its order: a
 * class with its id, or the class of the page when it names no other. */
export function pageObjectsNamed(text: string): string {
  const named = [...text.matchAll(/\b[A-Z]\w* po\d+\b/g)].map(([name]) => name);
  const first = /^[+-]? ?([A-Z]\w*)/.exec(text)?.[1];
  const names = [...new Set(named.length > 0 ? named : first ? [first] : [])];
  return names.length > 3
    ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`
    : names.join(", ");
}

const pageObjectsOf = (
  entry: TimelineEntry
): Pick<EntryCard, "pageObjects" | "pageObjectTarget"> => {
  const { pageObjectChanges: text, pageObjectTarget: target } = entry;
  if (entry.discarded) return {};
  return {
    ...(target ? { pageObjectTarget: target } : {}),
    ...(text === undefined || text === ""
      ? {}
      : {
          pageObjects:
            text === null ? null : { summary: pageObjectsNamed(text), text },
        }),
  };
};

const ICONS: Partial<Record<string, EntryIcon>> = {
  click: "click",
  press: "press",
  fill: "fill",
  assertVisible: "assertVisible",
};

/** The target's chip: its element in the page structure's words, or
 * "element" when the engine gives none, never a raw selector; with its
 * selector on hover, in Playwright's own words when the engine has them. */
function targetOf(
  entry: Extract<TimelineEntry, { kind: "interaction" }>,
  highlight: RecorderCommand | null
): Chip | null {
  const { targetSelector: selector, targetRef } = entry.interaction;
  const hint = entry.targetLocator ?? selector;
  if (entry.targetElement)
    return {
      text: chipText(entry.targetElement),
      ...(hint ? { hint } : {}),
      highlight,
    };
  // With no words for it, it has no wording of Playwright's either.
  if (selector) return { text: "element", hint: selector, highlight };
  return targetRef ? { text: `[ref=${targetRef}]`, highlight } : null;
}

/** An entry the window shows as a card: an Interaction's, or a change's. A
 * Recording Gap is a row of its own. */
export type CardEntry = Exclude<TimelineEntry, { kind: "gap" }>;

function headingOf(entry: CardEntry): Pick<EntryCard, "icon" | "title"> {
  if (entry.kind !== "interaction")
    return { icon: "change", title: changeTitle(entry.changes) };
  const { interaction } = entry;
  return {
    icon: ICONS[interaction.type] ?? "interaction",
    title: interactionTitle(interaction),
  };
}

/** What reviewing an entry offers now: Discard while it is kept, Restore
 * while it is discarded, each when it applies. A Recording Gap's row offers
 * the same as a step. */
export type Review = Pick<EntryCard, "discarded" | "discard" | "restore">;

export function reviewOf(
  entry: TimelineEntry,
  commands: readonly RecorderCommandType[]
): Review {
  const discarded = entry.discarded === true;
  const offer = (type: "discard" | "restore", when: boolean) =>
    when && commands.includes(type) ? { type, entry: entry.id } : null;
  return {
    discarded,
    discard: offer("discard", !discarded),
    restore: offer("restore", discarded),
  };
}

/** The note on a step whose Change Tree is missing: the parts an entry
 * falls short on in any other way, and a Change Tree that is there but may
 * be wrong, are for the agent that reads the package. */
const CHANGES_MISSING =
  "What changed after this step is missing. If it matters, discard the step and do it again.";

const changesMissing = (entry: TimelineEntry) =>
  entry.kind === "interaction" &&
  entry.changes === null &&
  entry.incomplete?.includes("changeTree") === true;

/** The note on a step, or on a change the page made by itself, whose
 * changes the package has and the window cannot list: nothing is lost, so
 * it asks nothing of the person, and names no step, as it is on both. */
const CHANGES_NOT_LISTED =
  "These changes cannot be shown here. The Recording Package has them.";

/** An entry's note: a Change Tree that is missing has nothing to list, so
 * the two never meet. */
const noteOf = (entry: TimelineEntry): Note | undefined => {
  if (changesMissing(entry)) return { text: CHANGES_MISSING, asks: true };
  if (entry.changesNotListed) return { text: CHANGES_NOT_LISTED, asks: false };
  return undefined;
};

/** Whether the window lists an entry: every Interaction, and a change no
 * Interaction made while it has a row to show, or its changes cannot be
 * listed. */
export const entryShows = (entry: TimelineEntry): boolean =>
  entry.kind !== "change" ||
  entry.changesNotListed === true ||
  shownRows(entry.changes).length > 0;

/**
 * Reads how an entry shows from the entry and the commands that apply. The
 * chips of every Visit can highlight their elements: the engine looks for an
 * element of a Visit its page has left on the page as it is now.
 */
export function entryCardOf(
  entry: CardEntry,
  commands: readonly RecorderCommandType[]
): EntryCard {
  const applies = (type: RecorderCommandType) => commands.includes(type);
  const highlights = applies("highlight");
  const highlight = (row?: number): RecorderCommand | null =>
    highlights
      ? {
          type: "highlight",
          entry: entry.id,
          ...(row === undefined ? {} : { row }),
        }
      : null;
  const review = reviewOf(entry, commands);
  const note = noteOf(entry);
  // A row highlights its element by its place among the entry's rows.
  const line = ({ row, index }: PlacedRow): ChangeLine => ({
    chip: { text: chipText(row.element), highlight: highlight(index) },
    effect: effectOf(row),
  });
  const dialog =
    entry.kind === "interaction" ? entry.interaction.dialog : undefined;
  return {
    ...headingOf(entry),
    ...(dialog ? { dialog: dialogText(dialog) } : {}),
    target: entry.kind === "interaction" ? targetOf(entry, highlight()) : null,
    leave: applies("clearHighlight") ? { type: "clearHighlight" } : null,
    ...review,
    ...(note && !review.discarded ? { note } : {}),
    ...pageObjectsOf(entry),
    changes: review.discarded
      ? []
      : shownRows(entry.changes ?? []).map((shown) =>
          "rows" in shown
            ? {
                key: shown.key,
                chip: {
                  text: groupText(shown.role, shown.rows.length),
                  highlight: null,
                },
                effect: groupEffect(
                  shown.rows.map(({ row }) => row),
                  shown.parent
                ),
                folded: shown.rows.map(line),
              }
            : line(shown)
        ),
  };
}
