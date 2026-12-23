import {
  isSyntheticRef,
  PageIdSchema,
  StructuralObservationSession,
  StructuralTree,
  startsNewVisit,
  SyntheticAriaRefFactory,
  type AriaRef,
  type StructuralNode,
  type StructuralObservationEntry,
} from "@ayme-dev/core/structural-observation";

import type { EntryId, EntryPart, RecordedVisit } from "../../contract";
import { focusOnly, foundRows, type FoundRow } from "./changeRows";
import {
  labelNear,
  selectorWords,
  wordsOf,
  type NamedElement,
} from "./elementNames";
import {
  interactionDetails,
  pressedWords,
  leadsToChange,
  renderPackage,
  wholeTreeText,
  type KeptEntry,
  type PackageHeader,
  type PackageVisit,
  type TracePoint,
} from "./packageText";
import type {
  ElementLookup,
  PageId,
  PageSnapshot,
  RecordedInteraction,
  SnapshotId,
  TimelineAddition,
  TraceCallId,
  VisitCause,
} from "./recorded";
import type { InteractionReport, MissedInput } from "./recorded";
import {
  firstRef,
  isFirst,
  snapshotRef,
  type FirstRef,
  type SnapshotRef,
} from "./refs";
import { pictureBefore, type PictureBefore } from "./reportPicture";
import { locateTarget } from "./target";
import {
  pageObjectTargetAt,
  shortTree,
  targetPlace,
  type PageObjectsLog,
  type TargetPlace,
} from "./pageObjects";

export type { PackageHeader } from "./packageText";

/** A read of a page, in its place among its Visit's. */
type Read = {
  /** Its id, and when it was read: a read that was never taken has no
   * moment. */
  readonly snapshot: { readonly id: SnapshotId; readonly at?: number };
  /** Recording resumes here after a pause: what changed from the snapshot
   * before it is not the recording's. */
  readonly resumes: boolean;
};

/** A snapshot as the timeline keeps it. */
type Kept = Read & {
  readonly snapshot: PageSnapshot;
  readonly observation: StructuralObservationEntry;
  /** The tree as the browser named it. */
  readonly tree: StructuralTree;
  /** From each ref the browser used here to the first ref its element had. */
  readonly firstRefs: ReadonlyMap<SnapshotRef, FirstRef>;
  readonly lost?: undefined;
  readonly detail?: undefined;
};

/**
 * A read that could not be kept, as one core's parser refuses or one with a
 * ref on two elements. It holds its place: its id, its call id in the
 * trace, and the numbering of the steps around it. It has no tree, and no
 * other read stands in for it, so nothing is compared with it: a step that
 * starts or ends at it has no Change Tree, and says so as incomplete, since a
 * package may leave out what is not known and must not tell what did not
 * happen.
 */
type Lost = Read & {
  readonly lost: true;
  /** The Recorder's own error that it could not be kept for, if one did: a
   * read that ran out has none. */
  readonly detail?: string;
};

const isKept = (read: Kept | Lost): read is Kept => !read.lost;

/** A read to compare with: none for one that could not be kept. */
const comparable = (read: Kept | Lost | undefined) =>
  read && isKept(read) ? read : undefined;

/** An Interaction that has no entry yet. */
type Waiting = RecordedInteraction & {
  readonly id: EntryId;
  readonly key?: string;
};

/**
 * Playwright's picture of the page at an input's first report, matched with
 * its "before" alone, as when the input shows before the page is read
 * again. An element the picture has and the "before" has not gets a ref of
 * its own, and is tied to the ref a later read gives it once one does.
 */
type Pictured = {
  readonly picture: PictureBefore;
  /** From a ref of the picture's own to the later read's ref it is tied to. */
  readonly tied: Map<AriaRef, AriaRef>;
};

/** An Interaction's entry, as it is measured again when it is replaced. */
type Written = {
  readonly visit: Visit;
  readonly id: EntryId;
  readonly from: Kept | Lost;
  /** As it was first added: its report holds the picture it is measured
   * from. */
  readonly first: RecordedInteraction;
  /** Where the entries stood once what changed before it was written. */
  readonly throughAtStart: number;
  /** Null for an input measured from its "before", as a held one is. */
  readonly pictured: Pictured | null;
  /** The change of its own the picture showed ahead of it, if any. */
  readonly changedBefore: EntryId | null;
  /** Its target and how it is named, as last measured. */
  target: FirstRef | undefined;
  named: NamedElement | null;
  /** The Recorder's own error that cost it a read, as last written. */
  unread?: string;
  /** What it was last measured as, up to which "after", and the report it
   * was last written with. */
  measured?: {
    readonly after: SnapshotId | null;
    readonly as: Measured;
    readonly report: InteractionReport;
    readonly textLost?: string;
  };
};

/** Whether an input the gate never held is measured from its "before",
 * with no picture of the page at its moment: Playwright's report of it
 * did not have the shape of a snapshot, or reading it broke. What it
 * changed is then what changed up to its "after", which may hold what the
 * page did before it. */
const withoutItsPicture = (written: Written) =>
  written.first.beforeFromReport === true && written.pictured === null;

/** An entry that can be measured: the page was read before it. */
type Measurable = Written & { readonly from: Kept };

const measurable = (written: Written): written is Measurable =>
  isKept(written.from);

/** What an Interaction's entry is measured as. */
type Measured = {
  readonly target: FirstRef | undefined;
  readonly named: NamedElement | null;
  /** SPIKE (recorder Page Objects): where its target is in the read it was
   * found in, for a Session to say which Page Object member holds it. */
  readonly targetAt?: TargetAt | undefined;
  readonly change: StructuralTree | null;
  /** What measuring it could not work out. Absent when it worked out all it
   * set out to. */
  readonly lacks?: readonly EntryPart[];
  /** The Recorder's own error that left it short, if one did. */
  readonly detail?: string;
};

/** What a Recording Gap missed of an input Playwright reported: its name
 * for it, and its selector, which an empty one is not. */
export const missedOf = ({
  type,
  selector,
}: Pick<InteractionReport, "type" | "selector">): MissedInput =>
  selector ? { type, targetSelector: selector } : { type };

/** A copy of an object without one of its keys. */
const without = <T extends object, K extends keyof T>(
  object: T,
  key: K
): Omit<T, K> =>
  Object.fromEntries(
    Object.entries(object).filter(([name]) => name !== key)
  ) as Omit<T, K>;

/** An error the Recorder caught, as a package's `detail` writes it. */
const reasonOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** An entry's `detail`: the first of the Recorder's errors that left it
 * short. */
const detailOf = (...errors: (string | undefined)[]) => {
  const detail = errors.find((error) => error !== undefined);
  return detail === undefined ? {} : { detail };
};

/** The parts of an entry in the order the package lists them. */
const PARTS: readonly EntryPart[] = [
  "targetRef",
  "files",
  "changeTree",
  "text",
];

/** An entry's `incomplete`, from the parts it falls short on in any order:
 * none when it falls short on none. */
const incompleteOf = (parts: Iterable<EntryPart>) => {
  const lacking = new Set(parts);
  const incomplete = PARTS.filter((part) => lacking.has(part));
  return incomplete.length > 0 ? { incomplete } : {};
};

/** An Interaction nothing of which can be measured: it stays in the
 * recording with what Playwright reported of it, since the person did it
 * and a test of the flow needs the step. */
const NOTHING_READ_BEFORE: Measured = {
  target: undefined,
  named: null,
  change: null,
};

/** Not measured, as something broke while it was: its target and what it
 * changed are missing, and the error says why. */
const measuringBroke = (error: unknown): Measured => ({
  ...NOTHING_READ_BEFORE,
  lacks: ["targetRef", "changeTree"],
  detail: reasonOf(error),
});

/** What a Recording Gap with no known place holds beside its moment. */
type NoticedGap = Omit<
  Extract<TimelineAddition, { kind: "gapNoticed" }>,
  "kind" | "page"
>;

type Visit = {
  readonly id: string;
  /** The page it is a Visit of. */
  readonly page: PageId;
  readonly url: string;
  readonly cause: VisitCause;
  readonly snapshots: (Kept | Lost)[];
  /** The Interactions that have no entry yet. */
  readonly waiting: Waiting[];
  /** The entries produced so far, in order. */
  readonly entries: Entry[];
  /** The last written click can still acquire the rest of its gesture. */
  lastClick?: Written;
  /** The place in `snapshots` up to which entries are produced: what
   * changed from this snapshot on is not told yet. */
  through: number;
  /** The place in `snapshots` of the Visit's starting picture: the page as
   * it stood just before the first Interaction in the Visit. Null until
   * there is one: the latest snapshot stands in until then. */
  start: number | null;
  /** From every ref the browser used in this Visit to the element's first. */
  readonly firstRefs: Map<SnapshotRef, FirstRef>;
  /** A document of it broke Playwright's reports. */
  inputsNotRecorded?: true;
  /** An Interaction led to it, and the page could not be read there at
   * first: what it showed then is not known. */
  ledToUnread?: true;
};

/** Whether a Change Tree has a node that was added, removed or changed
 * itself. */
const changedSomething = (change: StructuralTree) =>
  change.getRootNodes().some(leadsToChange);

/** Playwright can report a prefix separately when replay takes longer than its buffer. */
function continuesClick(
  first: InteractionReport | undefined,
  second: RecordedInteraction
): boolean {
  const one = first?.heldClick;
  const two = second.report.heldClick;
  if (!one || !two || first?.selector == null) return false;
  const covered = second.coveredClicks ?? 0;
  return (
    one.document === two.document &&
    one.seq + 1 === two.seq - covered &&
    one.count + 1 === two.count - covered &&
    first.selector === second.report.selector
  );
}

/** An entry as the timeline keeps it, with the element each row of its
 * changes names: the one a highlight of the row looks for. */
type Entry = KeptEntry & {
  readonly rows: readonly (NamedElement | null)[];
  /** SPIKE (recorder Page Objects): the reads its changes are between, when
   * both are of its Visit. */
  readonly span?: Span;
  /** SPIKE: where its target is, for the Page Object member that holds it. */
  readonly targetAt?: TargetAt;
  /** Its target ref is the nearest ancestor the report's picture lists:
   * the picture does not list the element itself. */
  readonly byAncestor?: true;
};

