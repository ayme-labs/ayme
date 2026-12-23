// What a recording is made of, as the session hands it to the timeline:
// plain data in the engine's words, with nothing of Playwright in it.

import type { PageId } from "@ayme-dev/core/structural-observation";

import type {
  EntryId,
  EntryPart,
  RecordedDialog,
  RecordedVisit,
} from "../../contract";
import type { PictureRef, SnapshotRef } from "./refs";

export type { PageId } from "@ayme-dev/core/structural-observation";

/** What a Recording Gap missed: Playwright's name for the input, and its
 * selector when Playwright reported one. */
export type MissedInput = {
  readonly type: string;
  readonly targetSelector?: string;
};

/** A snapshot's identity, such as "snapshot_3": the lifecycle makes it when
 * it asks for the snapshot. */
export type SnapshotId = string & { readonly __brand: "SnapshotId" };

/**
 * Where the recording's trace holds a snapshot: the id Playwright gave the
 * call in the snapshot's marker, which the stock `playwright trace` tool
 * takes to open its page. The package's `beforeSnapshotId` and
 * `afterSnapshotId` hold one, by their released names.
 */
export type TraceCallId = string & { readonly __brand: "TraceCallId" };

/** Why a Visit started. The first Visit of a recording is "initial". */
export type VisitCause = RecordedVisit["cause"];

/** A page's structure at one moment, as the browser read it. */
export type PageSnapshot = {
  readonly id: SnapshotId;
  readonly page: PageId;
  /** The page's address at that moment. */
  readonly url: string;
  /** When it was read, in milliseconds on the Recorder process's monotonic clock. */
  readonly at: number;
  /** The structure, in the notation of Playwright's AI-mode snapshot. */
  readonly tree: string;
};

export type ClickDocumentId = string & {
  readonly __clickDocumentId: unique symbol;
};

/** An element as a page named it when it was pressed: the role its markup
 * gives or implies, and its accessible name, empty when it has none. */
export type PressedElement = {
  readonly role: string | null;
  readonly name: string;
  /** A paragraph's own text: it has no name to tell it by. */
  readonly text?: string;
};

/** What Playwright reported about one Interaction. */
export type InteractionReport = {
  /** Playwright's name for it: "click", "check" and so on. */
  readonly type: string;
  readonly selector: string | null;
  /**
   * The report's own picture of the page at the moment of the Interaction,
   * and the target's ref in that picture. It has the shape of a snapshot,
   * but its refs are its own: they are not the refs of a `PageSnapshot`.
   * `ref` is null when the picture does not list the target; `ancestors`
   * are the refs the picture gave the target's ancestors, nearest first.
   */
  readonly target: {
    readonly ref: PictureRef | null;
    readonly tree: string;
    readonly ancestors?: readonly PictureRef[];
  } | null;
  /**
   * For a report with no picture, as of an assertion: the ref the
   * recorder's own snapshots give the element, or its nearest ancestor they
   * list, read off the page when Playwright reported it. Absent when none
   * was found.
   */
  readonly snapshotTarget?: SnapshotRef;
  /**
   * For a press no click on the pressed element followed, which Playwright
   * never reports as one (`pressOnly`): the pressed element and each element above it that the
   * page could name, nearest first, read off the page at the press. Its
   * target is the nearest of them that the read before it lists once.
   */
  readonly pressed?: readonly PressedElement[];
  /** Playwright's own words for the selector, as its locator generator
   * writes them, as `getByText('Saved')`: for whoever shows a step whose
   * element is not known. */
  readonly locator?: string;
  /** The original click's identity and count, so a split gesture keeps one entry. */
  readonly heldClick?: {
    readonly document: ClickDocumentId;
    readonly seq: number;
    readonly count: number;
    /** The double click it ends selected text on the page. */
    readonly selectedText?: true;
  };
  /** Everything else Playwright said: the button, the modifiers and so on. */
  readonly values: Readonly<Record<string, unknown>>;
  /** The parts of its entry the adapter could not read for it, as an
   * upload's file names: its entry lists them as `incomplete`. Absent when
   * it read all it set out to. */
  readonly incomplete?: readonly EntryPart[];
  /** The text of the adapter's own error that left it so, as its entry's
   * `detail`. */
  readonly detail?: string;
};

/**
 * How the page as it is now is asked for an element: by a selector of
 * Playwright's, as one recorded for a step or one of a label, or by the ref
 * the page's latest snapshot gives it.
 */
export type ElementLookup =
  | { readonly by: "selector"; readonly selector: string }
  | { readonly by: "ref"; readonly ref: SnapshotRef };