/** SPIKE (recorder Page Objects): an entry's target by its place in the
 * Recorder's read `at`. */
type TargetAt = { readonly at: SnapshotId; readonly place: TargetPlace };

/** SPIKE (recorder Page Objects): the Recorder's own reads an entry's
 * changes are between. */
type Span = { readonly from: SnapshotId; readonly to: SnapshotId };

/** A read's text with the focus left out: a click's press moves the focus
 * before the click's own read, and that is the click's change. */
const focusAside = (tree: string) => tree.replaceAll(" [active]", "");

/** SPIKE: a target's place in the read `at`, whose tree is `tree`. */
const targetAtOf = (
  at: SnapshotId,
  tree: StructuralTree,
  ref: AriaRef | undefined
): TargetAt | undefined => {
  const place = targetPlace(tree, ref);
  return place && { at, place };
};

/** A target in its tree, named; null when the tree does not know it. */
const namedTarget = (tree: StructuralTree, ref: AriaRef | undefined) => {
  const node = ref && tree.getNode(ref);
  return node ? labelNear(tree, node) : null;
};

/** An entry's target in words: its label, or else its selector's words,
 * or else, for a press no click followed, the words of the nearest pressed
 * element the page gave a role. */
function targetWords(
  named: NamedElement | null,
  report: InteractionReport
): { targetElement?: string } {
  const words = named
    ? wordsOf(named)
    : (selectorWords(report.selector, report.locator) ??
      pressedWords(report.pressed));
  return words ? { targetElement: words } : {};
}

/** The rows of a Change Tree as an entry tells them, and their elements. */
type Rows = {
  readonly changes: FoundRow["row"][];
  readonly rows: FoundRow["element"][];
  /** Its elements may not be under their first refs, or a re-created one
   * may show as removed and added: it could not be worked out in full. */
  readonly otherRefs: boolean;
  /** Its rows could not be named: it has none, though it has changes. */
  readonly unlisted: boolean;
  /** The Recorder's own error that left it short of `otherRefs`, if one
   * did. */
  readonly detail?: string;
};

/** An entry's `changesNotListed`, from the rows of its Change Tree. */
const notListed = ({ unlisted }: Rows) =>
  unlisted ? { changesNotListed: true as const } : {};

/** A change of its own as its entry tells it, from the rows of its Change
 * Tree: incomplete when they are not under its elements' first refs. */
const ownChange = (
  id: EntryId,
  timestamp: number,
  told: Rows,
  discarded?: true
) => ({
  kind: "change" as const,
  id,
  timestamp,
  changes: told.changes,
  ...(discarded ? { discarded } : {}),
  ...incompleteOf(told.otherRefs ? ["changeTree"] : []),
  ...notListed(told),
});

/** The ref the Visit's latest snapshot gives an element known by its first
 * ref: none once the page has left the Visit, whose refs name nothing in
 * the document it has now, none core made up, which name no element of
 * the page, and none when that snapshot could not be kept. */
function refNow(
  visit: Visit,
  first: string | null | undefined,
  left: boolean
): ElementLookup | null {
  const latest = comparable(visit.snapshots.at(-1));
  if (left || !first || !latest) return null;
  const now = [...latest.firstRefs].find(([, kept]) => kept === first)?.[0];
  return now && !isSyntheticRef(now) ? { by: "ref", ref: now } : null;
}

/** How the page is asked for an entry's target: by the ref the Visit's
 * latest snapshot gives it while the page is still on the Visit, or else
 * by its recorded selector; by the selector first when the ref is an
 * ancestor's, which would light more than the element. */
function targetLookupOf(
  visit: Visit,
  { entry, byAncestor }: Entry,
  left: boolean
): ElementLookup | null {
  if (entry.kind !== "interaction") return null;
  const { targetRef, targetSelector } = entry.interaction;
  const bySelector: ElementLookup | null = targetSelector
    ? { by: "selector", selector: targetSelector }
    : null;
  return byAncestor
    ? (bySelector ?? refNow(visit, targetRef, left))
    : (refNow(visit, targetRef, left) ?? bySelector);
}

/** How the page is asked for the element a row names: by the ref the
 * Visit's latest snapshot gives it, or else, and always once the page has
 * left the Visit, by the selector of its label. */
function lookupOf(
  visit: Visit,
  element: NamedElement | null | undefined,
  left: boolean
): ElementLookup | null {
  if (!element) return null;
  return (
    refNow(visit, element.ref, left) ?? {
      by: "selector",
      selector: element.selector,
    }
  );
}

/** Whether a read taken at the address `read` is of the document a page at
 * `page` shows: a change of the address's query or hash alone keeps the
 * document, as it keeps the Visit. */
export const sameDocument = (page: string, read: string) =>
  !startsNewVisit(page, read);

/** The reports of an input whose press can move the focus before the gate
 * holds it. */
const PRESSED = new Set(["click", "check", "uncheck"]);

/** Whether an Interaction's "before" was read after its press, as a held
 * click's is: the press reaches the page before the gate holds the click.
 * Not one known from its report alone, nor a click that reached its page
 * untouched and starts from a read taken before it. */
const readAfterItsPress = (interaction: RecordedInteraction) =>
  !interaction.beforeFromReport && !interaction.startsBeforeItsPress;

/** Whether an Interaction is a press no click followed whose "before" is
 * not known to be read before the press: it may show what the press did, so
 * what the press changed cannot be told, and that it changed nothing is no
 * reason to leave it out (#1537). */
const unmeasuredPress = (interaction: RecordedInteraction) =>
  interaction.report.pressed !== undefined && readAfterItsPress(interaction);

/** The error that kept typing's latest revision from being read, as an
 * entry is measured with it. */
const textLostOf = ({ textLost }: RecordedInteraction) =>
  textLost === undefined ? {} : { textLost };

const sameReport = (one: InteractionReport, other: InteractionReport) =>
  one === other || JSON.stringify(one) === JSON.stringify(other);

/** Whether an Interaction tells what its entry was last measured with: the
 * same report, and the same error that kept its latest text from being
 * read, if one did. */
const reportsAsMeasured = (
  last: Pick<NonNullable<Written["measured"]>, "report" | "textLost">,
  interaction: RecordedInteraction
) =>
  sameReport(last.report, interaction.report) &&
  last.textLost === interaction.textLost;

/** The place of a snapshot among a Visit's; negative when it is not there. */
const placeIn = (visit: Visit, snapshot: SnapshotId | null) =>
  visit.snapshots.findIndex((kept) => kept.snapshot.id === snapshot);

/**
 * The timeline of one recording: Visits, snapshots and Interactions in, the
 * Visits with their entries out, as they are produced, and the Recording
 * Package at the end. Visits and the identity of an element across snapshots
 * are core's observation session's; the Change Trees are core's.
 *
 * A Visit's starting picture is the snapshot just before its first
 * Interaction, or its last one when it has none: what the page rendered
 * before is no change. From there on, what
 * changed between a snapshot and the next is an Interaction's when the two
 * are its "before" and its "after", and a change of its own otherwise. An
 * Interaction's entry is produced when the Interaction is added. A change of
 * its own is produced with the next Interaction, or when the package is
 * made: until then a later Interaction may still claim it. What changed
 * while the recorder was paused is left out: after a pause, the snapshot
 * where recording resumes is the point to compare from.
 *
 * Additions are taken one at a time, in the order they happened: wait for
 * one before adding the next.
 */
export class Timeline {
  /** SPIKE (recorder Page Objects): the project's Page Objects as read
   * beside this recording's reads; without it, nothing here differs. */
  constructor(private readonly pageObjects?: PageObjectsLog) {}

  /** SPIKE: the read's text, focus aside, worked out once. */
  private readonly unfocused = new WeakMap<Kept, string>();
  /** SPIKE: the read that stands for each read, once one is found. */
  private readonly standsFor = new Map<SnapshotId, SnapshotId>();

  private unfocusedOf(read: Kept) {
    let text = this.unfocused.get(read);
    if (text === undefined)
      this.unfocused.set(read, (text = focusAside(read.snapshot.tree)));
    return text;
  }

  /**
   * SPIKE: the Recorder's read whose Page Objects stand for the page at the
   * read at `index` of `visit`: that read's own, or those of the nearest
   * read around it that shows the same page, the focus aside. A read taken
   * while a click is held is often overtaken by the click, and the read
   * before it shows the same page.
   */
  private pageObjectsNear(visit: Visit, index: number): SnapshotId | undefined {
    const log = this.pageObjects;
    const at = visit.snapshots[index];
    if (!log || !at) return undefined;
    const known = this.standsFor.get(at.snapshot.id);
    if (known) return known;
    const found = (() => {
      if (log.at(at.snapshot.id)) return at.snapshot.id;
      if (!isKept(at)) return undefined;
      const same = this.unfocusedOf(at);
      for (const step of [-1, 1])
        for (let near = index + step; ; near += step) {
          const read = visit.snapshots[near];
          if (!read || !isKept(read) || this.unfocusedOf(read) !== same) break;
          if (log.at(read.snapshot.id)) return read.snapshot.id;
        }
      return undefined;
    })();
    if (found) this.standsFor.set(at.snapshot.id, found);
    return found;
  }

  /**
   * SPIKE: how the Page Objects changed with an entry, in the notation of a
   * Page Object Tool's `changes`: "" for nothing, null when it is not
   * known, and undefined when the recording has no Page Objects, the entry
   * is between no two reads of its Visit, or the Session is still asked.
   */
  private pageObjectChanges(visit: Visit, span: Span | undefined) {
    const log = this.pageObjects;
    if (!log?.any() || !span) return undefined;
    const from = this.pageObjectsNear(visit, placeIn(visit, span.from));
    const to = this.pageObjectsNear(visit, placeIn(visit, span.to));
    if (!from || !to)
      return this.pageObjects!.pending(span.to) ? undefined : null;
    return log.changes(from, to);
  }

  /** SPIKE: the Page Object Tree where a Visit starts, cut short. */
  private pageObjectsAtStart(visit: Visit): string | undefined {
    const at = this.pageObjectsNear(
      visit,
      visit.start ?? visit.snapshots.length - 1
    );
    const read = at && this.pageObjects!.at(at);
    return read ? shortTree(read.tree) : undefined;
  }

  /** SPIKE: tells the entries again, as a read or a comparison arrived. */
  retell(): void {
    if (this.pageObjects?.any()) this.tell();
  }

  // One factory for the recording, so that the refs core makes up for nodes
  // the browser gave none never collide across trees.
  private readonly refs = new SyntheticAriaRefFactory();
  private latestAt = 0;
  private readonly session = new StructuralObservationSession({
    clock: { now: () => this.latestAt },
  });
  private readonly all: Visit[] = [];
  /** The Visit each page is in. */
  private readonly current = new Map<string, Visit>();
  private interactions = 0;
  private changes = 0;
  private gaps = 0;
  /** The Recording Gaps noticed before any Visit: they join the first Visit
   * that comes. */
  private unplaced: (NoticedGap & { readonly at: number })[] = [];
  /** Every Interaction taken in, in order, for the trace's sake: whether it
   * left its Visit says whether its "after" is a picture of the same one. */
  private readonly recorded: (Waiting & {
    /** Its "after" when that is a snapshot of the Visit it started in; null
     * when it has none, or left its Visit. */
    readonly afterInVisit: SnapshotId | null;
  })[] = [];
  /** When each snapshot was read. No snapshot was read at no time. */
  private readonly readAt = new Map<SnapshotId | null, number>();
  private told: readonly RecordedVisit[] = [];
  /** The entries added under a key, by their key. */
  private readonly byKey = new Map<string, Written>();
  /** The read before a click whose press moved the focus, by its id: the
   * page as it stood just before the press, the focus where it was. */
  private readonly beforePress = new Map<SnapshotId, StructuralTree>();
  /** The Interaction whose "after" each read is, as last written. */
  private readonly endingAt = new Map<
    SnapshotId,
    { readonly written: Written; readonly interaction: RecordedInteraction }
  >();
  /** The rows of each Change Tree, named once as it is made: the page
   * before it, and the indexes its labels are worked out with, are needed
   * only then. */
  private readonly named = new WeakMap<StructuralTree, Rows>();

  /**
   * The Visits with the entries produced so far, as plain data. It is the
   * same list until a Visit or an entry is added.
   */
  visits(): readonly RecordedVisit[] {
    return this.told;
  }

  private tell() {
    this.told = this.all.map((visit) => ({
      visitId: visit.id,
      url: visit.url,
      cause: visit.cause,
      ...(visit.inputsNotRecorded ? { inputsNotRecorded: true as const } : {}),
      ...this.startingPageObjects(visit),
      entries: visit.entries.map((kept) => this.withPageObjects(visit, kept)),
    }));
  }

  /** SPIKE: a Visit's Page Object Tree at its start, when it was read. */
  private startingPageObjects(visit: Visit) {
    const pageObjects = this.pageObjectsAtStart(visit);
    return pageObjects === undefined ? {} : { pageObjects };
  }

  /** SPIKE: an entry as it is told, with how the Page Objects changed. */
  private withPageObjects(visit: Visit, { entry, span, targetAt }: Entry) {
    if (entry.kind === "gap" || entry.discarded) return entry;
    const pageObjectChanges = this.pageObjectChanges(visit, span);
    const pageObjectTarget = this.pageObjectTarget(visit, targetAt);
    return {
      ...entry,
      ...(pageObjectChanges === undefined ? {} : { pageObjectChanges }),
      ...(pageObjectTarget === undefined ? {} : { pageObjectTarget }),
    };
  }

  /**
   * SPIKE: who holds an entry's target: a Page Object member, a Page Object
   * Root, or nobody, in the Session's words. Null when it is not known, as
   * when the Session's read does not show the page the Recorder's does, and
   * undefined when the recording has no Page Objects, the entry has no
   * target, or the Session is still asked.
   */
  private pageObjectTarget(visit: Visit, targetAt: TargetAt | undefined) {
    const log = this.pageObjects;
    if (!log?.any() || !targetAt) return undefined;
    const near = this.pageObjectsNear(visit, placeIn(visit, targetAt.at));
    const targets = near && log.at(near)?.targets;
    if (!targets) return log.pending(targetAt.at) ? undefined : null;
    return pageObjectTargetAt(targets, targetAt.place);
  }

  async add(addition: TimelineAddition): Promise<void> {
    switch (addition.kind) {
      case "visit":
        return this.startVisit(addition);
      case "snapshot":
        return this.keepRead(addition);
      case "unread":
        return this.keepUnread(addition.snapshot);
      case "interaction":
        return this.addInteraction(addition);
      case "gap":
        return this.addGap(addition);
      case "gapNoticed":
        return this.noticeGap(addition);
      case "elsewhere": {
        const left = this.current.get(addition.page);
        // Continue starts its Visit there, as the address says.
        if (left && startsNewVisit(left.url, addition.url))
          this.current.delete(addition.page);
        return;
      }
      case "inputsNotRecorded":
        return this.markInputsNotRecorded(addition.page);
      case "text":
        return this.retext(addition.key, addition.report);
      case "textLost":
        return this.markTextLost(addition.key, addition.detail);
      case "discard":
      case "restore":
        return this.decide(addition.entry, addition.kind === "discard");
    }
  }

  /** A read that could not be kept, in the Visit of the document it is of:
   * it holds its place, as `Lost` says. */
  private keepUnread(snapshot: Omit<PageSnapshot, "tree" | "at">) {
    this.visitOf(snapshot)?.snapshots.push({
      snapshot: { id: snapshot.id },
      resumes: false,
      lost: true,
    });
  }

  /** A document of the Visit a page is in broke Playwright's reports: the
   * Visit says so, once. */
  private markInputsNotRecorded(page: PageId) {
    const visit = this.current.get(page);
    if (!visit || visit.inputsNotRecorded) return;
    visit.inputsNotRecorded = true;
    this.tell();
  }

  /** A Visit starts, when core takes it for one. */
  private startVisit(addition: Extract<TimelineAddition, { kind: "visit" }>) {
    const registered = this.session.recordNavigation({
      pageId: PageIdSchema.parse(addition.page),
      url: addition.url,
      cause: addition.cause,
    });
    if (registered.kind !== "visit-started") return;
    const visit: Visit = {
      id: registered.visit.id,
      page: addition.page,
      url: addition.url,
      cause: addition.cause,
      snapshots: [],
      waiting: [],
      entries: [],
      through: 0,
      start: null,
      firstRefs: new Map(),
    };
    this.all.push(visit);
    this.current.set(addition.page, visit);
    for (const gap of this.unplaced) this.writeGap(visit, gap.at, gap);
    this.unplaced = [];
    this.tell();
  }

  /** The Visit of the document a read is of: the latest Visit of its page
   * at the address it was read at. */
  private visitOf({ page, url }: { page: PageId; url: string }) {
    return this.all.findLast(
      (started) => started.page === page && sameDocument(started.url, url)
    );
  }

  /** A read of a page, kept in the Visit of the document it is of. */
  private async keepRead(
    addition: Extract<TimelineAddition, { kind: "snapshot" }>
  ) {
    this.readAt.set(addition.snapshot.id, addition.snapshot.at);
    // A read of a document the page has left, as one a navigation overtook,
    // is of the Visit it left, never of where the page went, so that what
    // starts from it is kept there; one of the blank page is of no Visit.
    // A document is known by its address alone: a read the page left, came
    // back to its address and left again during is taken for the later Visit.
    const visit = this.visitOf(addition.snapshot);
    if (!visit) return;
    const resumes = addition.resumes === true;
    if (resumes) delete visit.lastClick; // A click while paused may have continued the gesture without being recorded.
    // Recording resumed at a read that could not be kept, and no read was
    // kept since: whether the page is still at the document it was at
    // before the pause is not known, as when it loaded again while paused.
    // Its elements are named afresh from here, by the refs the page gives
    // now, as nothing is compared across that read either.
    const unreadSince = visit.snapshots.slice(
      visit.snapshots.findLastIndex(isKept) + 1
    );
    if (unreadSince.some((read) => read.resumes)) visit.firstRefs.clear();
    visit.snapshots.push(
      await this.keep(visit, addition.snapshot).then(
        (read): Kept => ({ ...read, resumes }),
        // It holds its place, as `Lost` says. Of a read its record of the
        // elements refuses, core's session still has the observation, which
        // it takes before that record sees it: the record skips it, and
        // matches the next read with the last one it took.
        (error): Lost => ({
          snapshot: { id: addition.snapshot.id, at: addition.snapshot.at },
          resumes,
          lost: true,
          detail: reasonOf(error),
        })
      )
    );
  }

  /** An Interaction or a Recorded Assertion: a new one waits in the Visit
   * it started in, and everything up to it is produced. A keyed update or
   * a later report of the same click gesture replaces the entry it belongs
   * to. */
  private async addInteraction(
    addition: Extract<TimelineAddition, { kind: "interaction" }>
  ) {
    const { interaction, key } = addition;
    const added = key === undefined ? undefined : this.byKey.get(key);
    if (added) return this.replace(added, interaction);
    // The Visit it started in: one that leaves the page has its "after" in
    // the next Visit.
    const visit = this.all.find((started) =>
      started.snapshots.some((kept) => kept.snapshot.id === interaction.before)
    );
    if (!visit) return;
    const previous = visit.lastClick;
    delete visit.lastClick;
    if (previous && continuesClick(previous.measured?.report, interaction)) {
      visit.lastClick = previous;
      return this.replace(previous, {
        ...previous.first,
        report: interaction.report,
        after: interaction.after,
      });
    }
    if (
      interaction.report.pressed &&
      !unmeasuredPress(interaction) &&
      !(await this.acted(visit, interaction))
    )
      return;
    const start = placeIn(visit, interaction.before);
    if (visit.start === null) {
      visit.start = start;
      visit.through = start;
    }
    const recorded: Waiting = {
      ...interaction,
      id: `interaction_${++this.interactions}` as EntryId,
      ...(key === undefined ? {} : { key }),
    };
    visit.waiting.push(recorded);
    this.recorded.push({
      ...recorded,
      afterInVisit:
        placeIn(visit, interaction.after) >= 0 ? interaction.after : null,
    });
    this.markWhereItLed(visit, interaction);
    // Everything up to it is settled now: what changed before it, and what
    // it changed.
    await this.produce(visit, start);
  }