/** One Interaction with the snapshots around it. */
export type RecordedInteraction = {
  readonly page: PageId;
  readonly report: InteractionReport;
  /** Earlier clicks whose reports Playwright folded into this one, so a late report can join an already written prefix. */
  readonly coveredClicks?: number;
  /** The snapshot just before the input reached the page. */
  readonly before: SnapshotId;
  /** The snapshot of the Settled Page after it; null when the page was gone
   * before one could be taken. */
  readonly after: SnapshotId | null;
  /** When the input reached the page, or, for an input the gate never held,
   * when the page was last read before it: milliseconds on the Recorder
   * process's monotonic clock. */
  readonly at: number;
  /**
   * For an input the gate never holds, as typing: `before` is the latest
   * snapshot ahead of it, and the report's own picture tells how the page
   * stood at the moment of the input.
   */
  readonly beforeFromReport?: boolean;
  /** Known from its report, whose page could not be read when it was
   * reported: it starts at its "after" too, so what it changed is missing. */
  readonly afterOnly?: true;
  /**
   * Its `before` was read before its press, so the timeline gives it no
   * focus change against the read before (`pressedAfter`): that change is
   * the step before's. That read can be one the timeline was told was
   * lost. Without it, its `before` may be a read taken after its press, as
   * a held click's is, and may show what the press did.
   */
  readonly startsBeforeItsPress?: true;
  /**
   * The read its target is found in, when that is not its "before": an
   * assertion placed at the page's read before typing that followed it,
   * whose own read came after the typing began. The element it picked can
   * be one only its own read has.
   */
  readonly targetRead?: SnapshotId;
  /** The dialog the page opened as the input reached it. */
  readonly dialog?: RecordedDialog;
  /** For typing: the Recorder's error that kept it from reading a revision
   * of the text, which may so be missing its latest keys. Absent when every
   * revision since the last one read was read. */
  readonly textLost?: string;
};

/** One thing added to the timeline, in the order it happened. */
export type TimelineAddition =
  | {
      readonly kind: "visit";
      readonly page: PageId;
      readonly url: string;
      readonly cause: VisitCause;
    }
  | {
      readonly kind: "snapshot";
      readonly snapshot: PageSnapshot;
      /**
       * The page's first snapshot since a pause: where recording resumes.
       * What the page changed from the snapshot before it was not done
       * while recording, and is no change of the recording: this snapshot is
       * the new point to compare from.
       */
      readonly resumes?: boolean;
    }
  /** A read that could not be taken, as when the page did not answer in
   * time: a step starts or ends at it. It holds its place as a read that
   * could not be kept, in the Visit of the document at `url`, and has no
   * moment. */
  | {
      readonly kind: "unread";
      readonly snapshot: Omit<PageSnapshot, "tree" | "at">;
    }
  | {
      readonly kind: "interaction";
      readonly interaction: RecordedInteraction;
      /**
       * For an Interaction that may still change, as typing does while it is
       * typed: the name the session gives it. Added again under the same
       * key, it replaces the entry added before, in place, with its "before"
       * and its first picture as they were: its text from the report, and
       * what it changed up to its "after".
       */
      readonly key?: string;
    }
  /** An input the recording leaves out, as a Recording Gap at its place:
   * after every entry of its Visit added before it. */
  | {
      readonly kind: "gap";
      readonly page: PageId;
      /** The read just before the input, when it had one: the gap is in
       * that read's Visit. Without one, it is in the Visit its page is in. */
      readonly before?: SnapshotId;
      /** When the input reached its page, or when the page was last read
       * before it: milliseconds on the Recorder process's monotonic clock.
       * Absent when neither is known: the gap is then in the Visit its page
       * is in, after its entries, at the latest moment the timeline knows. */
      readonly at?: number;
      /** Absent when nothing is known of the input. */
      readonly missed?: MissedInput;
    }
  /** A Recording Gap with no known place, as a report the adapter could
   * not read or an addition the timeline could not take: after the last
   * entry listed in the Visit of `page`, the page that is open, at the
   * latest moment the timeline knows. With no such Visit, or no page open,
   * it is after the last entry of the last Visit, or, before any Visit,
   * joins the first Visit that comes. */
  | {
      readonly kind: "gapNoticed";
      readonly page: PageId | null;
      /** The Recorder's own error, for a bug report: the package has it,
       * and whoever shows the entry is not told it. */
      readonly detail: string;
      /** Absent when nothing is known of the input. */
      readonly missed?: MissedInput;
    }
  /** A revision of the text of the Interaction added under `key`, after it
   * could change no more, could not be read: its text may be missing its
   * latest keys, for this error of the Recorder's. A revision read later
   * holds the whole text again. */
  | {
      readonly kind: "textLost";
      readonly key: string;
      readonly detail: string;
    }
  /** Playwright revised the report of the Interaction added under `key`
   * after it could change no more: only its text is replaced. */
  | {
      readonly kind: "text";
      readonly key: string;
      readonly report: InteractionReport;
    }
  /** The page went to `url` while the recorder was paused: its Visit is
   * left, unless only the query or the hash changed, and an element of it
   * is no longer looked for by a ref of that Visit. */
  | { readonly kind: "elsewhere"; readonly page: PageId; readonly url: string }
  /** A document of the page broke Playwright's reports, as Prototype.js 1.6
   * does: what the person does there may be missing. The page's Visit says
   * so; a page with no Visit has nothing to say it on. */
  | { readonly kind: "inputsNotRecorded"; readonly page: PageId }
  /** The person leaves an entry out of the recording, by its `id`. An entry
   * the timeline does not have is left alone. */
  | { readonly kind: "discard"; readonly entry: EntryId }
  /** The person puts a discarded entry back. */
  | { readonly kind: "restore"; readonly entry: EntryId };

/** A recording's trace, as the browser hands it over once it is stopped:
 * the file, and where each of the recording's snapshots is in it. */
export type RecordingTrace = {
  /** An absolute path. The file is the recording's to keep or remove. */
  readonly file: string;
  /** From a snapshot's id to the call that marks it in the trace. */
  readonly callIds: Readonly<Record<SnapshotId, TraceCallId>>;
  /** Some snapshots marked in it have no call id here: they could not be
   * read from the trace. Absent when every one could. */
  readonly withoutCallIds?: true;
};