  /** A Recording Gap, after the entries of its Visit: the lifecycle adds
   * it in the order of the inputs, so every Interaction before it has its
   * entry already, and what the page changed by itself up to the read
   * before it is produced first. */
  private async addGap({
    page,
    before,
    at,
    missed,
  }: Extract<TimelineAddition, { kind: "gap" }>) {
    const visit = before
      ? this.all.find((started) => placeIn(started, before) >= 0)
      : // With no moment known, it is in the page's latest Visit.
        this.visitAt(page, at ?? Infinity);
    if (!visit) return;
    if (before && visit.start !== null)
      await this.produce(visit, placeIn(visit, before));
    this.writeGap(visit, at ?? this.lastMoment(visit), {
      ...(missed ? { missed } : {}),
    });
    this.tell();
  }

  /** The latest moment the timeline knows, and not before the last entry
   * listed in `visit`: the moment of a gap that is put after it. */
  private lastMoment(visit: Visit) {
    const last = visit.entries.at(-1)?.entry.timestamp ?? 0;
    return Math.max(this.latestAt, last);
  }

  /** The Visit of a page an input at `at` happened in: its latest, but for
   * those whose first read came after it. One with no read yet is taken. */
  private visitAt(page: PageId, at: number) {
    return this.all.findLast((started) => {
      const firstAt = started.snapshots.find(
        ({ snapshot }) => snapshot.at !== undefined
      )?.snapshot.at;
      return started.page === page && !(firstAt !== undefined && firstAt > at);
    });
  }

  /** A Recording Gap with no known place: after the last entry listed in
   * the Visit of the open page, when the problem is noticed, or of the last
   * Visit when no page with a Visit is open. Its moment is the latest the
   * timeline knows, so that it is not before the entry it follows. */
  private noticeGap({
    page,
    ...gap
  }: Extract<TimelineAddition, { kind: "gapNoticed" }>) {
    const visit =
      (page === null ? undefined : this.current.get(page)) ?? this.all.at(-1);
    if (!visit) {
      this.unplaced.push({ ...gap, at: this.latestAt });
      return;
    }
    this.writeGap(visit, this.lastMoment(visit), gap);
    this.tell();
  }

  private writeGap(
    visit: Visit,
    at: number,
    { missed, detail }: Partial<NoticedGap>
  ) {
    visit.entries.push({
      entry: {
        kind: "gap",
        id: `gap_${++this.gaps}` as EntryId,
        timestamp: at,
      },
      change: null,
      rows: [],
      ...(missed ? { missed } : {}),
      ...(detail === undefined ? {} : { detail }),
    });
  }

  /**
   * Whether the page acted on a press no click followed (#1529), which is
   * recorded only then: it went to another document, or more changed from
   * the read before the press to the one after it than where the focus is.
   * What changed then, if anything, is a change of its own, as with no
   * press. A press it cannot be told of is kept.
   */
  private async acted(
    visit: Visit,
    press: RecordedInteraction
  ): Promise<boolean> {
    const from = comparable(visit.snapshots[placeIn(visit, press.before)]);
    // An "after" in the next Visit is none of this one's.
    const to = comparable(visit.snapshots[placeIn(visit, press.after)]);
    if (!from || !to) return true;
    return this.change(from, to).then(
      (change) => !focusOnly(change),
      () => true
    );
  }

  /** A keyed update or click continuation keeps its entry and is measured
   * again through the latest report's "after". */
  private async replace(written: Written, interaction: RecordedInteraction) {
    const { visit } = written;
    const index = visit.entries.findIndex(
      ({ entry }) => entry.id === written.id
    );
    // Stryker disable next-line ConditionalExpression: an entry once written stays; the check is for the type
    if (index < 0) return;
    const last = written.measured;
    const keptAt = (snapshot: SnapshotId | null) =>
      comparable(visit.snapshots[placeIn(visit, snapshot)]) !== undefined;
    // A fill keeps its last readable end if a later update has nothing to
    // measure. A click continuation ends at the final click, as a single
    // combined report would, including when that click leaves the Visit.
    const after =
      !interaction.report.heldClick &&
      !keptAt(interaction.after) &&
      last &&
      keptAt(last.after)
        ? last.after
        : interaction.after;
    const end = placeIn(visit, after);
    this.markWhereItLed(visit, interaction);
    // The trace holds the page of its latest read in its Visit, also of
    // one that could not be kept, whatever else of it is new.
    const inVisit = (snapshot: SnapshotId | null) =>
      placeIn(visit, snapshot) >= 0;
    const traced = inVisit(interaction.after) ? interaction.after : after;
    const place = this.recorded.findIndex((one) => one.id === written.id);
    this.recorded[place] = {
      ...this.recorded[place]!,
      after: traced,
      afterInVisit: inVisit(traced) ? traced : null,
    };
    const sameAfter = last?.after === after;
    // Nothing new, as a fill's final write after its last update: the list
    // stays the one told.
    if (sameAfter && reportsAsMeasured(last!, interaction)) return;
    // A new text alone, as with each key, is not measured again.
    const measured = sameAfter
      ? last!.as
      : await this.measure(written, visit.snapshots[end]);
    written.measured = {
      after,
      as: measured,
      report: interaction.report,
      ...textLostOf(interaction),
    };
    if (after) this.endingAt.set(after, { written, interaction });
    visit.entries[index] = this.entryOf(
      written,
      interaction,
      measured,
      visit.entries[index]!.entry.discarded
    );
    // Where the entries stand is worked out again from where they stood
    // before it: an "after" on another Visit leaves them there. An entry
    // written after it keeps them where they are.
    visit.through =
      index === visit.entries.length - 1
        ? Math.max(written.throughAtStart, end)
        : Math.max(visit.through, end);
    this.tell();
  }

  /** Replaces only the text of an entry added under a key. A key no entry
   * was added under is left alone. */
  private retext(key: string, report: InteractionReport) {
    const written = this.byKey.get(key);
    if (!written) return;
    const { visit } = written;
    const index = visit.entries.findIndex(
      ({ entry }) => entry.id === written.id
    );
    const kept = visit.entries[index];
    // Stryker disable next-line ConditionalExpression: an entry added under a key is an Interaction's; the check is for the type
    if (kept?.entry.kind !== "interaction") return;
    // The revision holds the whole text: none of its keys is missing now.
    this.restate(written, report);
    const { incomplete = [], ...entry } = kept.entry;
    visit.entries[index] = {
      ...without(kept, "detail"),
      ...detailOf(
        written.first.report.detail,
        written.measured?.as.detail,
        kept.change ? this.rowsOf(kept.change).detail : undefined,
        written.unread
      ),
      entry: {
        ...entry,
        interaction: interactionDetails(
          written.id,
          report,
          written.target ?? null
        ),
        ...incompleteOf(incomplete.filter((part) => part !== "text")),
      },
    };
    this.tell();
  }

  /** Marks the text of an entry added under a key as maybe missing its
   * latest keys, for the Recorder's error `detail`. A key no entry was
   * added under is left alone. */
  private markTextLost(key: string, detail: string) {
    const written = this.byKey.get(key);
    if (!written) return;
    const { visit } = written;
    const index = visit.entries.findIndex(
      ({ entry }) => entry.id === written.id
    );
    const kept = visit.entries[index];
    // Stryker disable next-line ConditionalExpression: an entry added under a key is an Interaction's; the check is for the type
    if (kept?.entry.kind !== "interaction") return;
    this.restate(
      written,
      // Stryker disable next-line OptionalChaining: an entry added under a key is measured as it is written; the check is for the type
      written.measured?.report ?? written.first.report,
      detail
    );
    visit.entries[index] = {
      ...kept,
      entry: {
        ...kept.entry,
        ...incompleteOf([...(kept.entry.incomplete ?? []), "text"]),
      },
      detail,
    };
    this.tell();
  }

  /** Restates an entry's report and whether its text may lack its latest
   * keys where it is measured again from: what it was last measured with,
   * and the record of the read it ends at, so that a later measure
   * (`pressedAfter`) writes it as it stands now. */
  private restate(
    written: Written,
    report: InteractionReport,
    textLost?: string
  ) {
    const lost = textLost === undefined ? {} : { textLost };
    const last = written.measured;
    if (!last) return;
    written.measured = { ...without(last, "textLost"), report, ...lost };
    const ended =
      last.after === null ? undefined : this.endingAt.get(last.after);
    if (ended?.written === written)
      this.endingAt.set(last.after!, {
        written,
        interaction: {
          ...without(ended.interaction, "textLost"),
          report,
          ...lost,
        },
      });
  }

  /** Leaves an entry out of the recording, or puts it back. One this
   * timeline does not have is left alone. */
  private decide(id: EntryId, discarded: boolean) {
    for (const visit of this.all) {
      const place = visit.entries.findIndex(({ entry }) => entry.id === id);
      if (place < 0) continue;
      const kept = visit.entries[place]!;
      const { discarded: was, ...entry } = kept.entry;
      if ((was === true) === discarded) return;
      visit.entries[place] = {
        ...kept,
        entry: discarded ? { ...entry, discarded: true } : entry,
      };
      this.tell();
      return;
    }
  }

  /**
   * Where an element of an entry is now, for the highlight: with no `row`,
   * its target, with `row` the element that row of its changes names; each
   * by the ref the page's latest snapshot gives it, so that exactly that
   * element lights up. When that snapshot no longer lists it, a target is
   * found by the selector Playwright recorded, a row's element by the
   * selector of its label: every element either matches lights up. Only a
   * ref the browser gave can name an element of the page: core makes up
   * refs for the nodes the browser gave none. An entry of a Visit its page
   * has left is found by those selectors, as no ref of that Visit names an
   * element of the page's new document. Null for a target with neither,
   * and a row the entry does not have or whose element is named by nothing.
   */
  liveTarget(
    entry: EntryId,
    row?: number
  ): { readonly page: PageId; readonly find: ElementLookup } | null {
    for (const visit of this.all) {
      const found = visit.entries.find((one) => one.entry.id === entry);
      if (!found) continue;
      const left = this.current.get(visit.page) !== visit;
      const find =
        row === undefined
          ? targetLookupOf(visit, found, left)
          : lookupOf(visit, found.rows[row], left);
      return find && { page: visit.page, find };
    }
    return null;
  }

  private async keep(
    visit: Visit,
    snapshot: PageSnapshot
  ): Promise<Omit<Kept, "resumes">> {
    // Stryker disable next-line MethodExpression: equivalent, since the clock only gives core's own timeline the time of a navigation, which the timeline never reads back
    this.latestAt = Math.max(this.latestAt, snapshot.at);
    const pageId = PageIdSchema.parse(snapshot.page);
    const tree = StructuralTree.fromAriaSnapshotYaml(snapshot.tree, this.refs);
    const observation = this.session.recordObservation({
      // Stryker disable next-line StringLiteral: equivalent, since core never reads an observation's kind
      kind: "observation",
      pageId,
      tree: { resolve: () => Promise.resolve(tree) },
    });
    // Core says which element of this snapshot is which element of the
    // earlier ones; the package names each by the first ref it had.
    const firstRefs = await this.session.readIdentityLedger(
      pageId,
      (ledger) => {
        const now = new Map<SnapshotRef, FirstRef>();
        /** The element of this snapshot each first ref names: one only. */
        const holder = new Map<FirstRef, SnapshotRef>();
        // Oldest first: a ref comes before every ref that later stood for
        // the same element, so the element that first had it claims it
        // first.
        for (const [ref, first] of visit.firstRefs) {
          // The ledger stands at this snapshot: a ref it resolves is under a
          // ref this tree has.
          const resolved = ledger.resolve(ref);
          // Stryker disable next-line ConditionalExpression: "false" is equivalent, since a ref that is not resolved has no current ref: what is kept under none is never read, and it holds no first ref against another
          if (resolved.status !== "resolved") continue;
          const current = snapshotRef(resolved.currentRef);
          // Core once took two refs for one element, as when the page
          // re-created it, and now has both in one snapshot: two elements.
          // The one that claimed the first ref keeps it; the other is left
          // to its own ref, below, from here on.
          if ((holder.get(first) ?? current) !== current) continue;
          holder.set(first, current);
          now.set(current, first);
        }
        for (const ref of tree.getAllRefs().map(snapshotRef)) {
          if (!now.has(ref)) now.set(ref, firstRef(ref));
          visit.firstRefs.set(ref, now.get(ref)!);
        }
        return now;
      }
    );
    return {
      snapshot,
      observation,
      tree,
      firstRefs,
    };
  }

  /** A read that could not be kept, and the Visit it is of: an Interaction
   * that left its page ends at a read of the next Visit. */
  private lostAt(snapshot: SnapshotId | null) {
    for (const visit of this.all) {
      const read = visit.snapshots[placeIn(visit, snapshot)];
      if (read?.lost) return { visit, read };
    }
    return undefined;
  }

  /** The reads that could not be kept and that leave an Interaction's entry
   * short: the one it starts at, the one it picked its element in, and the
   * one it ends at in its own Visit. */
  private unreadOf(
    visit: Visit,
    { before, after, targetRead }: RecordedInteraction
  ) {
    const end = this.lostAt(after);
    return {
      start: this.lostAt(before)?.read,
      picked: this.lostAt(targetRead ?? null)?.read,
      end: end?.visit === visit ? end.read : undefined,
    };
  }

  /**
   * The parts of an Interaction's entry that a read it starts at, ends at
   * or picked its element in, and that could not be kept, leaves it short
   * of: with no "before", its target is known by its selector only and it
   * has no Change Tree; with no "after", its Change Tree is missing, or
   * stops at the last read before that.
   */
  private unreadParts(
    visit: Visit,
    interaction: RecordedInteraction
  ): EntryPart[] {
    const { start, picked, end } = this.unreadOf(visit, interaction);
    return [
      ...(start || picked ? (["targetRef"] as const) : []),
      ...(start || end ? (["changeTree"] as const) : []),
    ];
  }

  /** The Recorder's own error that cost an Interaction's entry a read it
   * is short of (`unreadParts`), if one did. */
  private unreadDetail(visit: Visit, interaction: RecordedInteraction) {
    const { start, picked, end } = this.unreadOf(visit, interaction);
    return start?.detail ?? picked?.detail ?? end?.detail;
  }

  /** Marks the Visit an Interaction led to when the page could not be
   * read there at first. */
  private markWhereItLed(visit: Visit, { after }: RecordedInteraction) {
    const led = this.lostAt(after)?.visit;
    if (led && led !== visit) led.ledToUnread = true;
  }

  /**
   * A tree with each element under its first ref, and no ref twice: one ref
   * names one element in a tree. A tree of what changed between two
   * snapshots can hold an element that stood under another's first ref in
   * the earlier one beside that other, as when the page re-created an
   * element and the original is back. The element that first had the ref
   * keeps it there, and the other is written under its own, or under a new
   * one when another element of the tree has its own as a first ref, as
   * when the page re-created it in turn. How each node of a Change Tree
   * stood before goes with it, under its new ref.
   *
   * `given` holds the ref each element of a tree renamed earlier through it
   * was given, by its own ref, and gets this tree's. An element that tree
   * had keeps the ref it was given there: the page before a change names a
   * removed element under its ref in the Change Tree, which can differ from
   * the one it would hold among that page's elements alone.
   */
  private underFirstRefs(
    tree: StructuralTree,
    firstRefs: ReadonlyMap<SnapshotRef, FirstRef>,
    given = new Map<SnapshotRef, AriaRef>()
  ): StructuralTree {
    // A ref no earlier snapshot of the Visit had is the element's first.
    const first = (ref: SnapshotRef) => firstRefs.get(ref) ?? firstRef(ref);
    const owns = tree.getAllRefs().map(snapshotRef);
    // The first to claim a ref holds it, unless the element whose own ref it
    // is comes after: that one first had it, and takes it.
    const holder = new Map<FirstRef, SnapshotRef>();
    for (const ref of owns)
      if (!holder.has(first(ref)) || isFirst(ref, first(ref)))
        holder.set(first(ref), ref);
    // The refs this tree's elements keep from the earlier tree: another
    // element of this tree cannot have one too. Core keeps the later ref of
    // an element matched under two, so the page before can hold an element
    // the earlier tree had under another ref.
    const kept = new Set(owns.flatMap((own) => given.get(own) ?? []));
    const beforeByRef = new Map<AriaRef, StructuralNode>();
    const rename = (node: StructuralNode): StructuralNode => {
      const own = snapshotRef(node.ref);
      // One that does not hold its first ref keeps its own from here on.
      const chosen =
        holder.get(first(own)) === own ? first(own) : firstRef(own);
      const free = !kept.has(chosen) && (holder.get(chosen) ?? own) === own;
      const ref = given.get(own) ?? (free ? chosen : this.refs.create());
      given.set(own, ref);
      const before = tree.getBeforeNode(node.ref);
      // Stryker disable next-line ConditionalExpression: equivalent, since core reads a node recorded as null and one not recorded alike
      if (before) beforeByRef.set(ref, before);
      return node.copy({
        ref,
        children: node.children.map((child) =>
          typeof child === "string" ? child : rename(child)
        ),
      });
    };
    const root = rename(tree.root);
    return new StructuralTree(root, this.refs, {
      beforeByRef,
      beforeByAfterRef: new Map(),
      ambiguousBeforeRefs: new Set(),
    });
  }

  /** What changed on the page from one kept snapshot to a later one. Each
   * may stand as `fromTree` and `toTree` say instead, under its own refs. */
  private change(
    from: Kept,
    to: Kept,
    fromTree = from.tree,
    toTree = to.tree
  ): Promise<StructuralTree> {
    return this.reconciled(
      from,
      fromTree,
      toTree,
      new Map([...from.firstRefs, ...to.firstRefs])
    );
  }

  /**
   * What changed on `from`'s page from one tree to another, under the
   * elements' first refs, with its rows: a removed element is named by its
   * place in the page before it, built only to name one.
   *
   * It is worked out in three stages, and each has a fallback, so that a
   * page shape a stage does not know costs a step some detail and not the
   * recording; https://github.com/ayme-labs/ayme/issues/1517 is to leave
   * the fallbacks nothing to catch. It fails only when core can compare the
   * two trees in neither way.
   */
  private async reconciled(
    from: Kept,
    fromTree: StructuralTree,
    toTree: StructuralTree,
    firstRefs: ReadonlyMap<SnapshotRef, FirstRef>
  ): Promise<StructuralTree> {
    // The first error that left it short of exact, for its entry's
    // `detail`; none while it is exact.
    let broke: string | undefined;
    const change = await this.session
      .readIdentityLedger(from.observation.pageId, (ledger) =>
        StructuralTree.reconcile(fromTree, toTree, {
          sameIdentity: (beforeRef: AriaRef, afterRef: AriaRef) =>
            ledger.sameIdentity(beforeRef, afterRef),
        })
      )
      .catch((error) => {
        broke = reasonOf(error);
        // Compared again with only an element under one ref in both trees
        // taken for the same one: core never asks about such a pair, and
        // its default answer would take any two that look alike for one.
        // Core's record of the elements is neither read nor written.
        return StructuralTree.reconcile(fromTree, toTree, {
          // Stryker disable next-line ArrowFunction: equivalent, since core takes no answer for "not the same"
          sameIdentity: () => false,
        });
      });
    // A removed element is looked up on the page before by its ref in the
    // Change Tree: both are named under the same refs.
    const given = new Map<SnapshotRef, AriaRef>();
    const renamed = this.renamed(change, firstRefs, given, (error) => {
      broke ??= reasonOf(error);
    });
    // Core's own tree, under the refs the page gave, when it cannot be
    // renamed: the page before is then asked under those refs too.
    const tree = renamed ?? change;
    let found: FoundRow[] | null = null;
    try {
      found = foundRows(tree, () =>
        renamed ? this.underFirstRefs(fromTree, firstRefs, given) : fromTree
      );
    } catch {
      // The tree stays, so the package is the same: only the rows whoever
      // shows the recorder lists are missing.
    }
    this.named.set(tree, {
      changes: found?.map(({ row }) => row) ?? [],
      rows: found?.map(({ element }) => element) ?? [],
      otherRefs: broke !== undefined || !renamed,
      unlisted: !found,
      ...(broke === undefined ? {} : { detail: broke }),
    });
    return tree;
  }

  /** A tree under its elements' first refs (`underFirstRefs`); null when
   * that fails, which `broke` is told, or leaves one ref on two elements,
   * which no reader of a tree expects. */
  private renamed(
    tree: StructuralTree,
    firstRefs: ReadonlyMap<SnapshotRef, FirstRef>,
    given?: Map<SnapshotRef, AriaRef>,
    broke?: (error: unknown) => void
  ): StructuralTree | null {
    try {
      const renamed = this.underFirstRefs(tree, firstRefs, given);
      if (renamed.findDuplicateRef() === null) return renamed;
    } catch (error) {
      // A tree that cannot be renamed is none, like one with a ref twice.
      broke?.(error);
    }
    return null;
  }

  /** What an Interaction changed, or no Change Tree, marked missing, when
   * the two pages cannot be compared at all: it keeps its target. */
  private changeOf(
    change: Promise<StructuralTree>
  ): Promise<Pick<Measured, "change" | "lacks" | "detail">> {
    return change.then(
      (tree) => ({ change: tree }),
      (error) => ({
        change: null,
        lacks: ["changeTree"],
        detail: reasonOf(error),
      })
    );
  }

  /** The rows of a Change Tree as an entry tells them, and their elements,
   * as it was named when it was made. */
  private rowsOf(change: StructuralTree): Rows {
    return this.named.get(change)!;
  }

  /**
   * The read before a held click as the page stood just before its press:
   * the press reaches the page before the gate holds the click, so the read
   * shows the focus it moved. When the element the press focused is the
   * one clicked, or one around it, the focus stands where the read before
   * had it, so that the move is the click's own change. Null when the press
   * moved no focus.
   *
   * A page's first click can leave out the focus its press moved: the page
   * is first read for that click, after the press, and no read shows where
   * the focus was before. Telling it would take the gate noting
   * the focused element at the press, a datum the adapter and the lifecycle
   * would carry.
   */
  private beforeItsPress(
    previous: Kept,
    before: Kept,
    report: InteractionReport
  ): StructuralTree | null {
    if (!PRESSED.has(report.type)) return null;
    const target = locateTarget(before.tree, report);
    const focused = (tree: StructuralTree) => {
      let found: StructuralNode | undefined;
      tree.walk((node) => {
        if (node.state.active) found ??= node;
      });
      return found;
    };
    const now = focused(before.tree);
    if (!target || !now) return null;
    const pressedOn =
      now.ref === target ||
      before.tree.getAncestorsOf(target).some((node) => node.ref === now.ref);
    if (!pressedOn) return null;
    const firstOf = (kept: Kept, ref: AriaRef) =>
      kept.firstRefs.get(snapshotRef(ref));
    const was = focused(previous.tree);
    const wasFirst = was && firstOf(previous, was.ref);
    // It had the focus already: the press moved none.
    if (wasFirst && wasFirst === firstOf(before, now.ref)) return null;
    const rename = (node: StructuralNode): StructuralNode => {
      const active =
        node.ref === now.ref
          ? false
          : wasFirst !== undefined && firstOf(before, node.ref) === wasFirst
            ? true
            : node.state.active;
      // A read writes no focus as none: so does this.
      const state = { ...node.state };
      delete state.active;
      return node.copy({
        state: active ? { ...state, active } : state,
        children: node.children.map((child) =>
          typeof child === "string" ? child : rename(child)
        ),
      });
    };
    return new StructuralTree(rename(before.tree.root), this.refs);
  }

  /**
   * Matches an input's picture with its "before" and its "after", or with
   * its "before" alone while it has no "after", and writes what had changed
   * by the moment of the input as a change of its own, ahead of it. An
   * input whose picture cannot be read so is taken as one the gate held,
   * and its Change Tree as incomplete (`withoutItsPicture`).
   */
  private async pictured(
    visit: Visit,
    interaction: Waiting,
    from: Kept,
    to: Kept | undefined
  ): Promise<{ pictured: Pictured | null; changedBefore: EntryId | null }> {
    const { target, type, selector } = interaction.report;
    const picture =
      target &&
      pictureBefore({
        previous: from.tree,
        ...(to && {
          between: await this.session.readChange(
            from.observation.pageId,
            from.observation,
            to.observation
          ),
        }),
        picture: target.tree,
        selector,
        target: target.ref,
        targetAsBefore: type === "fill" || type === "select",
        refs: this.refs,
      });
    // It is recorded with what it changed up to its "after" only
    // (`withoutItsPicture`).
    if (!picture) return { pictured: null, changedBefore: null };
    const pictured = { picture, tied: new Map<AriaRef, AriaRef>() };
    const before = await this.changedBefore(
      from,
      pictured,
      new Map([...from.firstRefs, ...(to?.firstRefs ?? [])])
    );
    return {
      pictured,
      changedBefore: changedSomething(before)
        ? this.writeChange(visit, interaction.at, before)
        : null,
    };
  }

  /** What had changed from the "before" to the picture. */
  private async changedBefore(
    from: Kept,
    pictured: Pictured,
    firstRefs: ReadonlyMap<SnapshotRef, FirstRef>
  ): Promise<StructuralTree> {
    return this.reconciled(from, from.tree, this.tiedTree(pictured), firstRefs);
  }

  /** The picture's tree, each element tied to a later read under that
   * read's ref. */
  private tiedTree({ picture, tied }: Pictured): StructuralTree {
    if (tied.size === 0) return picture.tree;
    const rename = (node: StructuralNode): StructuralNode =>
      node.copy({
        ref: tied.get(node.ref) ?? node.ref,
        children: node.children.map((child) =>
          typeof child === "string" ? child : rename(child)
        ),
      });
    return new StructuralTree(rename(picture.tree.root), this.refs);
  }

  /**
   * Ties each element of the picture that its "before" has not to the ref
   * the read `to` gives it, as the picture matched with both reads says.
   * The change of its own ahead of the input then names it as the later
   * trees do. It keeps its place and id; its rows can change with what the
   * later read tells, as a group that turns out to be named.
   */
  private async tie(written: Measurable, to: Kept) {
    const { from, pictured, first, visit } = written;
    // Stryker disable next-line OptionalChaining: only an input with a picture is tied; the check is for the type
    const target = first.report.target;
    if (!pictured || !target) return;
    // Every element the "before" lacks is tied already.
    if ([...pictured.picture.fresh].every((ref) => pictured.tied.has(ref)))
      return;
    const later = pictureBefore({
      previous: from.tree,
      between: await this.session.readChange(
        from.observation.pageId,
        from.observation,
        to.observation
      ),
      picture: target.tree,
      selector: first.report.selector,
      target: target.ref,
      targetAsBefore:
        first.report.type === "fill" || first.report.type === "select",
      // Its own refs are only looked at, never kept.
      refs: new SyntheticAriaRefFactory(),
    });
    if (!later) return;
    let tiedNow = false;
    for (const [seen, ref] of pictured.picture.refOf) {
      if (!pictured.picture.fresh.has(ref) || pictured.tied.has(ref)) continue;
      const now = later.refOf.get(seen);
      if (now === undefined || later.fresh.has(now) || !to.tree.getNode(now))
        continue;
      pictured.tied.set(ref, now);
      tiedNow = true;
    }
    if (!tiedNow || !written.changedBefore) return;
    const index = visit.entries.findIndex(
      ({ entry }) => entry.id === written.changedBefore
    );
    const ahead = visit.entries[index]!;
    const before = await this.changedBefore(
      from,
      pictured,
      new Map([...from.firstRefs, ...to.firstRefs])
    );
    const told = this.rowsOf(before);
    const { id, timestamp, discarded } = ahead.entry;
    visit.entries[index] = {
      ...ahead,
      entry: ownChange(id, timestamp, told, discarded),
      change: before,
      rows: told.rows,
    };
  }

  /** An Interaction measured (`measureExactly`), or, whatever breaks
   * there, not measured, so that it stays in the recording each time it is
   * measured: when it is written, and again with each key of its typing. */
  private async measure(
    written: Written,
    to: Kept | Lost | undefined
  ): Promise<Measured> {
    // The page was not read before it: its entry says so (`unreadParts`).
    if (!measurable(written)) return NOTHING_READ_BEFORE;
    // A read after it that could not be kept is no "after" to measure to.
    return this.measureExactly(written, comparable(to)).catch(measuringBroke);
  }

  /**
   * An Interaction's target and what it changed, from its "before", or from
   * its picture, to its "after"; nothing when it has no "after" in its
   * Visit.
   */
  private async measureExactly(
    written: Measurable,
    to: Kept | undefined,
    toTree = to && (this.beforePress.get(to.snapshot.id) ?? to.tree)
  ): Promise<Measured> {
    const { from, pictured } = written;
    if (!pictured) return this.measureHeld(written, to, toTree);
    if (to) await this.tie(written, to);
    const tree = this.tiedTree(pictured);
    const firstRefs = new Map([...from.firstRefs, ...(to?.firstRefs ?? [])]);
    const firstOf = (ref: AriaRef) =>
      firstRefs.get(snapshotRef(ref)) ??
      written.visit.firstRefs.get(snapshotRef(ref)) ??
      firstRef(snapshotRef(ref));
    const ref = pictured.picture.target;
    const targetRef = ref && (pictured.tied.get(ref) ?? ref);
    const measured = {
      target: targetRef && firstOf(targetRef),
      named: namedTarget(tree, targetRef),
      targetAt: targetAtOf(from.snapshot.id, tree, targetRef),
    };
    if (!to) return { ...measured, change: null };
    return {
      ...measured,
      ...(await this.changeOf(
        this.reconciled(from, tree, toTree ?? to.tree, firstRefs)
      )),
    };
  }

  /** An Interaction the gate held, or one with no picture, from its
   * "before" to its "after". */
  private async measureHeld(
    written: Measurable,
    to: Kept | undefined,
    toTree: StructuralTree | undefined
  ): Promise<Measured> {
    const { from, first } = written;
    // The read its target is found in: its own, for an assertion placed at
    // an earlier one.
    const read =
      written.visit.snapshots.find(
        (one) => one.snapshot.id === first.targetRead
      ) ?? from;
    // A read that could not be kept shows no element, and a ref the page
    // gave there may name another element in the read before: its selector
    // alone names the target then.
    const located = isKept(read)
      ? locateTarget(read.tree, first.report)
      : undefined;
    const pressed = this.beforePress.get(from.snapshot.id);
    return {
      // Every ref of a kept snapshot has its first ref.
      target: located && comparable(read)!.firstRefs.get(located),
      named: isKept(read) ? namedTarget(read.tree, located) : null,
      targetAt: isKept(read)
        ? targetAtOf(read.snapshot.id, read.tree, located)
        : undefined,
      ...(to
        ? await this.changeOf(
            this.change(from, to, pressed ?? from.tree, toTree)
          )
        : { change: null }),
    };
  }

  private entryOf(
    written: Written,
    interaction: RecordedInteraction,
    { target, named, targetAt, change, lacks = [], detail }: Measured,
    discarded?: true
  ): Entry {
    written.target = target;
    written.named = named;
    written.unread = this.unreadDetail(written.visit, interaction);
    const changed = change && changedSomething(change) ? change : null;
    const told = changed && this.rowsOf(changed);
    // Typing is measured from its first report, and told with its latest.
    const reports = [written.first.report, interaction.report];
    const incomplete = incompleteOf([
      ...this.partsNotKnown(written, interaction, told),
      ...lacks,
    ]);
    return {
      entry: {
        kind: "interaction",
        id: written.id,
        timestamp: interaction.at,
        interaction: interactionDetails(
          written.id,
          interaction.report,
          target ?? null,
          interaction.dialog
        ),
        ...targetWords(named, interaction.report),
        ...(interaction.report.locator
          ? { targetLocator: interaction.report.locator }
          : {}),
        changes: told && told.changes,
        ...(discarded ? { discarded } : {}),
        ...incomplete,
        ...(told ? notListed(told) : {}),
      },
      change: changed,
      rows: told ? told.rows : [],
      ...this.spanOf(written),
      ...(targetAt ? { targetAt } : {}),
      ...detailOf(
        interaction.textLost,
        ...reports.map((report) => report.detail),
        detail,
        told?.detail,
        written.unread
      ),
      // A target the picture does not list is marked on an ancestor.
      ...(target && written.first.report.target?.ref === null
        ? { byAncestor: true as const }
        : {}),
    };
  }

  /** SPIKE (recorder Page Objects): the reads an Interaction's entry is
   * between: its "before" and the "after" it was last measured to, when
   * that is a read of its Visit. */
  private spanOf(written: Written): { span?: Span } {
    const to = written.measured?.after;
    return to && placeIn(written.visit, to) >= 0
      ? { span: { from: written.from.snapshot.id, to } }
      : {};
  }

  /** What an Interaction's entry falls short on, beside what measuring it
   * could not work out: what the adapter could not read of its first report
   * or its latest, what was not read of the page around it, and its Change
   * Tree when what it changed is not told exactly, or its text when the
   * latest of it could not be read. */
  private partsNotKnown(
    written: Written,
    interaction: RecordedInteraction,
    told: Rows | null
  ): EntryPart[] {
    return [
      ...[written.first.report, interaction.report].flatMap(
        (report) => report.incomplete ?? []
      ),
      ...this.unreadParts(written.visit, interaction),
      ...(withoutItsPicture(written) || told?.otherRefs || interaction.afterOnly
        ? (["changeTree"] as const)
        : []),
      ...(interaction.textLost ? (["text"] as const) : []),
    ];
  }

  /**
   * Produces a Visit's entries up to the snapshot at `upTo`, or to its last
   * one: the entry of an Interaction that starts at a snapshot on the way,
   * and a change of its own for every other step from one snapshot to the
   * next.
   */
  private async produce(visit: Visit, upTo = Infinity): Promise<void> {
    const before = visit.entries.length;
    while (visit.snapshots[visit.through]) {
      const interaction = this.takeStarting(visit);
      if (interaction) await this.writeInteraction(visit, interaction);
      else if (!(await this.writeStep(visit, upTo))) break;
    }
    if (visit.entries.length > before) this.tell();
  }

  /**
   * Takes the waiting Interaction that starts at the snapshot the entries
   * stand at. One that starts at a snapshot the entries have passed is taken
   * all the same, and written from its own start: no Interaction is left out
   * for where it starts.
   */
  private takeStarting(visit: Visit): Waiting | undefined {
    const starting = visit.waiting.findIndex(
      (interaction) => placeIn(visit, interaction.before) <= visit.through
    );
    return starting < 0 ? undefined : visit.waiting.splice(starting, 1)[0];
  }

  /** Writes an Interaction's entry, and moves the entries on to its "after". */
  private async writeInteraction(
    visit: Visit,
    interaction: Waiting
  ): Promise<void> {
    const from = visit.snapshots[placeIn(visit, interaction.before)]!;
    const end = placeIn(visit, interaction.after);
    // As the gate held it, which it is also taken for when what comes
    // ahead of measuring it breaks, as reading its picture.
    const held: Written = {
      visit,
      id: interaction.id,
      from,
      first: interaction,
      throughAtStart: visit.through,
      pictured: null,
      changedBefore: null,
      target: undefined,
      named: null,
    };
    const [written, measured] = await this.measuredFirst(
      interaction,
      held,
      end
    ).catch((error): [Written, Measured] => [held, measuringBroke(error)]);
    written.measured = {
      after: interaction.after,
      as: measured,
      report: interaction.report,
      ...textLostOf(interaction),
    };
    visit.entries.push(this.entryOf(written, interaction, measured));
    if (interaction.key !== undefined) this.byKey.set(interaction.key, written);
    if (interaction.report.heldClick) visit.lastClick = written;
    // What changed up to the "after" of a press measured to nothing is a
    // change of the page's own, since no part of it can be told the
    // press's; nor is the press measured again to the read after it.
    if (unmeasuredPress(interaction)) return;
    // The entries never go back: an Interaction with no "after" here, or
    // one written late, leaves them where they stand.
    visit.through = Math.max(visit.through, end);
    if (interaction.after)
      this.endingAt.set(interaction.after, { written, interaction });
  }

  /** An Interaction's entry as it starts, with its picture if it has one,
   * and what it is first measured as. */
  private async measuredFirst(
    interaction: Waiting,
    held: Written,
    end: number
  ): Promise<[Written, Measured]> {
    // The page was not read before it: its entry says so (`unreadParts`).
    if (!measurable(held)) return [held, NOTHING_READ_BEFORE];
    const { visit, from } = held;
    // A read after it that could not be kept is no "after" either, nor is
    // one of a press that may be in its "before" already: it is named, and
    // listed with no change. A focus it moved stays with the step before.
    const unmeasured = unmeasuredPress(interaction);
    const to = unmeasured ? undefined : comparable(visit.snapshots[end]);
    if (readAfterItsPress(interaction) && !unmeasured)
      await this.pressedAfter(visit, from, interaction);
    const written = interaction.beforeFromReport
      ? { ...held, ...(await this.pictured(visit, interaction, from, to)) }
      : held;
    return [written, await this.measure(written, to)];
  }

  /**
   * A held click that starts where the Interaction before it ends, as a
   * click right after typing: the read between them shows the focus its
   * press moved. That read stands with the focus where the read before it
   * had it, and the Interaction before is measured to it again: the move is
   * the click's, and the Interaction before keeps what it did itself.
   */
  private async pressedAfter(
    visit: Visit,
    from: Kept,
    click: RecordedInteraction
  ) {
    const id = from.snapshot.id;
    // A step of its own before it took the read as it stood already.
    if (this.beforePress.has(id) || from.resumes) return;
    const previous = comparable(visit.snapshots[placeIn(visit, id) - 1]);
    const pressed =
      previous && this.beforeItsPress(previous, from, click.report);
    if (!pressed) return;
    this.beforePress.set(id, pressed);
    const ended = this.endingAt.get(id);
    if (!ended || ended.written.visit !== visit) return;
    const { written, interaction } = ended;
    const index = visit.entries.findIndex(
      ({ entry }) => entry.id === written.id
    );
    if (index < 0) return;
    const measured = await this.measure(written, from);
    written.measured = {
      after: id,
      as: measured,
      report: interaction.report,
      ...textLostOf(interaction),
    };
    visit.entries[index] = this.entryOf(
      written,
      interaction,
      measured,
      visit.entries[index]!.entry.discarded
    );
  }

  /**
   * Writes the step from the snapshot the entries stand at to the next one
   * as a change of its own, if anything changed, and moves the entries on.
   * False when there is no step to write: the entries have come to `upTo`,
   * or to the Visit's last snapshot.
   */
  private async writeStep(visit: Visit, upTo: number): Promise<boolean> {
    const through = visit.snapshots[visit.through]!;
    const next = visit.snapshots[visit.through + 1];
    // Stryker disable next-line EqualityOperator: ">" is equivalent, since at `upTo` itself an Interaction starts, or the Visit ends
    const reached = visit.through >= upTo;
    if (reached || !next) return false;
    // A step to or from a read that could not be kept is told nothing of,
    // and one that cannot be told is passed over, so that the entries get
    // to the Interactions after it. Where the page may have changed by
    // itself unseen, a change with no Change Tree says so.
    if (isKept(through) && isKept(next))
      await this.tellStep(visit, through, next).catch((error) =>
        this.writeUnknownChange(visit, next.snapshot.at, reasonOf(error))
      );
    else if (this.unseenAt(through, next))
      this.writeUnknownChange(visit, next.snapshot.at!, next.detail);
    visit.through += 1;
    return true;
  }

  /**
   * Whether the step from `through` to `next` is where a read that could
   * not be kept says the page may have changed unseen: once for each such
   * read no Interaction starts or ends at, on the step into it when it has
   * a moment, and on the step out of it when it has none, but where
   * recording resumes, as what changed while paused is not the recording's.
   */
  private unseenAt(through: Kept | Lost, next: Kept | Lost) {
    if (next.snapshot.at === undefined) return false;
    if (!isKept(next)) return !this.isEnd(next);
    return (
      through.snapshot.at === undefined && !this.isEnd(through) && !next.resumes
    );
  }

  /** Whether an Interaction starts or ends at a read, as last written: what
   * it changed is then that step's to tell. */
  private isEnd({ snapshot }: Read) {
    return this.recorded.some(
      ({ before, after }) => before === snapshot.id || after === snapshot.id
    );
  }

  /** Writes a change of the page's own that may have happened and could
   * not be read or worked out: it has no Change Tree, and says so, with the
   * Recorder's error when one stopped it. */
  private writeUnknownChange(visit: Visit, at: number, detail?: string) {
    visit.entries.push({
      entry: {
        kind: "change",
        id: `change_${++this.changes}` as EntryId,
        timestamp: at,
        changes: [],
        incomplete: ["changeTree"],
      },
      change: null,
      rows: [],
      ...detailOf(detail),
    });
  }

  /** Writes what changed from one read to the next as a change of its
   * own, if anything did. */
  private async tellStep(visit: Visit, through: Kept, next: Kept) {
    // What changed while the recorder was paused is left out: the
    // snapshot where recording resumes is compared with nothing before it,
    // and a focus it shows may have moved while paused. Elsewhere, a focus a
    // click's press moved is the click's own change, but for a press
    // measured to nothing, which would list it nowhere.
    const click = next.resumes
      ? undefined
      : visit.waiting.find(
          (waiting) =>
            waiting.before === next.snapshot.id &&
            readAfterItsPress(waiting) &&
            !unmeasuredPress(waiting)
        );
    const pressed = click && this.beforeItsPress(through, next, click.report);
    if (pressed) this.beforePress.set(next.snapshot.id, pressed);
    const change = next.resumes
      ? null
      : await this.change(through, next, through.tree, pressed ?? next.tree);
    if (change && changedSomething(change))
      this.writeChange(visit, next.snapshot.at, change, {
        from: through.snapshot.id,
        to: next.snapshot.id,
      });
  }

  /** Writes a change of its own: one no Interaction explains. */
  private writeChange(
    visit: Visit,
    at: number,
    change: StructuralTree,
    span?: Span
  ): EntryId {
    const id = `change_${++this.changes}` as EntryId;
    const told = this.rowsOf(change);
    visit.entries.push({
      entry: ownChange(id, at, told),
      change,
      rows: told.rows,
      ...(span ? { span } : {}),
      ...detailOf(told.detail),
    });
    return id;
  }

  /**
   * The Recording Package's text, or null when the recording is empty:
   * there is nothing to write then. A recording is empty until an
   * Interaction, a Recorded Assertion or a Recording Gap is recorded, or a
   * Visit's inputs may not be recorded, as in the released recorder but for
   * the gap and that Visit, where the person did or may have done
   * something: a Visit alone, and what the page changed by itself, make no
   * recording. Making the package ends the recording: what changed after
   * the last Interaction of each Visit becomes a change of its own.
   *
   * `callIds` says where each snapshot is in the recording's trace, by the
   * snapshot's id; without a trace it is empty, and so is the list of where
   * the trace holds each Interaction.
   */
  async package(
    header: PackageHeader,
    callIds: Readonly<Record<SnapshotId, TraceCallId>> = {}
  ): Promise<string | null> {
    if (
      this.interactions === 0 &&
      this.gaps === 0 &&
      !this.all.some((visit) => visit.inputsNotRecorded)
    )
      return null;
    const visits = [];
    for (const visit of this.all) {
      // A Visit no read was kept of has only a gap, if anything, and an
      // empty baselineTree.
      if (visit.snapshots.length === 0 && visit.entries.length === 0) {
        // A page that broke Playwright's reports is read only for what is
        // heard there, which may be nothing: it is listed for what it says,
        // and was not read where it starts.
        if (visit.inputsNotRecorded)
          visits.push({
            visitId: visit.id,
            url: visit.url,
            cause: visit.cause,
            inputsNotRecorded: true as const,
            entries: [],
            baselineTree: "",
            incomplete: ["baselineTree"] as const,
          });
        continue;
      }
      if (visit.start === null)
        visit.through = visit.start = visit.snapshots.length - 1;
      await this.produce(visit);
      visits.push({
        visitId: visit.id,
        url: visit.url,
        cause: visit.cause,
        ...(visit.inputsNotRecorded
          ? { inputsNotRecorded: true as const }
          : {}),
        entries: visit.entries,
        ...this.firstTree(visit, visit.start),
      });
    }
    const read = await this.pageObjectsRead();
    const packed = visits.map((visit) => this.packageVisit(visit));
    return renderPackage(
      { ...header, ...read, ...this.pageObjectActions(packed) },
      packed,
      this.tracePoints(callIds)
    );
  }

  /** SPIKE (recorder Page Objects): waits for the reads and comparisons
   * under way, asking for each entry's comparison first, so the package has
   * them. Nothing waits on a person by now: the recording is over. */
  private async pageObjectsRead(): Promise<{
    pageObjects?: "read" | "tooSlow" | "readUntilTooSlow";
  }> {
    const log = this.pageObjects;
    if (!log) return {};
    for (let round = 0; round < 4; round += 1) {
      await log.settled();
      const asked = this.all.flatMap((visit) =>
        visit.entries.map(({ span }) => this.pageObjectChanges(visit, span))
      );
      if (!asked.includes(undefined) || !log.busy()) break;
    }
    if (log.tooSlow() !== undefined)
      return { pageObjects: log.any() ? "readUntilTooSlow" : "tooSlow" };
    return log.any() ? { pageObjects: "read" } : {};
  }

  /** SPIKE: the Page Object Actions of each class the package names, so a
   * reader reuses one instead of writing the step again. */
  private pageObjectActions(
    visits: readonly {
      pageObjects?: string;
      entries: readonly { pageObjectChanges?: string | null }[];
    }[]
  ): { pageObjectActions?: Readonly<Record<string, readonly string[]>> } {
    const text = visits
      .flatMap(({ pageObjects, entries }) => [
        pageObjects,
        ...entries.map(({ pageObjectChanges }) => pageObjectChanges),
      ])
      .join("\n");
    const named = Object.entries(this.pageObjects?.actions() ?? {}).filter(
      ([className]) => new RegExp(`\\b${className}\\b`).test(text)
    );
    return named.length > 0
      ? { pageObjectActions: Object.fromEntries(named) }
      : {};
  }

  /** SPIKE: a Visit as the package writes it, with its Page Objects. */
  private packageVisit<
    V extends { visitId: string; entries: readonly KeptEntry[] },
  >(packed: V): V {
    const visit = this.all.find(({ id }) => id === packed.visitId);
    if (!visit || !this.pageObjects?.any()) return packed;
    return {
      ...packed,
      ...this.startingPageObjects(visit),
      entries: (packed.entries as readonly Entry[]).map((kept) => {
        if (kept.entry.kind === "gap" || kept.entry.discarded) return kept;
        const pageObjectChanges = this.pageObjectChanges(visit, kept.span);
        const pageObjectTarget = this.pageObjectTarget(visit, kept.targetAt);
        return {
          ...kept,
          ...(pageObjectChanges === undefined ? {} : { pageObjectChanges }),
          ...(pageObjectTarget === undefined ? {} : { pageObjectTarget }),
        };
      }),
    };
  }

  /**
   * A Visit's first tree as the package writes it: the page at the read
   * the Visit starts at, and empty when that read could not be kept. No
   * earlier read stands in for it: the page may be at another document
   * since, as after it loaded again while paused. It is under its
   * elements' first refs, or under the refs the page gave when it cannot
   * be renamed. It is incomplete when it is empty or not renamed, and when
   * what the page showed as an Interaction led to it is not known.
   */
  private firstTree(
    visit: Visit,
    start: number
  ): Pick<PackageVisit, "baselineTree" | "incomplete"> {
    const first = comparable(visit.snapshots[start]);
    const renamed = first && this.renamed(first.tree, first.firstRefs);
    return {
      baselineTree: first ? wholeTreeText(renamed ?? first.tree) : "",
      ...(!renamed || visit.ledToUnread
        ? { incomplete: ["baselineTree"] }
        : {}),
    };
  }

  /** Where the trace holds each Interaction: the call id of its "before"
   * and of its "after", for as many as the trace has. */
  private tracePoints(
    callIds: Readonly<Record<SnapshotId, TraceCallId>>
  ): TracePoint[] {
    if (Object.keys(callIds).length === 0) return [];
    // No snapshot has no call id, like a snapshot the trace does not hold.
    const callId: ReadonlyMap<string | null, TraceCallId> = new Map(
      Object.entries(callIds)
    );
    return this.recorded.map((interaction) => ({
      interactionId: interaction.id,
      pageId: interaction.page,
      // A field with no value is left out of the package.
      beforeSnapshotId: callId.get(interaction.before),
      // An Interaction that left its Visit has no "after" in it: the next
      // Visit's first picture shows where it led.
      afterSnapshotId: callId.get(interaction.afterInVisit),
      startedAt: interaction.at,
      endedAt: this.readAt.get(interaction.after) ?? interaction.at,
    }));
  }
}
