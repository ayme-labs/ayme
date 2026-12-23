import type {
  CommandResult,
  EntryId,
  PackageCount,
  RecorderCommand,
  RecorderCommandType,
  RecordedDialog,
  RecorderPhase,
  RecordingOutcome,
} from "../../contract";
import type {
  ElementLookup,
  InteractionReport,
  MissedInput,
  PressedElement,
  RecordedInteraction,
  PageId,
  PageSnapshot,
  RecordingTrace,
  SnapshotId,
  TimelineAddition,
  VisitCause,
} from "../../timeline/domain";
import { missedOf, sameDocument } from "../../timeline/domain";

/** An input a page held back, or one Playwright reported: the browser names
 * it, such as "input_3", when it tells of it. */
export type InputId = string & { readonly __brand: "InputId" };

/** The wait for a page to settle as it arrives at a document, before it is
 * read (`arrive`): "arrival_1" and on, by page. */
export type ArrivalId = string & { readonly __brand: "ArrivalId" };

// The lifecycle of one recorder, as one pure function: the current state and
// one thing that happened in, the new state and a list of things to do out.
// It decides; the queue's worker and the browser adapter only carry out.

/**
 * What the recorded browser tells the engine, in the engine's words: what it
 * noticed by itself, and what came of each thing it was asked. One stream,
 * in the order it happened.
 */
export type BrowserSignal =
  | { readonly kind: "pageOpened"; readonly page: PageId; readonly url: string }
  /** The page's main frame is at another address. */
  | {
      readonly kind: "pageNavigated";
      readonly page: PageId;
      readonly url: string;
    }
  | {
      readonly kind: "pageClosed";
      readonly page: PageId;
      readonly pagesLeft: number;
    }
  | { readonly kind: "browserGone" }
  /** Playwright reports Interactions from now on, or no longer does. */
  | ({
      readonly kind: "reportingInteractions";
      readonly on: boolean;
    } & OfStretch)
  /** Every page confirms that it holds inputs back, or that it no longer does. */
  | ({ readonly kind: "inputsHeld"; readonly on: boolean } & OfStretch)
  /** A page held an input back: it has not reached the page yet, unless it
   * is a click that says when it did (`reachedAt`). */
  | {
      readonly kind: "inputHeld";
      readonly input: InputId;
      readonly page: PageId;
      /** What was held; a click of count one when it is not said. */
      readonly held?: HeldInput;
    }
  /** A read is in. `endedAt`: when it was taken, on the clock of snapshots,
   * which says whether a press heard later came after it (#1537). */
  | {
      readonly kind: "snapshotTaken";
      readonly snapshot: PageSnapshot;
      readonly endedAt: number;
    }
  /** A held input has reached its page. `at` is on the clock of snapshots.
   * `answer`: the person's answer to the dialog the page opened as the
   * input reached it, which the browser told of ("dialogOpened"). */
  | {
      readonly kind: "inputPassedOn";
      readonly input: InputId;
      readonly at: number;
      readonly answer?: DialogAnswer;
    }
  /** The page opened a dialog as a held input reached it, at `at` on the
   * clock of snapshots: the input is passed on once the person answers it,
   * and fails if the page closes first. Told of every dialog the input
   * opens, each time with the first one's `dialog`; from the second on with
   * the person's `answer` to the first, as a page that opens another dialog
   * was not closed. */
  | {
      readonly kind: "dialogOpened";
      readonly input: InputId;
      readonly at: number;
      readonly dialog: Pick<RecordedDialog, "type" | "message">;
      readonly answer?: DialogAnswer;
    }
  /** A dialog an input opened ("dialogOpened") is closed: answered, or
   * gone with its page. What the answer was comes with the input's
   * "inputPassedOn", which a page that closed never tells, or with the next
   * dialog it opens. */
  | { readonly kind: "dialogClosed"; readonly input: InputId }
  /** The wait asked for after `input` is over: the page is a Settled Page, or
   * the wait's deadline passed. */
  | {
      readonly kind: "pageSettled";
      readonly page: PageId;
      /** The input the wait was after, or the page's arrival (`arrive`). */
      readonly input: InputId | ArrivalId;
    }
  /** Playwright reported an Interaction, some time after the input. */
  | {
      readonly kind: "interactionReported";
      readonly page: PageId;
      readonly report: InteractionReport;
      /** The click that reached its page untouched the report is of, as the
       * adapter matched it. Reports come in the order inputs reached the
       * page, and such a click in another document of the page, as a frame,
       * can reach it ahead of an input held before it. */
      readonly of?: InputId;
    }
  /** Playwright revised the Interaction it reported last on the page, as it
   * does with each key typed into the same field. */
  | {
      readonly kind: "interactionRevised";
      readonly page: PageId;
      readonly report: InteractionReport;
    }
  /** A request broke while the browser carried it out, or the time it was
   * given for its answer has passed: no other answer to it is waited for.
   * `reason` says what went wrong, for a person. */
  | {
      readonly kind: "requestFailed";
      readonly request: BrowserRequest;
      readonly reason: string;
    }
  /** The trace is stopped and kept, as "stopTrace" asked. */
  | { readonly kind: "traceStopped"; readonly trace: RecordingTrace }
  /** A held input can no longer reach its page: the document it was held
   * in is gone. Told instead of "inputPassedOn". */
  | { readonly kind: "inputGone"; readonly input: InputId }
  /** A report of Playwright's could not be read, and has no place among
   * the others: `detail` is the browser's error, and `page` the page it is
   * of, when that is known. */
  | {
      readonly kind: "reportLost";
      readonly detail: string;
      readonly page?: PageId;
    }
  /** Playwright revised the report it gave last on the page, of `type`
   * when that could be read, and the revision could not be read: `detail`
   * is the browser's error. */
  | {
      readonly kind: "revisionLost";
      readonly page: PageId;
      readonly type?: string;
      readonly detail: string;
    }
  /** A document of the page broke Playwright's reports: its gate holds
   * nothing back, and what the person does there may not be reported. */
  | { readonly kind: "inputsNotRecorded"; readonly page: PageId }
  /** Playwright's recorder is in its picking mode now, or no longer is,
   * whoever switched it: it leaves it by itself once the element is picked. */
  | { readonly kind: "picking"; readonly on: boolean }
  /** The browser drew the highlight asked for, or found no element for it
   * for certain and drew nothing. */
  | {
      readonly kind: "highlighted";
      readonly highlight: number;
      readonly found: boolean;
    }
  /** The trace is started, as "startTrace" asked: snapshots may be marked. */
  | ({ readonly kind: "traceStarted" } & OfStretch)
  /** The trace is thrown away, as "stopTrace" without `keep` asked. */
  | { readonly kind: "traceDiscarded" }
  /** The storage state is saved, as "saveStorage" asked, or there was no
   * file to save it to. */
  | { readonly kind: "storageSaved" };

/** How the person answered a dialog: OK or Cancel, and a prompt's text. */
export type DialogAnswer = Pick<RecordedDialog, "promptText"> & {
  readonly answer: "accept" | "dismiss";
};

/** The element a highlight is drawn on: the page it is on, and how the
 * page as it is now is asked for it. */
export type HighlightTarget = {
  readonly page: PageId;
  readonly find: ElementLookup;
};

/** What a page held back. */
export type HeldInput =
  /** A click of the mouse; `count` is 2 for the second click of a double
   * click. `button` is the right or the middle one; the left when it is
   * not said. */
  | {
      readonly kind: "click";
      readonly count: number;
      readonly button?: "right" | "middle";
      /** The page did not hold it: it reached the page untouched, at this
       * time on the clock of snapshots, and is never passed on. The page
       * tells of it like a held click, so that it keeps its place among
       * the inputs and its report is its own. */
      readonly reachedAt?: number;
      /** When the page heard the press it came of, on the clock of
       * snapshots: a read that ended before it was taken before the press
       * (#1537). Absent when the press was not heard, as the press of a
       * held click needs not be. */
      readonly pressedAt?: number;
      /** A press of the left button that no click on the pressed element
       * followed, as when the page took the pressed element away on the
       * press, or left (#1529), or the browser gave the click to an element
       * above it (#1552).
       * Playwright reports nothing of it: it is recorded from what the page
       * named of it, with these modifiers as Playwright's reports number
       * them. It reached the page untouched when it was pressed
       * (`reachedAt`, `pressedAt`). */
      readonly pressed?: {
        readonly elements: readonly PressedElement[];
        readonly modifiers: number;
      };
    }
  /** A key press that Playwright records as a press, not as typing.
   * `nothingFocused`: it went to the page itself, as no element had focus. */
  | { readonly kind: "press"; readonly nothingFocused?: boolean }
  /** A key typed while an earlier input was held: it waits its turn. */
  | { readonly kind: "typing" };

/** Which stretch of recording a request belongs to, repeated by its answer.
 * Every Record and every Continue starts one, and a wrap-up that gives up
 * leaves its requests unanswered: their answers can come once another
 * stretch asked for the same (#2002). Absent for the first. */
export type OfStretch = { readonly stretch?: number };

/**
 * One thing the engine asks of the recorded browser. The browser takes a
 * request and returns at once; what comes of it is told later, as a
 * `BrowserSignal`. Two requests that must follow each other are therefore
 * two steps: the second is asked when the first is answered.
 */
export type BrowserRequest =
  /** Have Playwright report Interactions from now on, or no longer: its own
   * recorder is switched on or off. Answered by "reportingInteractions". */
  | ({ readonly kind: "reportInteractions"; readonly on: boolean } & OfStretch)
  /** Hold inputs back in every page, or stop doing so. Answered by
   * "inputsHeld" once every page has confirmed. A page that stops also
   * stops holding what follows a held input, once nothing it held waits to
   * be passed on. */
  | ({ readonly kind: "holdInputs"; readonly on: boolean } & OfStretch)
  /** Answered by "snapshotTaken" with a snapshot of this id. */
  | {
      readonly kind: "takeSnapshot";
      readonly snapshot: SnapshotId;
      readonly page: PageId;
    }
  /** Let a held input reach its page. Answered by "inputPassedOn". */
  | { readonly kind: "passOn"; readonly input: InputId }
  /** Wait until the page is a Settled Page. Answered by "pageSettled". */
  | {
      readonly kind: "waitForSettled";
      readonly page: PageId;
      /** The input it is after, or the page's arrival (`arrive`). */
      readonly input: InputId | ArrivalId;
    }
  /**
   * A page that held an input holds everything after it, typing included,
   * and so does a page from Record until its first input. This lets what
   * follows reach the page again, unless the page held an input after
   * `upTo`, the last one the engine knows of; null when it knows none.
   * Nothing answers it.
   */
  | {
      readonly kind: "letInputsThrough";
      readonly page: PageId;
      readonly upTo: InputId | null;
    }
  /** Start the recording's one trace. Answered by "traceStarted". */
  | ({ readonly kind: "startTrace" } & OfStretch)
  /** Stop the trace. Kept, it is answered by "traceStopped"; thrown away, by
   * "traceDiscarded". The browser holds neither request back behind another
   * of its own: the lifecycle asks for the next one when the last is
   * answered. */
  | { readonly kind: "stopTrace"; readonly keep: boolean }
  /** Save the recorded context's storage state, its cookies and local
   * storage, to the file the recorder was asked to save it to
   * (`--save-storage`), as Playwright's own codegen does. Answered by
   * "storageSaved", at once when no file was named. Asked only once the
   * outcome is decided and the trace is stopped, thrown away or given up on,
   * so that nothing it does, as the page Playwright opens to read an origin
   * no page is at, is recorded or traced. */
  | { readonly kind: "saveStorage" }
  /** Have Playwright's recorder pick the element whose visibility is
   * asserted, or stop picking, and have every page leave the picking click
   * alone meanwhile: it is Playwright's, and never reaches the page. Picking
   * that starts is answered by "picking"; one that is asked to stop needs no
   * answer. */
  | { readonly kind: "pick"; readonly on: boolean }
  /** Draw the recorder's own highlight on this element of the page, in
   * place of any other, or on none. Drawn only while no later highlight was
   * asked. One on an element is answered by "highlighted"; one on none needs
   * no answer. */
  | {
      readonly kind: "highlight";
      readonly highlight: number;
      readonly target: HighlightTarget | null;
    };

/** One thing that happened. Everything reaches the lifecycle as one of these. */
export type Happening =
  | BrowserSignal
  | { readonly kind: "command"; readonly command: RecorderCommand }
  /** The recorder is ended from outside: the terminal's stop. */
  | { readonly kind: "outsideEnd" }
  /** The time limit a "startTimeLimit" started has passed. */
  | { readonly kind: "timeLimitPassed" }
  /** A "save" is done. `folder` is the package's folder, with what the
   * package lists counted, or null when there was nothing to save. */
  | ({ readonly kind: "saved" } & (
      ({ readonly folder: string } & PackageCount) | { readonly folder: null }
    ))
  /** A "save" could not write the package; `reason` says why. */
  | { readonly kind: "saveFailed"; readonly reason: string }
  /** The recorder cannot go on: something it was carrying out broke. */
  | { readonly kind: "brokeDown"; readonly reason: string }
  /** Something the worker carried out broke, and nothing waits for what it
   * leads to, as an addition the timeline could not take: `detail` is the
   * error, and `missed` the Interaction it was, if it was one. */
  | {
      readonly kind: "workBroke";
      readonly detail: string;
      readonly missed?: MissedInput;
    }
  /** The timeline found how to look for the element of the entry a
   * highlight names on the page as it is now; null when the entry names no
   * element to look for. */
  | {
      readonly kind: "located";
      readonly highlight: number;
      readonly target: HighlightTarget | null;
    };

/** One thing the worker carries out after a step, in the list's order. */
export type ToDo =
  /** Answer the command this step handled. */
  | { readonly kind: "reply"; readonly result: CommandResult }
  /** Keep the answer to the command this step handled for a later step. */
  | { readonly kind: "deferReply" }
  /** Give the answer that was kept. */
  | { readonly kind: "replyDeferred"; readonly result: CommandResult }
  | {
      readonly kind: "browser";
      readonly ask: BrowserRequest;
      /**
       * How long the answer may take. When that has passed and the lifecycle
       * still waits for it (`awaitsAnswer`), the lifecycle is told
       * "requestFailed" for the request, as when the browser says that it
       * could not: a browser that answers nothing keeps no state waiting
       * for ever.
       */
      readonly within?: number;
    }
  /** Give a request under way a time for its answer from now on, beside
   * any it has, as `within` gives one when it is asked. */
  | {
      readonly kind: "limitAnswer";
      readonly ask: BrowserRequest;
      readonly within: number;
    }
  | { readonly kind: "timeline"; readonly add: TimelineAddition }
  /** Tell the lifecycle "timeLimitPassed" after this long. */
  | { readonly kind: "startTimeLimit"; readonly ms: number }
  /** Write the Recording Package, with the trace when there is one, then
   * tell the lifecycle "saved". */
  | { readonly kind: "save"; readonly trace?: RecordingTrace }
  /** The recorder has ended: let the browser go and report the outcome. */
  | { readonly kind: "end"; readonly outcome: RecordingOutcome }
  /** Throw away everything recorded: the timeline starts empty again. */
  | { readonly kind: "clear" }
  /** Ask the timeline where an element of an entry is now, its target or
   * with `row` the element of that row of its changes, then tell the
   * lifecycle "located". */
  | {
      readonly kind: "locate";
      readonly entry: EntryId;
      readonly row?: number;
      readonly highlight: number;
    }
  /** Keep the answer to the command this step handled under `key`, beside
   * any other kept: highlights come one after another. */
  | { readonly kind: "keepReply"; readonly key: string }
  /** Give the answer kept under `key`. */
  | {
      readonly kind: "replyKept";
      readonly key: string;
      readonly result: CommandResult;
    };

/**
 * How long a wrap-up may take. It is there for a report that never comes:
 * Playwright reports a click about half a second late, and a Settled Page
 * can take two seconds.
 */
export const WRAP_UP_LIMIT_MS = 5_000;

/**
 * How long stopping a trace may take, kept or thrown away: Playwright writes
 * the file, and the snapshots' call ids are read from it.
 * It is there for a browser that never answers: the package is then written
 * without its trace, and a cleared recording is over all the same.
 */
export const TRACE_STOP_LIMIT_MS = 60_000;

/**
 * How long saving the storage state may take: Playwright writes the file,
 * and reads the local storage of an origin no page is at from a page of its
 * own. It is there for a browser that never answers: the recorder then ends,
 * and its outcome says the storage state was not saved.
 */
export const STORAGE_SAVE_LIMIT_MS = 30_000;

/**
 * How long a read of the page may take that a held click or key waits on:
 * the input reaches the page once it has passed. On the largest pages
 * measured, Wikipedia's "United States" and the HTML standard's parsing
 * chapter, a read takes 0.3 to 0.66 seconds, and holds the page's own
 * thread meanwhile, so a shorter limit would make no click faster there; a
 * page of 60 nested named regions is never read (issue #1525).
 */
export const HELD_READ_LIMIT_MS = 750;

/**
 * How long any other read of the page may take, as the one after a click
 * that holds nothing back: it is the next click's start when that click's
 * own read fails, so it is given longer. A 4 times slower processor takes
 * up to 2.3 seconds for the largest page measured.
 */
export const READ_LIMIT_MS = 5_000;

/**
 * Whether the state still waits for the answer to a request that was given
 * a time for it (`within`). The worker ends the time of a request that is no
 * longer waited for, so that it cannot pass for a later one of its kind.
 */
export function awaitsAnswer(
  state: LifecycleState,
  request: BrowserRequest
): boolean {
  if (request.kind === "saveStorage")
    return endingOf(state)?.discardingTrace === false;
  if (request.kind === "takeSnapshot")
    return awaitsRead(state, request.snapshot);
  if (request.kind !== "stopTrace") return false;
  return Boolean(
    request.keep ? savingOf(state)?.stoppingTrace : discarding(state)
  );
}

/** Whether an input, the wrap-up or a Continue waits for this read. */
function awaitsRead(state: LifecycleState, read: SnapshotId): boolean {
  if (!isActive(state)) return false;
  return (
    state.inputs.some((input) => input.asked === read) ||
    state.gates.some(
      (gate) => gate.resuming === read || arrivingRead(gate) === read
    ) ||
    (wrappingUpOf(state)?.finals?.some((final) => final.snapshot === read) ??
      false)
  );
}

/** The reports a held click can lead to. */
const HELD_CLICK_REPORTS = new Set(["click", "check", "uncheck"]);

/** The reports of inputs the gate never holds: their "before" comes from
 * the report's own picture of the page. */
const REPORTED_ONLY = new Set(["fill", "select", "setInputFiles"]);

/** The kind of held input a report belongs to, if any. */
function heldKindOf(report: InteractionReport): HeldInput["kind"] | null {
  if (HELD_CLICK_REPORTS.has(report.type)) return "click";
  if (report.type === "press") return "press";
  return null;
}

type Page = {
  readonly id: PageId;
  readonly url: string;
  /** What became of it while it had no Visit at its address: it opened,
   * blank while recording or while paused, or it went elsewhere while
   * paused, or it was blank when Record started a recording that has no
   * Visit yet, so that its Visit is the first. Its Visit starts when it is
   * at an address while recording. */
  readonly since?: "opened" | "moved" | "blankAtRecord";
};

/** One input the gate held back, until it is written down or dropped. */
type Input = {
  readonly id: InputId;
  readonly page: PageId;
  /** What the page held back, or "reported" for an input the gate never
   * holds, known from Playwright's report only. */
  readonly held:
    | HeldInput
    | { readonly kind: "reported" }
    /** An assertion Playwright reported. Its one snapshot is its "before"
     * and its "after". */
    | { readonly kind: "asserted" };
  /** Its report was revised while its "after" was being taken. */
  readonly revised: boolean;
  /** The input whose report covers this one too, as the first click of a
   * double click covers the second. */
  readonly joins: InputId | null;
  /** Its report is not coming: a later input of its page was reported
   * first, and Playwright reports in order. It is left out. */
  readonly unreported: boolean;
  /**
   * - waiting: behind an earlier input of its page.
   * - takingBefore, takingAfter: the snapshot `asked` is under way.
   * - passingOn: it is on its way to the page.
   * - settling: the page is given time to become a Settled Page.
   * - settled: it has its "after", or its page is gone.
   */
  readonly stage:
    | "waiting"
    | "takingBefore"
    | "passingOn"
    | "settling"
    | "takingAfter"
    | "settled";
  readonly asked: SnapshotId | null;
  readonly before: SnapshotId | null;
  readonly after: SnapshotId | null;
  readonly passedOnAt: number | null;
  readonly report: InteractionReport | null;
  /** For an assertion placed at an earlier read: the read its element is
   * found in (`targetRead`). */
  readonly targetRead?: SnapshotId;
  /** The snapshot it starts from was read before its press
   * (`startsBeforeItsPress` of `RecordedInteraction`): it is a click that
   * reached its page untouched and starts from a read that ended before its
   * press was heard, or a held input whose own read could not be had in
   * time. */
  readonly startsBeforeItsPress?: true;
  /** An input known from its report whose page could not be read when it
   * was reported, and had no snapshot yet: its "after" is its "before" too,
   * and Playwright's picture of the page is not set against it. */
  readonly unread: boolean;
  /** The dialog its page opened as it reached the page: "unanswered" until
   * it is passed on. */
  readonly dialog?: RecordedDialog;
  /** That dialog is still open: the input is passed on only once the
   * person answers it. */
  readonly dialogOpen?: boolean;
  /** Known from its report, on a page that went to another document since:
   * what Playwright reports as a revision of it is typing of its own there. */
  readonly elsewhere?: boolean;
  /** Typing whose latest revision could not be read: the error, which
   * the timeline is told with it. Absent once a later revision is read. */
  readonly textLost?: string;
  /** Left out of the recording (`leaveOut`): it is a Recording Gap at
   * `at`, null when no moment of it is known, written in its place once
   * every input of its page before it is. */
  readonly leftOut?: { readonly at: number | null };
  /** For an input known from its report only: what the timeline was last
   * told of it while it shows, before it is final. Null until it shows. */
  readonly told: {
    readonly after: SnapshotId | null;
    readonly report: InteractionReport;
  } | null;
};

/** What a started recording keeps track of. */
type Flow = {
  /** Oldest first. */
  readonly inputs: readonly Input[];
  readonly snapshotsAsked: number;
  /** Of each page: whether it holds everything that follows, and its
   * latest snapshot. */
  readonly gates: readonly PageGate[];
  /** How many inputs were known from Playwright's report only. */
  readonly reportedOnly: number;
};

type PageGate = {
  readonly page: PageId;
  /** The page holds what follows, typing included, until it is let through. */
  readonly holding: boolean;
  /** The last input the page held. */
  readonly upTo: InputId | null;
  /** The latest snapshot of the page, by when it was asked (`asked`, its
   * place among the reads asked). `lost`: a read the timeline was told was
   * lost, which stands for the read that ran out, and whose `at` is the
   * latest moment known of the page before it, until the input that starts
   * there reaches the page. */
  readonly latest: {
    readonly id: SnapshotId;
    readonly at: number;
    /** When it was taken (`endedAt` of "snapshotTaken"). */
    readonly endedAt: number;
    readonly asked: number;
    readonly lost?: boolean;
  } | null;
  /** An input reached the page, or was reported on it, since its latest
   * snapshot: that snapshot shows the page as it was before the input, and
   * is no start for a held input whose own read could not be had. */
  readonly moved?: boolean;
  /** The page's next snapshot is its first since a pause: it is where
   * recording resumes, the new point to compare from. */
  readonly resumes?: boolean;
  /** The snapshot asked for at Continue to be that one, while it is under
   * way. */
  readonly resuming?: SnapshotId | null;
  /** The read of the page as it arrived at its document, asked at Record or
   * when it went to another document while recording: the wait for the
   * page to settle (`settle`), then the read (`read`). */
  readonly arriving?:
    { readonly settle: ArrivalId } | { readonly read: SnapshotId } | null;
  /** That read, kept while the page has no other read of its document: a
   * press no click followed starts from it, as the first input on a page
   * has no read before it otherwise (#1529). No other input does: each
   * takes a read of its own, as before. */
  readonly arrival?: {
    readonly id: SnapshotId;
    readonly endedAt: number;
  } | null;
  /** How many such reads were asked of the page: names the next wait. */
  readonly arrivals?: number;
  /** Playwright reported an Interaction on the page since Record or
   * Continue. */
  readonly reported?: boolean;
  /** The fill written last, while Playwright reported nothing newer on the
   * page: a revision of it sets its text. */
  readonly lastFill?: { readonly key: string; readonly type: string } | null;
};

export type LifecycleState = {
  readonly pages: readonly Page[];
  /** How many highlights were asked: the latest is the one drawn. It goes
   * from one phase to the next. */
  readonly highlights?: number;
  /** The recorder was asked to save the storage state as it ends
   * (`--save-storage`). Without it, the recorder ends with no such step. It
   * goes from one phase to the next. */
  readonly savesStorage?: boolean;
  /** How many reads were asked since the recorder started: a read asked
   * after Clear and Record has a name of its own, so the late answer of one
   * asked before is no one's. It goes from one phase to the next. */
  readonly readsAsked?: number;
  /** The stretch of recording last started (`OfStretch`). It goes from one
   * phase to the next. */
  readonly stretch?: number;
  /** The stretch the last Record started: the recording's one trace is
   * started there, whatever Continue starts after it. */
  readonly recordedFrom?: number;
} & (
  | { readonly phase: "notRecording" }
  | ({
      readonly phase: "recording";
      /** Record is not answered yet: the pages do not all hold inputs back. */
      readonly starting: boolean;
      /** It goes on after a pause: Continue started it, not Record. */
      readonly resumed: boolean;
      /** Assert visibility. */
      readonly picking: Picking;
      /** The trace Record asked for is not started yet. */
      readonly traceStarting: boolean;
    } & Flow)
  | ({
      readonly phase: "wrappingUp";
      /** The pages are asked to hold no input back any more, which is once
       * no input is under way. Until then they hold inputs back as while
       * recording, so that an input given before "Paused" shows is recorded
       * as any other, from a "before" of its own. */
      readonly gateOffAsked: boolean;
      /** Every page confirmed that it holds no input back any more. */
      readonly gateOff: boolean;
      /** The last snapshots still under way; null until they are asked for. */
      readonly finals: readonly { page: PageId; snapshot: SnapshotId }[] | null;
      /** What the wrap-up leads to. */
      readonly then: AfterWrapUp;
      /** All that was under way is done, and Playwright's recorder is asked
       * to switch off: the wrap-up waits for nothing else. */
      readonly switchingOff: boolean;
      /** The trace Record asked for is not started yet. */
      readonly traceStarting: boolean;
      /** The trace of a recording that is thrown away is asked to stop: the
       * recording is over once it has. */
      readonly discardingTrace: boolean;
    } & Flow)
  | {
      readonly phase: "saving";
      /** The trace is asked to stop: the package is written once it has. */
      readonly stoppingTrace: boolean;
      /** The trace came without some of its call ids: the outcome says so.
       * Absent when it came with them all, or not at all. */
      readonly traceWithoutCallIds?: true;
    }
  /** The outcome is decided, and the storage state is being saved: the
   * recorder ends once it is, or once that could not be done. */
  | {
      readonly phase: "ending";
      readonly outcome: RecordingOutcome;
      /** The trace of a Record that could not start is thrown away first:
       * the storage state is asked for once it is gone. */
      readonly discardingTrace: boolean;
    }
  | { readonly phase: "ended"; readonly outcome: RecordingOutcome }
  /** Nothing is under way. The count of snapshots goes on after Continue:
   * the timeline is the same one. */
  | { readonly phase: "paused"; readonly snapshotsAsked: number }
);

/**
 * What a wrap-up leads to: the package is saved and the recorder ends; the
 * recorder is paused; everything recorded is thrown away, and the recorder
 * is not recording again; or it is thrown away and the recorder ends
 * "empty", when a clearing recorder is ended from outside.
 */
type AfterWrapUp = "save" | "pause" | "clear" | "clearAndEnd";

type Active = Extract<LifecycleState, { phase: "recording" | "wrappingUp" }>;

/**
 * Where Assert visibility stands while recording: off; asked for while an
 * input is held, which picking would swallow when it is passed on; asked of
 * Playwright; or Playwright is in its picking mode.
 */
type Picking = "off" | "waiting" | "asked" | "on";

export const initialState: LifecycleState = {
  phase: "notRecording",
  pages: [],
};

/** The address of the page that is open: the one that opened last of
 * those still open; null while none is. */
export function openAddress(state: LifecycleState): string | null {
  return state.pages.at(-1)?.url ?? null;
}

/** The phase a state shows outside the engine. */
export function shown(state: LifecycleState): RecorderPhase {
  switch (state.phase) {
    case "ended":
      return { phase: "ended", outcome: state.outcome };
    // The storage state is saved after the package: the recorder is still
    // saving.
    case "ending":
      return { phase: "saving" };
    case "wrappingUp":
      // A recorder that clears and then ends is shown clearing: what it
      // ends with is told when it has ended.
      return {
        phase: "wrappingUp",
        then: state.then === "clearAndEnd" ? "clear" : state.then,
      };
    case "recording":
      // Record, or Continue, is not answered yet: until Playwright reports
      // and every page holds inputs back, a click is not recorded, so the
      // recorder is not shown recording (rule 13).
      if (state.starting)
        return { phase: state.resumed ? "paused" : "notRecording" };
      return state.picking === "on"
        ? { phase: "recording", picking: true }
        : { phase: "recording" };
    default:
      return { phase: state.phase };
  }
}

const COMMANDS: readonly RecorderCommandType[] = [
  "record",
  "finish",
  "stop",
  "continue",
  "clear",
  "discard",
  "restore",
  "assertVisibility",
  "leaveAssertVisibility",
  "highlight",
  "clearHighlight",
];

/** The commands that apply in a state: those the lifecycle would not answer
 * "ignored". The window offers these, and no rule of its own. Whether one
 * applies does not depend on which entry it names. */
export function offered(state: LifecycleState): RecorderCommandType[] {
  return COMMANDS.filter(
    (type) => commandIn(state, { type, entry: "" } as RecorderCommand) !== null
  );
}

type Step = {
  readonly state: LifecycleState;
  readonly todo: readonly ToDo[];
};

const stay = (state: LifecycleState): Step => ({ state, todo: [] });
const isActive = (state: LifecycleState): state is Active =>
  state.phase === "recording" || state.phase === "wrappingUp";
// The state as one of a phase, or null in any other phase: what belongs to
// one phase only is read through these.
const recordingOf = (state: LifecycleState) =>
  state.phase === "recording" ? state : null;
const wrappingUpOf = (state: LifecycleState) =>
  // Stryker disable next-line ConditionalExpression: no other phase has what is read of a wrap-up, so it reads as absent either way; the check is for the type
  state.phase === "wrappingUp" ? state : null;
const savingOf = (state: LifecycleState) =>
  // Stryker disable next-line ConditionalExpression: no other phase has what is read of a save, so it reads as absent either way; the check is for the type
  state.phase === "saving" ? state : null;
const endingOf = (state: LifecycleState) =>
  state.phase === "ending" ? state : null;
/** A wrap-up whose recording is thrown away, or the end of a Record that
 * could not start, whose trace is asked to stop: the recording is over, or
 * the storage state is asked for, when that is answered. */
const discarding = (state: LifecycleState) =>
  wrappingUpOf(state)?.discardingTrace ?? endingOf(state)?.discardingTrace;

/** Whether it answers a request of a stretch of recording that is over: a
 * wrap-up gave up waiting for it, and what the stretch under way asked for
 * itself is not answered by it. */
function answersAnEarlierStretch(
  state: LifecycleState,
  happening: Happening
): boolean {
  const answered =
    happening.kind === "requestFailed" ? happening.request : happening;
  switch (answered.kind) {
    case "startTrace":
    case "traceStarted":
      return (answered.stretch ?? 1) !== (state.recordedFrom ?? 0);
    case "reportInteractions":
    case "reportingInteractions":
    case "holdInputs":
    case "inputsHeld":
      return (answered.stretch ?? 1) !== (state.stretch ?? 0);
    default:
      return false;
  }
}

/** What is asked, with the stretch of recording it is asked in. */
function askedIn(stretch: number, item: ToDo): ToDo {
  if (item.kind !== "browser" || stretch === 1) return item;
  switch (item.ask.kind) {
    case "startTrace":
    case "reportInteractions":
    case "holdInputs":
      return { ...item, ask: { ...item.ask, stretch } };
    default:
      return item;
  }
}

export function step(state: LifecycleState, happening: Happening): Step {
  if (answersAnEarlierStretch(state, happening)) return stay(state);
  const next = stepOf(state, happening);
  const started =
    next.state.phase === "recording" && state.phase !== "recording"
      ? next.state
      : null;
  const stretch = (state.stretch ?? 0) + (started ? 1 : 0);
  const highlights = next.state.highlights ?? state.highlights ?? 0;
  // A highlight is drawn only while recording or paused: what is drawn is
  // cleared when the recorder leaves both.
  const leaves =
    highlights > 0 &&
    reviewable(state) &&
    !reviewable(next.state) &&
    next.state.phase !== "ended";
  const asked = "snapshotsAsked" in next.state ? next.state.snapshotsAsked : 0;
  return {
    state: {
      ...next.state,
      highlights: leaves ? highlights + 1 : highlights,
      savesStorage: state.savesStorage,
      readsAsked: Math.max(state.readsAsked ?? 0, asked),
      stretch,
      recordedFrom:
        started && !started.resumed ? stretch : (state.recordedFrom ?? 0),
    },
    todo: (leaves
      ? [...next.todo, drawHighlight(highlights + 1, null)]
      : next.todo
    ).map((item) => askedIn(stretch, item)),
  };
}

function stepOf(state: LifecycleState, happening: Happening): Step {
  switch (happening.kind) {
    case "command":
      return command(state, happening.command);
    case "outsideEnd":
      return endFromOutside(state);
    case "brokeDown":
      return brokeDown(state, happening.reason);
    case "workBroke":
      return noticeGap(state, happening.detail, happening.missed);
    case "timeLimitPassed":
      return state.phase === "wrappingUp" ? giveUp(state) : stay(state);
    case "located":
      return located(state, happening.highlight, happening.target);
    case "saved":
      return saved(state, happening);
    case "saveFailed":
      return saveFailed(state, happening.reason);
    default:
      return browserTold(state, happening);
  }
}

/** What the recorded browser told: of its pages, of what came of a request,
 * or of an input while a recording is under way. */
function browserTold(state: LifecycleState, happening: BrowserSignal): Step {
  switch (happening.kind) {
    case "browserGone":
      return endFromOutside(state);
    case "pageOpened":
      return pageOpened(state, { id: happening.page, url: happening.url });
    case "pageNavigated":
      return pageNavigated(state, happening.page, happening.url);
    case "pageClosed":
      return pageClosed(state, happening.page, happening.pagesLeft);
    case "reportLost":
      return noticeGap(state, happening.detail, undefined, happening.page);
    case "inputsNotRecorded":
      return inputsNotRecorded(state, happening);
    case "requestFailed":
      // The storage state is saved once the recording is over: its failure
      // is no failure of a recording's request.
      return happening.request.kind === "saveStorage"
        ? storageNotSaved(state, happening.reason)
        : failed(state, happening.request, happening.reason);
    case "traceStopped":
      return writePackage(state, happening.trace);
    case "traceDiscarded":
      return traceGone(state);
    case "storageSaved":
      return ended(state);
    case "picking":
      return pickingChanged(state, happening.on);
    case "highlighted":
      return highlighted(state, happening.highlight, happening.found);
    default:
      return listening(state)
        ? during(state, happening)
        : aside(state, happening);
  }
}

/** A recording is under way and listens to what the pages tell: one whose
 * trace is being thrown away is over, and what the pages still tell is not
 * of it. */
const listening = (state: LifecycleState): state is Active =>
  isActive(state) && !discarding(state);

/** A page broke Playwright's reports: said on the page's Visit, which only a
 * recording has. */
function inputsNotRecorded(
  state: LifecycleState,
  happening: Extract<BrowserSignal, { kind: "inputsNotRecorded" }>
): Step {
  return listening(state)
    ? { state, todo: [{ kind: "timeline", add: happening }] }
    : stay(state);
}

/** A page opened. While recording, its Visit starts at once when it is at
 * an address; otherwise when it is at one while recording. */
function pageOpened(state: LifecycleState, page: Page): Step {
  const opened = { ...state, pages: [...state.pages, page] };
  if (isActive(opened) && page.url !== BLANK) {
    // Read once it is settled, as a page that arrives anywhere else.
    const arrival =
      opened.phase === "recording" && !opened.starting
        ? arrive(opened.gates, page.id)
        : null;
    return proceed(arrival ? { ...opened, gates: arrival.gates } : opened, [
      visitOf(page.id, page.url, "openPage"),
      ...(arrival ? [arrival.ask] : []),
    ]);
  }
  // It has no Visit: one starts when it is at an address while recording.
  // Record itself says which Visit its pages start, so the mark is read
  // only for a page that opened blank while recording, or while paused.
  return stay({
    ...state,
    pages: [...state.pages, { ...page, since: "opened" }],
  });
}

/** A page's main frame is at another address. */
function pageNavigated(state: LifecycleState, id: PageId, url: string): Step {
  const page = state.pages.find((open) => open.id === id);
  if (!page) return stay(state);
  const at = { ...page, url };
  // Only a page that leaves its document leaves what its gate knows of it
  // behind; within it, as when typing writes itself into the query, a fill
  // goes on and the read before stays a read of the document.
  const left: LifecycleState =
    isActive(state) && !sameDocument(page.url, url)
      ? {
          ...state,
          gates: leftDocument(state.gates, id),
          inputs: state.inputs.map((input) =>
            input.page === id && input.held.kind === "reported"
              ? { ...input, elsewhere: true }
              : input
          ),
        }
      : state;
  const pagesWith = (next: Page) =>
    left.pages.map((open) => (open === page ? next : open));
  if (isActive(left) && at.url !== BLANK) {
    // A new document is read once it is settled, as at Record.
    const arrival =
      left.phase === "recording" && !left.starting && left !== state
        ? arrive(left.gates, id)
        : null;
    return proceed(
      {
        ...left,
        pages: pagesWith(visited(at)),
        ...(arrival ? { gates: arrival.gates } : {}),
      },
      [visitOf(at.id, at.url, causeOf(at)), ...(arrival ? [arrival.ask] : [])]
    );
  }
  // It is elsewhere with no Visit there yet. Continue starts one for it;
  // Record says which Visit its pages start, whatever became of them.
  // Stryker disable next-line StringLiteral: every mark but "opened" and "blankAtRecord" starts a Visit by navigation
  const since = at.since ?? "moved";
  const next = { ...left, pages: pagesWith({ ...at, since }) };
  // While paused, the timeline is told at once of each address a page that
  // had a Visit goes to, the second as much as the first: it says whether
  // the page left its Visit, and an element of a Visit left is looked for
  // by its label, never by a ref of the document it left.
  if (state.phase !== "paused" || !hadVisit(page)) return stay(next);
  return {
    state: next,
    todo: [{ kind: "timeline", add: { kind: "elsewhere", page: id, url } }],
  };
}

/** The gates, with what the page's gate knows of the document it left
 * forgotten, whatever took it to another: its latest read is no start for
 * what is done in the new one, so a key typed there first waits for a read of
 * it; and typing there that Playwright reports as a revision is typing of its
 * own, not the last fill's. */
const leftDocument = (gates: readonly PageGate[], page: PageId): PageGate[] =>
  gates.map((gate) =>
    gate.page === page
      ? {
          ...gate,
          latest: null,
          lastFill: null,
          reported: false,
          arriving: null,
          arrival: null,
        }
      : gate
  );

/** Whether a page had a Visit: one that opened while paused, or was blank
 * at Record, has none until it is recorded at an address. */
const hadVisit = (page: Page) =>
  page.since !== "opened" && page.since !== "blankAtRecord";

/** A page closed. The last one closing is an end from outside. */
function pageClosed(
  state: LifecycleState,
  id: PageId,
  pagesLeft: number
): Step {
  const without = withoutPage(state, id);
  if (pagesLeft === 0) return endFromOutside(without);
  return isActive(without) ? proceed(without, []) : stay(without);
}

/** Something the recorder was carrying out broke: whatever it was doing, it
 * ends here, and says why. */
function brokeDown(state: LifecycleState, reason: string): Step {
  if (state.phase === "ended") return stay(state);
  // The outcome is decided and saved: it ends with it now, as nothing would
  // hear the storage state's answer, and the outcome says that the storage
  // state is not saved.
  if (state.phase === "ending") return endWith(state, reason);
  const outcome: RecordingOutcome = { kind: "failed", reason };
  return {
    state: { phase: "ended", pages: state.pages, outcome },
    todo: [...answerRecord(state), { kind: "end", outcome }],
  };
}

/** The package is written, or there was nothing to write: the recorder has
 * ended. */
function saved(
  state: LifecycleState,
  written: Extract<Happening, { kind: "saved" }>
): Step {
  if (state.phase !== "saving") return stay(state);
  const outcome: RecordingOutcome =
    written.folder === null
      ? { kind: "empty" }
      : {
          ...written,
          ...(state.traceWithoutCallIds ? { traceWithoutCallIds: true } : {}),
        };
  return ending(state, outcome, []);
}

/** The package could not be written: the recorder ends "failed", with why,
 * once the storage state is saved, as at any other end. */
function saveFailed(state: LifecycleState, reason: string): Step {
  if (state.phase !== "saving") return stay(state);
  return ending(state, { kind: "failed", reason }, []);
}

/**
 * The outcome is decided, the recording is over, and its trace is stopped,
 * thrown away or given up on. With `--save-storage`, the storage state is
 * saved before the recorder ends, whatever ended it and whether anything was
 * recorded, or not; a browser that never answers keeps no end waiting: the
 * save is given a time. Without it, the recorder ends now.
 */
function ending(
  state: LifecycleState,
  outcome: RecordingOutcome,
  todo: readonly ToDo[]
): Step {
  if (!state.savesStorage)
    return {
      state: { phase: "ended", pages: state.pages, outcome },
      todo: [...todo, { kind: "end", outcome }],
    };
  return {
    state: {
      phase: "ending",
      pages: state.pages,
      outcome,
      discardingTrace: false,
    },
    todo: [
      ...todo,
      {
        kind: "browser",
        ask: { kind: "saveStorage" },
        within: STORAGE_SAVE_LIMIT_MS,
      },
    ],
  };
}

/** The storage state could not be saved, or not in time: the recording is
 * saved all the same, and its outcome says that the storage state is not,
 * and why. An answer when no end waits for it changes nothing (`ended`). */
const storageNotSaved = (state: LifecycleState, reason: string): Step =>
  ended(state, reason);

/** The storage state is saved, or could not be (`notSaved`, why): the
 * recorder has ended, with the outcome decided before. */
function ended(state: LifecycleState, notSaved?: string): Step {
  const asked = endingOf(state);
  // An answer when no save was asked changes nothing.
  if (!asked || asked.discardingTrace) return stay(state);
  return endWith(asked, notSaved);
}

/** The recorder has ended, with the outcome decided before, and why the
 * storage state is not saved when it is not. */
function endWith(
  state: Extract<LifecycleState, { phase: "ending" }>,
  notSaved?: string
): Step {
  const outcome: RecordingOutcome =
    notSaved === undefined
      ? state.outcome
      : { ...state.outcome, storageNotSaved: notSaved };
  return {
    state: { phase: "ended", pages: state.pages, outcome },
    todo: [{ kind: "end", outcome }],
  };
}

/**
 * A problem with no known place: a Recording Gap after the last entry
 * listed, in the Visit of its page when that is known and open, or else of
 * the page that is open, with the error as its `detail`. Only a recording
 * that is still to be saved has one: before Record, while a cleared one is
 * thrown away, and once the package is written, there is none.
 */
function noticeGap(
  state: LifecycleState,
  detail: string,
  missed?: MissedInput,
  page?: PageId
): Step {
  if (!toBeSaved(state)) return stay(state);
  return {
    state,
    todo: [{ kind: "timeline", add: gapNoticed(state, detail, missed, page) }],
  };
}

/** A recording is still to be saved: it goes on, is paused, or its trace is
 * stopping, after which the package is written in the same step
 * (`writePackage`). */
const toBeSaved = (state: LifecycleState) =>
  listening(state) ||
  state.phase === "paused" ||
  savingOf(state)?.stoppingTrace === true;

const gapNoticed = (
  state: LifecycleState,
  detail: string,
  missed?: MissedInput,
  page?: PageId
): TimelineAddition => ({
  kind: "gapNoticed",
  page: state.pages.some((open) => open.id === page)
    ? page!
    : (state.pages.at(-1)?.id ?? null),
  detail,
  ...(missed ? { missed } : {}),
});

/** What the browser tells while no recording is under way. */
function aside(state: LifecycleState, happening: BrowserSignal): Step {
  // A page that had not heard in time that recording is over held a click
  // back: it is the page's, and reaches it now. Nothing of it is recorded.
  if (happening.kind === "inputHeld" && state.phase !== "ended")
    return {
      state,
      todo: [
        { kind: "browser", ask: { kind: "passOn", input: happening.input } },
      ],
    };
  // A wrap-up that gave up left Playwright's recorder on, and its typing is
  // written: a revision that could not be read is a lost report's like.
  if (happening.kind === "revisionLost")
    return noticeGap(state, happening.detail, undefined, happening.page);
  return stay(state);
}

/** The pages' gates as Record or Continue leaves them: holding what
 * follows until each page's first input has a "before". */
const freshGates = (pages: readonly Page[]): PageGate[] =>
  pages.map((page) => ({
    page: page.id,
    holding: true,
    upTo: null,
    latest: null,
  }));

const reply = (result: CommandResult): ToDo => ({ kind: "reply", result });

/** A command that starts a wrap-up is answered at once: the buttons wait
 * for the phase, not for the answer. */
const applied = (next: Step): Step => ({
  state: next.state,
  todo: [...next.todo, reply("applied")],
});

function command(state: LifecycleState, asked: RecorderCommand): Step {
  // A command that does not apply now changes nothing: it is never kept for
  // later, and never read as the opposite one.
  return commandIn(state, asked) ?? { state, todo: [reply("ignored")] };
}

/** What a command does in the state it is asked in; null when it does not
 * apply there. */
function commandIn(state: LifecycleState, asked: RecorderCommand): Step | null {
  if (asked.type === "highlight" || asked.type === "clearHighlight")
    return reviewable(state) ? highlight(state, asked) : null;
  if (asked.type === "discard" || asked.type === "restore")
    return decidable(state) ? decide(state, asked) : null;
  switch (state.phase) {
    case "notRecording":
      return asked.type === "record" && state.pages.length > 0
        ? record(state.pages, state.readsAsked ?? 0)
        : null;
    case "recording":
      return whileRecording(state, asked);
    case "paused":
      return whilePaused(state, asked);
    default:
      return null;
  }
}

/** Record: a recording starts, with a Visit for each page at an address. */
function record(pages: readonly Page[], readsAsked: number): Step {
  return {
    state: {
      phase: "recording",
      starting: true,
      resumed: false,
      picking: "off",
      traceStarting: true,
      pages: atRecord(pages).pages,
      inputs: [],
      snapshotsAsked: readsAsked,
      // A page holds what follows from Record on, until its first input has
      // a "before".
      gates: freshGates(pages),
      reportedOnly: 0,
    },
    todo: [
      ...atRecord(pages).todo,
      // Reports first: a click held before Playwright listens would be
      // passed on without ever being reported. The pages are asked to hold
      // inputs back when Playwright reports, and Record is answered when
      // they do: "applied" means that a click is now recorded.
      //
      // The recording's one trace starts here, at the first Record: Continue
      // goes on in the trace that is running. Playwright is asked to report
      // when the trace is started: from then on a snapshot can be marked in
      // it.
      { kind: "browser", ask: { kind: "startTrace" } },
      { kind: "deferReply" },
    ],
  };
}

function whileRecording(
  state: Extract<LifecycleState, { phase: "recording" }>,
  asked: RecorderCommand
): Step | null {
  switch (asked.type) {
    case "finish":
      return applied(wrapUp(state, "save"));
    case "stop":
      return applied(wrapUp(state, "pause"));
    case "clear":
      return applied(wrapUp(state, "clear"));
    case "assertVisibility":
      // It applies once Record is answered, and while it is not on already.
      return state.starting || state.picking !== "off"
        ? null
        : assertVisibility(state);
    case "leaveAssertVisibility":
      return leaveAssertVisibility(state);
    default:
      return null;
  }
}

function whilePaused(
  state: Extract<LifecycleState, { phase: "paused" }>,
  asked: RecorderCommand
): Step | null {
  switch (asked.type) {
    case "continue":
      return resume(state);
    case "clear":
      return clearPaused(state);
    case "finish":
      // Answered first: the worker comes back from a save only when the
      // package is written.
      return save(state, [reply("applied")]);
    default:
      return null;
  }
}

/**
 * Whether an entry may be left out or put back now: from Record until
 * Finish or Clear is pressed, so while recording, while a wrap-up leads to
 * a pause, and while paused (rule 6). Once Finish, Clear or an end from
 * outside is taken, the decisions stand as they are.
 */
const decidable = (state: LifecycleState) =>
  state.phase === "recording" ||
  state.phase === "paused" ||
  wrappingUpOf(state)?.then === "pause";

/** Discard or Restore: the timeline keeps the decision on the entry, as
 * the entry changes too, and nothing else of the recording is touched. */
function decide(
  state: LifecycleState,
  asked: Extract<RecorderCommand, { type: "discard" | "restore" }>
): Step {
  return {
    state,
    todo: [
      { kind: "timeline", add: { kind: asked.type, entry: asked.entry } },
      reply("applied"),
    ],
  };
}

/** Continue: it starts as Record does, into the timeline that is there. */
function resume(state: Extract<LifecycleState, { phase: "paused" }>): Step {
  const continued = continueVisits(state.pages);
  return {
    state: {
      phase: "recording",
      starting: true,
      resumed: true,
      picking: "off",
      traceStarting: false,
      pages: continued.pages,
      inputs: [],
      snapshotsAsked: state.snapshotsAsked,
      // As at Record: the page may have changed while paused. What it
      // changed then is not the recording's: each page's next snapshot is
      // where recording resumes.
      gates: freshGates(continued.pages).map((gate) => ({
        ...gate,
        resumes: true,
      })),
      reportedOnly: 0,
    },
    todo: [
      ...continued.todo,
      { kind: "browser", ask: { kind: "reportInteractions", on: true } },
      { kind: "deferReply" },
    ],
  };
}

/** A wrap-up that has nothing left to wait for but its trace. Nothing reads
 * these while the trace is thrown away: what the pages still tell is not of
 * the recording any more. */
const NOTHING_UNDER_WAY = {
  inputs: [],
  gates: [],
  reportedOnly: 0,
  gateOffAsked: true,
  gateOff: true,
  finals: [],
  switchingOff: true,
  traceStarting: false,
} as const;

/** Clear while paused. Nothing is under way: there is nothing to wrap up,
 * and no last snapshot to take, which would show what the pause changed. */
function clearPaused(
  state: Extract<LifecycleState, { phase: "paused" }>
): Step {
  return {
    state: {
      ...NOTHING_UNDER_WAY,
      phase: "wrappingUp",
      pages: state.pages,
      snapshotsAsked: state.snapshotsAsked,
      then: "clear",
      discardingTrace: true,
    },
    // It is over, and everything is thrown away, when the trace is gone:
    // until then Record is ignored.
    todo: [discardTrace, reply("applied")],
  };
}

/**
 * An end from outside. With nothing recorded, the recorder ends "empty"; a
 * recording is wrapped up and saved, and a paused one is saved as it is. A
 * wrap-up under way goes on, and now ends the recorder: one that would have
 * paused saves, and one that would have cleared ends "empty". A save under
 * way goes on: a second end joins it.
 */
function endFromOutside(state: LifecycleState): Step {
  switch (state.phase) {
    case "notRecording":
      return ending(state, { kind: "empty" }, []);
    case "recording":
      return wrapUp(state, "save");
    case "wrappingUp":
      return stay({
        ...state,
        then:
          state.then === "pause"
            ? "save"
            : state.then === "clear"
              ? "clearAndEnd"
              : state.then,
      });
    case "paused":
      return save(state, []);
    default:
      return stay(state);
  }
}

/**
 * Starts the wrap-up that ends a stretch of recording. It is over when every
 * held input has been passed on and has its "after", every page has then
 * confirmed that it holds no input back, a last snapshot of every page is
 * in, and Playwright's report for every input is in; or when the time limit
 * passes. Until then the recorder records: the pages hold inputs back as
 * while recording, and a click given meanwhile is recorded like any other,
 * with a "before" that closes the Interaction still settling.
 */
function wrapUp(
  state: Extract<LifecycleState, { phase: "recording" }>,
  then: AfterWrapUp
): Step {
  // With nothing under way, the pages stop holding inputs back at once.
  const idle = state.inputs.every((input) => input.stage === "settled");
  return proceed(
    {
      phase: "wrappingUp",
      pages: state.pages,
      inputs: state.inputs,
      snapshotsAsked: state.snapshotsAsked,
      gates: state.gates,
      reportedOnly: state.reportedOnly,
      gateOffAsked: idle,
      gateOff: false,
      finals: null,
      then,
      switchingOff: false,
      traceStarting: state.traceStarting,
      discardingTrace: false,
    },
    [
      // Assert visibility is never left on: picking would swallow a click.
      ...(state.picking === "asked" || state.picking === "on"
        ? [pickRequest(false)]
        : []),
      ...answerRecord(state),
      ...(idle ? [holdNoMore] : []),
      { kind: "startTimeLimit", ms: WRAP_UP_LIMIT_MS },
    ]
  );
}

/** The answer to a Record that still waits for the pages: recording did
 * start, and whatever ends it must not leave Record unanswered. */
function answerRecord(state: LifecycleState): ToDo[] {
  return recordingOf(state)?.starting
    ? [{ kind: "replyDeferred", result: "applied" }]
    : [];
}

/** The recorded stretch is over for good: the trace is stopped and kept, and
 * the package is written when it is, or when that has taken too long: the
 * save waits on no browser for ever. */
function save(state: LifecycleState, todo: readonly ToDo[]): Step {
  return {
    state: { phase: "saving", pages: state.pages, stoppingTrace: true },
    todo: [
      ...todo,
      {
        kind: "browser",
        ask: { kind: "stopTrace", keep: true },
        within: TRACE_STOP_LIMIT_MS,
      },
    ],
  };
}

/** The trace is stopped, or could not be: the package is written, with it
 * when there is one. */
function writePackage(
  state: LifecycleState,
  trace: RecordingTrace | null
): Step {
  const saving = savingOf(state);
  if (!saving?.stoppingTrace) return stay(state);
  return {
    state: {
      ...saving,
      stoppingTrace: false,
      ...(trace?.withoutCallIds ? { traceWithoutCallIds: true } : {}),
    },
    todo: [trace ? { kind: "save", trace } : { kind: "save" }],
  };
}

/** The trace of a recording that is thrown away is gone, or could not be
 * stopped and nothing better can be had: the recording is thrown away, and
 * what the wrap-up led to is next. */
function traceGone(state: LifecycleState): Step {
  // A Record that could not start: its storage state is saved now.
  const failedStart = endingOf(state);
  if (failedStart?.discardingTrace)
    return ending(failedStart, failedStart.outcome, []);
  const clearing = wrappingUpOf(state);
  if (!clearing?.discardingTrace) return stay(state);
  const { pages } = clearing;
  if (clearing.then === "clearAndEnd")
    return ending(clearing, { kind: "empty" }, [{ kind: "clear" }]);
  return {
    state: { phase: "notRecording", pages },
    todo: [{ kind: "clear" }],
  };
}

/** The trace of a recording that is thrown away goes with it. The recording
 * is over when it is gone, or when that has taken too long. */
const discardTrace: ToDo = {
  kind: "browser",
  ask: { kind: "stopTrace", keep: false },
  within: TRACE_STOP_LIMIT_MS,
};

/** Where a page opened by the page before it starts, before it goes anywhere. */
const BLANK = "about:blank";

/**
 * A Visit of a page at an address, while recording. Whether the address
 * starts a new Visit is core's rule, which the timeline follows: a change of
 * only the part after `?` or `#` stays in the Visit.
 */
const visitOf = (page: PageId, url: string, cause: VisitCause): ToDo => ({
  kind: "timeline",
  add: { kind: "visit", page, url, cause },
});

const causeOf = (page: Page): VisitCause =>
  page.since === "opened"
    ? "openPage"
    : page.since === "blankAtRecord"
      ? "initial"
      : "navigate";

/**
 * Record starts a Visit for each page at an address, the first one
 * "initial". A page that is still blank gets its Visit at its first real
 * address, as a page that opens blank while recording does.
 */
function atRecord(pages: readonly Page[]) {
  const first = pages.find((page) => page.url !== BLANK);
  return {
    pages: pages.map((page, index): Page =>
      page.url !== BLANK
        ? visited(page)
        : {
            ...visited(page),
            since: !first && index === 0 ? "blankAtRecord" : "opened",
          }
    ),
    todo: pages
      .filter((page) => page.url !== BLANK)
      .map((page) =>
        visitOf(page.id, page.url, page === first ? "initial" : "openPage")
      ),
  };
}

/** The page, with a Visit at its address. */
const visited = ({ id, url }: Page): Page => ({ id, url });

/** Continue starts a Visit for each page that went elsewhere, or opened,
 * while paused: what it does next is done there. */
function continueVisits(pages: readonly Page[]) {
  const starts = (page: Page) => page.since !== undefined && page.url !== BLANK;
  return {
    pages: pages.map((page) => (starts(page) ? visited(page) : page)),
    todo: pages
      .filter(starts)
      .map((page) => visitOf(page.id, page.url, causeOf(page))),
  };
}

/** The state without a page that closed. An input held for it that has not
 * reached it is dropped; one that has keeps its "before" only. */
function withoutPage(state: LifecycleState, page: PageId): LifecycleState {
  const pages = state.pages.filter((open) => open.id !== page);
  if (!isActive(state)) return { ...state, pages };
  const inputs = state.inputs.flatMap((input): Input[] => {
    if (input.page !== page) return [input];
    if (input.passedOnAt === null) return [];
    return [{ ...input, stage: "settled", asked: null }];
  });
  const gates = state.gates.filter((gate) => gate.page !== page);
  const wrapping = wrappingUpOf(state);
  if (!wrapping) return { ...state, pages, inputs, gates };
  // Its last snapshot is waited for no more.
  const finals = wrapping.finals?.filter((final) => final.page !== page);
  return { ...wrapping, pages, inputs, gates, finals: finals ?? null };
}

/** An input as it becomes known: nothing of it is under way yet. */
const newInput = (
  id: InputId,
  page: PageId,
  held: Input["held"],
  report: InteractionReport | null = null
): Input => ({
  id,
  page,
  held,
  joins: null,
  unreported: false,
  revised: false,
  stage: "waiting",
  asked: null,
  before: null,
  after: null,
  passedOnAt: null,
  report,
  unread: false,
  told: null,
});

/** A recording being changed within one step. */
type Draft = {
  inputs: readonly Input[];
  snapshotsAsked: number;
  gates: readonly PageGate[];
  reportedOnly: number;
  readonly todo: ToDo[];
};

function changeGate(
  draft: Pick<Draft, "gates">,
  page: PageId,
  patch: Partial<PageGate>
) {
  const known = draft.gates.some((gate) => gate.page === page);
  draft.gates = known
    ? draft.gates.map((gate) =>
        gate.page === page ? { ...gate, ...patch } : gate
      )
    : [
        ...draft.gates,
        { page, holding: false, upTo: null, latest: null, ...patch },
      ];
}

const gateOf = (draft: Draft, page: PageId) =>
  draft.gates.find((gate) => gate.page === page);

/** An input reached the page, or was reported on it. */
function moved(draft: Draft, page: PageId) {
  changeGate(draft, page, { moved: true });
}

function change(draft: Draft, id: InputId, patch: Partial<Input>) {
  draft.inputs = draft.inputs.map((input) =>
    input.id === id ? { ...input, ...patch } : input
  );
}

/** When a click reached its page untouched (`reachedAt` of `HeldInput`);
 * null for an input its page held back, and for any other. */
const reachedAt = (input: Input) =>
  input.held.kind === "click" ? (input.held.reachedAt ?? null) : null;

/** When the press of a click that reached its page untouched was heard
 * (`pressedAt` of `HeldInput`); null when it was not, and for any other
 * input. */
const pressedAt = (input: Input) =>
  input.held.kind === "click" ? (input.held.pressedAt ?? null) : null;

/** Whether an input has not reached its page yet: its page holds it back. */
const heldBack = (input: Input) =>
  (input.stage === "waiting" || input.stage === "takingBefore") &&
  reachedAt(input) === null;

/** An input the pages held may reach its page now, from `before` when it
 * has one. A click that reached it untouched is there already. */
function passOn(draft: Draft, input: Input, before?: SnapshotId) {
  change(draft, input.id, {
    stage: "passingOn",
    asked: null,
    ...(before ? { before } : {}),
  });
  const at = reachedAt(input);
  if (at !== null) return inputPassedOn(draft, input.id, at, false);
  draft.todo.push({
    kind: "browser",
    ask: { kind: "passOn", input: input.id },
  });
}

/** Asks for a snapshot of a page and says which one it will be. A read a
 * held input waits on has the short time. */
function askSnapshot(
  draft: Draft,
  page: PageId,
  waitedOn: boolean
): SnapshotId {
  const snapshot = nextSnapshotId(draft);
  draft.todo.push({
    kind: "browser",
    ask: { kind: "takeSnapshot", snapshot, page },
    within: waitedOn ? HELD_READ_LIMIT_MS : READ_LIMIT_MS,
  });
  return snapshot;
}

/** Whether a held input of the page, other than `except`, waits its turn:
 * it reaches the page only after the read under way. */
const heldWaits = (draft: Draft, page: PageId, except?: Input) =>
  draft.inputs.some(
    (input) =>
      input !== except &&
      input.page === page &&
      input.stage === "waiting" &&
      waitsOnReads(input)
  );

/** Whether an input reaches its page only once the reads before it are in:
 * one its page held back. A click that reached it untouched is there. */
const waitsOnReads = (input: Input) =>
  heldByItsPage(input) && reachedAt(input) === null;

/** A read's place among the reads asked, from the name `nextSnapshotId`
 * gives it. */
const askedAs = (id: SnapshotId) => Number(id.slice("snapshot_".length));

const nextSnapshotId = (draft: Draft) =>
  `snapshot_${++draft.snapshotsAsked}` as SnapshotId;

/** One snapshot between two inputs of a page: the earlier one's "after" and
 * the later one's "before". The earlier input gets no further wait. */
function askSharedSnapshot(draft: Draft, earlier: Input, later: Input) {
  const asked = askSnapshot(
    draft,
    earlier.page,
    waitsOnReads(later) || heldWaits(draft, earlier.page)
  );
  change(draft, earlier.id, { stage: "takingAfter", asked });
  change(draft, later.id, { stage: "takingBefore", asked });
}

/** The held input of a page that is under way: the oldest without its
 * "after". An input known from its report only goes its own way, and so
 * does a key that reached its page while its typing settles: it needs no
 * read, and keeps nothing behind it waiting. */
const underWay = (draft: Draft, page: PageId) =>
  draft.inputs.find(
    (input) =>
      input.page === page &&
      input.held.kind !== "reported" &&
      input.stage !== "settled" &&
      !(input.held.kind === "typing" && input.stage === "settling")
  );

/** What the browser tells about an input while a recording is under way. */
function during(state: Active, happening: BrowserSignal): Step {
  // Nothing newer can be reported now: an input known from its report only
  // is written, and the wrap-up is over. One that is not finished is
  // finished first; then Playwright's recorder is switched off once more.
  const wrapping = wrappingUpOf(state);
  if (
    happening.kind === "reportingInteractions" &&
    !happening.on &&
    wrapping?.switchingOff
  )
    return proceed({ ...wrapping, switchingOff: false }, [], true);
  const draft: Draft = {
    inputs: state.inputs,
    snapshotsAsked: state.snapshotsAsked,
    gates: state.gates,
    reportedOnly: state.reportedOnly,
    todo: [],
  };
  const next = heard(state, draft, happening);
  return proceed({ ...next, ...settle(draft) }, draft.todo);
}

/** Takes in one thing the browser told while a recording is under way:
 * what it changes of the recording goes to the draft, and the rest of the
 * state is returned. */
function heard(state: Active, draft: Draft, happening: BrowserSignal): Active {
  switch (happening.kind) {
    case "traceStarted":
      return traceStarted(state, draft);
    case "reportingInteractions":
      return reporting(state, draft, happening.on);
    case "inputsHeld":
      return inputsHeld(state, draft, happening.on);
    case "inputHeld":
      inputHeld(draft, happening.page, happening.input, happening.held);
      return state;
    case "snapshotTaken":
      return snapshotTaken(state, draft, happening.snapshot, happening.endedAt);
    case "inputPassedOn":
      inputPassedOn(
        draft,
        happening.input,
        happening.at,
        state.phase === "wrappingUp",
        happening.answer
      );
      return state;
    case "dialogOpened":
      dialogOpened(draft, happening);
      return state;
    case "dialogClosed":
      change(draft, happening.input, { dialogOpen: false });
      return state;
    case "pageSettled":
      pageSettled(state, draft, happening.page, happening.input);
      return state;
    case "interactionRevised":
      interactionRevised(state, draft, happening.page, happening.report);
      return state;
    case "revisionLost":
      revisionLost(state, draft, happening);
      return state;
    case "inputGone":
      // Never passed on to the document that came after it.
      draft.inputs = draft.inputs.filter(
        (held) => held.id !== happening.input || held.passedOnAt !== null
      );
      return state;
    case "interactionReported":
      interactionReported(state, draft, happening);
      return state;
    // Stryker disable next-line ConditionalExpression: every signal that comes here has its case above; the default is for the type
    default:
      return state;
  }
}

function traceStarted(state: Active, draft: Draft): Active {
  if (!state.traceStarting) return state;
  // Playwright reports from the trace on; a wrap-up that began meanwhile
  // has no more reports to ask for.
  if (state.phase === "recording")
    draft.todo.push({
      kind: "browser",
      ask: { kind: "reportInteractions", on: true },
    });
  return { ...state, traceStarting: false };
}

function reporting(state: Active, draft: Draft, on: boolean): Active {
  if (recordingOf(state)?.starting && on)
    draft.todo.push({
      kind: "browser",
      ask: { kind: "holdInputs", on: true },
    });
  return state;
}

/** Every page holds inputs back, or no longer does. */
function inputsHeld(state: Active, draft: Draft, on: boolean): Active {
  if (state.phase === "wrappingUp")
    return on ? state : { ...state, gateOff: true };
  if (!state.starting || !on) return state;
  draft.todo.push({ kind: "replyDeferred", result: "applied" });
  // After a pause every page is read as it stands now that its inputs are
  // held back: from here on, what changes is recorded.
  if (state.resumed)
    for (const page of state.pages)
      changeGate(draft, page.id, {
        resuming: askSnapshot(draft, page.id, false),
      });
  // At Record, every page at an address is read once it is settled, for a
  // press made before anything else there (`arrival`).
  else
    for (const page of state.pages)
      if (page.url !== BLANK) {
        const { gates, ask } = arrive(draft.gates, page.id);
        draft.gates = gates;
        draft.todo.push(ask);
      }
  return { ...state, starting: false };
}

/** Asks for the read of a page as it arrives at a document (`arriving`):
 * first the wait for it to settle, named by the count of such reads. */
function arrive(
  gates: readonly PageGate[],
  page: PageId
): { gates: readonly PageGate[]; ask: ToDo } {
  const gate = gates.find((one) => one.page === page);
  const arrivals = (gate?.arrivals ?? 0) + 1;
  const settle = `arrival_${arrivals}` as ArrivalId;
  // A page opened while recording has no gate until now, as with changeGate.
  const draft = { gates };
  changeGate(draft, page, { arrivals, arriving: { settle }, arrival: null });
  return {
    gates: draft.gates,
    ask: {
      kind: "browser",
      ask: { kind: "waitForSettled", page, input: settle },
    },
  };
}

/** What the page named of a press no click followed; undefined for any
 * other input. */
const pressedOf = (input: Input) =>
  // Stryker disable next-line ConditionalExpression: only a click says what was pressed; the check is for the type
  input.held.kind === "click" ? input.held.pressed : undefined;

/** The read a held input that reached its page untouched starts from: the
 * page's latest, or, for a press no click followed, the read of the page as
 * it arrived when it has none. */
function startOf(draft: Draft, input: Input) {
  const gate = gateOf(draft, input.page);
  return gate?.latest ?? (pressedOf(input) ? gate?.arrival : null) ?? null;
}

function inputHeld(
  draft: Draft,
  page: PageId,
  input: InputId,
  what: HeldInput | undefined
) {
  const earlier = underWay(draft, page);
  const made = newInput(
    input,
    page,
    what ?? { kind: "click", count: 1 },
    what?.kind === "click" && what.pressed ? pressReport(what.pressed) : null
  );
  // A click that reached its page untouched is there from the start.
  const reached = reachedAt(made);
  const held: Input = { ...made, passedOnAt: reached };
  draft.inputs = [...draft.inputs, held];
  // The page holds everything after it now, by itself. A click that reached
  // it untouched has moved it already, whatever waits ahead of it.
  changeGate(draft, page, {
    holding: true,
    upTo: held.id,
    ...(reached === null ? {} : { moved: true }),
  });
  // A newer snapshot closes the previous Interaction.
  if (earlier?.stage === "settling") askSharedSnapshot(draft, earlier, held);
  else if (earlier) hurryFor(draft, earlier, held);
}

/** The report a press no click followed is recorded with, as Playwright
 * would report a click of the left button: Playwright reports nothing of
 * it, so no later report of Playwright's is taken for its own, nor gives
 * up an input before it. */
const pressReport = (
  pressed: NonNullable<Extract<HeldInput, { kind: "click" }>["pressed"]>
): InteractionReport => ({
  type: "click",
  selector: null,
  target: null,
  pressed: pressed.elements,
  values: { button: "left", modifiers: pressed.modifiers, clickCount: 1 },
});

/** A held input waits behind the read of an earlier input under way: from
 * now on that read has the time of a read a held input waits on, as the
 * input reaches the page only after it. The first input to wait gives it
 * that time; a read for a held input has it already. */
function hurryFor(draft: Draft, earlier: Input, held: Input) {
  if (!earlier.asked || !waitsOnReads(held)) return;
  if (earlier.stage === "takingBefore" && waitsOnReads(earlier)) return;
  if (heldWaits(draft, held.page, held)) return;
  draft.todo.push({
    kind: "limitAnswer",
    ask: { kind: "takeSnapshot", snapshot: earlier.asked, page: held.page },
    within: HELD_READ_LIMIT_MS,
  });
}

/** The read of a page as it arrives, while it is under way. */
const arrivingRead = (gate: PageGate) =>
  gate.arriving && "read" in gate.arriving ? gate.arriving.read : null;

/** The read of a page as it arrived is in. It is kept only while nothing
 * else of the page's document was read or started: an input that started
 * since takes a read of its own, and one of a document the page has left
 * is no read of the page. */
function arrived(
  state: Active,
  draft: Draft,
  snapshot: PageSnapshot,
  gate: PageGate,
  endedAt: number
) {
  const page = state.pages.find((open) => open.id === snapshot.page);
  const unused =
    !gate.latest &&
    !draft.inputs.some((input) => input.page === snapshot.page) &&
    // Stryker disable next-line ConditionalExpression: a page's gate goes when the page closes, so the page of an arriving read is open; the check is for the type
    page !== undefined &&
    sameDocument(page.url, snapshot.url);
  changeGate(draft, snapshot.page, {
    arriving: null,
    ...(unused ? { arrival: { id: snapshot.id, endedAt } } : {}),
  });
  if (unused)
    draft.todo.push({ kind: "timeline", add: { kind: "snapshot", snapshot } });
}

/** A snapshot is in: it is kept when an input, a wrap-up or a Continue
 * waited for it, and given to each input that did. */
function snapshotTaken(
  state: Active,
  draft: Draft,
  snapshot: PageSnapshot,
  endedAt: number
): Active {
  const owners = draft.inputs.filter((input) => input.asked === snapshot.id);
  const wrapping = wrappingUpOf(state);
  const finals = wrapping?.finals;
  const isFinal = finals?.some((final) => final.snapshot === snapshot.id);
  const gate = gateOf(draft, snapshot.page);
  const resuming = gate?.resuming === snapshot.id;
  if (gate && arrivingRead(gate) === snapshot.id) {
    arrived(state, draft, snapshot, gate, endedAt);
    return state;
  }
  // A snapshot nobody waits for is of a page or an input that is gone.
  if (owners.length === 0 && !isFinal && !resuming) return state;
  keepRead(state, draft, snapshot, endedAt, gate?.resumes === true);
  // Continue waits for it no more.
  if (resuming) changeGate(draft, snapshot.page, { resuming: null });
  for (const owner of owners) giveSnapshot(draft, owner, snapshot);
  if (!wrapping || !finals) return state;
  // The wrap-up waits for it no more.
  return {
    ...wrapping,
    finals: finals.filter((final) => final.snapshot !== snapshot.id),
  };
}

/** Keeps a read that something waited for: the timeline is told it, as
 * where recording resumes when it is, and it is its page's latest. */
function keepRead(
  state: Active,
  draft: Draft,
  snapshot: PageSnapshot,
  endedAt: number,
  resumes: boolean
) {
  draft.todo.push({
    kind: "timeline",
    add: resumes
      ? { kind: "snapshot", snapshot, resumes: true }
      : { kind: "snapshot", snapshot },
  });
  // A read of a document the page has left, as one a navigation overtook,
  // is no read of the page as it is: not of the blank page once the page is
  // at an address, nor of an address it went on from. The timeline keeps it
  // in the Visit of the document it is of, with the input that waited for it.
  const stale = state.pages.some(
    (page) => page.id === snapshot.page && !sameDocument(page.url, snapshot.url)
  );
  // A read asked before the page's latest, answered after it, is given to
  // whoever waited for it, but is no newer picture of the page.
  const latest = gateOf(draft, snapshot.page)?.latest;
  const asked = askedAs(snapshot.id);
  const older = latest ? asked < latest.asked : false;
  changeGate(draft, snapshot.page, {
    ...(stale || older
      ? {}
      : {
          latest: { id: snapshot.id, at: snapshot.at, endedAt, asked },
          moved: false,
        }),
    ...(resumes ? { resumes: false } : {}),
  });
}

/** Gives a snapshot to an input that waited for it: as its "after", or as
 * what it starts from. */
function giveSnapshot(draft: Draft, owner: Input, snapshot: PageSnapshot) {
  if (owner.stage === "takingAfter") {
    if (owner.revised) {
      // Revised meanwhile: the page is given time again.
      change(draft, owner.id, {
        stage: "settling",
        after: snapshot.id,
        asked: null,
        revised: false,
      });
      draft.todo.push(settleAfter(owner));
    } else
      change(draft, owner.id, {
        stage: "settled",
        after: snapshot.id,
        asked: null,
        ...startAt(owner, snapshot.id, snapshot.at),
      });
  } else if (owner.held.kind === "asserted") {
    // One snapshot, as the page stood when the element was picked; for one
    // placed at an earlier read, as typing after it came first, the read
    // its element is found in.
    change(
      draft,
      owner.id,
      owner.before
        ? { stage: "settled", targetRead: snapshot.id, asked: null }
        : {
            stage: "settled",
            before: snapshot.id,
            after: snapshot.id,
            passedOnAt: snapshot.at,
            asked: null,
          }
    );
  } else if (owner.held.kind === "reported") {
    // It has a snapshot to start from: now the page is given time.
    change(draft, owner.id, {
      stage: "settling",
      before: snapshot.id,
      passedOnAt: snapshot.at,
      asked: null,
    });
    draft.todo.push(settleAfter(owner));
  } else passOn(draft, owner, snapshot.id);
}

/** For an input whose page could not be read when it was reported: the
 * snapshot it ends at is where it starts too. */
const startAt = (input: Input, snapshot: SnapshotId, at: number | null) =>
  input.unread && !input.before ? { before: snapshot, passedOnAt: at } : {};

function inputPassedOn(
  draft: Draft,
  id: InputId,
  at: number,
  wrappingUp: boolean,
  answer?: DialogAnswer
) {
  const input = draft.inputs.find(
    (held) => held.id === id && held.stage === "passingOn"
  );
  if (!input) return;
  change(draft, input.id, {
    passedOnAt: at,
    ...(input.dialog && answer
      ? { dialog: { ...input.dialog, ...answer } }
      : {}),
  });
  // The lost read it starts at is no later than this.
  const latest = gateOf(draft, input.page)?.latest;
  if (latest?.lost && latest.id === input.before)
    changeGate(draft, input.page, {
      latest: {
        ...latest,
        at: Math.max(latest.at, at),
        endedAt: Math.max(latest.endedAt, at),
      },
    });
  moved(draft, input.page);
  // Typing has no "after": what it changed is the typing's report's. In a
  // wrap-up it stays under way until its page is settled, which gives its
  // report time to arrive, since nothing guarantees that the report comes
  // before the adapter tells that the key arrived: the pages go on holding
  // inputs meanwhile, so that a click right after it gets a "before" of
  // its own.
  if (input.held.kind === "typing") {
    change(draft, input.id, { stage: wrappingUp ? "settling" : "settled" });
    if (wrappingUp) draft.todo.push(settleAfter(input));
    return;
  }
  const later = draft.inputs.find(
    (held) => held.page === input.page && held.stage === "waiting"
  );
  // While an input is held, the page gets no time to settle: the next
  // input's "before" is this one's "after".
  if (later) {
    askSharedSnapshot(draft, input, later);
  } else {
    change(draft, input.id, { stage: "settling" });
    draft.todo.push({
      kind: "browser",
      ask: { kind: "waitForSettled", page: input.page, input: input.id },
    });
  }
}

/** The page opened a dialog as a held input reached it: the input has
 * reached its page, and keeps the first dialog it opened. */
function dialogOpened(
  draft: Draft,
  {
    input: id,
    at,
    dialog,
    answer,
  }: Extract<Happening, { kind: "dialogOpened" }>
) {
  const input = draft.inputs.find(
    (held) => held.id === id && held.stage === "passingOn"
  );
  if (!input) return;
  change(draft, input.id, {
    passedOnAt: input.passedOnAt ?? at,
    dialog: {
      ...(input.dialog ?? { ...dialog, answer: "unanswered" }),
      ...answer,
    },
    dialogOpen: true,
  });
}

/** An input whose dialog is open is waited for no more: its passing on is
 * answered only once the person answers the dialog, and nothing of its
 * page can be read until then. It ends here, with no "after", its dialog
 * unanswered. */
function leaveDialogsOpen(draft: Draft) {
  for (const input of draft.inputs) {
    if (input.stage !== "passingOn" || !input.dialogOpen) continue;
    // Typing still waits for its page to settle, as in inputPassedOn: its
    // report may be on its way, and the pages hold inputs until it comes.
    if (input.held.kind === "typing") {
      change(draft, input.id, { stage: "settling" });
      draft.todo.push(settleAfter(input));
    } else change(draft, input.id, { stage: "settled", asked: null });
  }
}

/** The wait asked for after an input is over. */
function pageSettled(
  state: Active,
  draft: Draft,
  page: PageId,
  id: InputId | ArrivalId
) {
  const arriving = gateOf(draft, page)?.arriving;
  // A page that arrived is read once it is settled, while recording.
  if (arriving && "settle" in arriving && arriving.settle === id) {
    changeGate(draft, page, {
      arriving:
        state.phase === "recording"
          ? { read: askSnapshot(draft, page, false) }
          : null,
    });
    return;
  }
  const input = draft.inputs.find(
    (held) => held.id === id && held.stage === "settling"
  );
  // A wait that was cut short ends too: nothing waits for it any more.
  if (!input) return;
  // Typing needs no read of its own: what it changed is its report's.
  if (input.held.kind === "typing")
    return change(draft, input.id, { stage: "settled" });
  change(draft, input.id, {
    stage: "takingAfter",
    asked: askSnapshot(draft, input.page, heldWaits(draft, input.page)),
  });
}

/**
 * Playwright revised the Interaction it reported last on the page. Typing's
 * text follows each revision; what it changed is still measured from the
 * picture of its first report. A fill that is final already takes only the
 * text, while Playwright reported nothing newer on the page. One Playwright
 * reported before Record or Continue is new to this stretch of recording,
 * as typing more into a field typed in before a pause: it is a fill of its
 * own.
 */
function interactionRevised(
  state: Active,
  draft: Draft,
  page: PageId,
  report: InteractionReport
) {
  moved(draft, page);
  const open = draft.inputs.findLast(
    (input) =>
      input.page === page && input.held.kind === "reported" && !input.elsewhere
  );
  const gate = gateOf(draft, page);
  if (!open) {
    if (gate?.lastFill) {
      if (gate.lastFill.type === report.type)
        draft.todo.push({
          kind: "timeline",
          add: { kind: "text", key: gate.lastFill.key, report },
        });
      return;
    }
    if (
      !gate?.reported &&
      REPORTED_ONLY.has(report.type) &&
      state.pages.some((open) => open.id === page)
    ) {
      changeGate(draft, page, { reported: true });
      knownFromReport(draft, page, report);
    }
    return;
  }
  // Stryker disable next-line OptionalChaining: an input known from its report has one; the check is for the type
  const reportedAs = open.report?.type;
  if (reportedAs !== report.type) return;
  change(draft, open.id, {
    // Stryker disable next-line OptionalChaining: an input known from its report has one; the check is for the type
    report: revisedReport(open.report!, report),
    // It holds the whole text: no key is missing any more.
    textLost: undefined,
  });
  if (open.stage === "takingAfter") change(draft, open.id, { revised: true });
  if (open.stage === "settled") {
    change(draft, open.id, { stage: "settling" });
    draft.todo.push(settleAfter(open));
  }
}

/** A revision of a report, with the first report's target, and so with
 * what the first could not read of it: the revision says only what it read
 * of the rest. */
function revisedReport(
  first: InteractionReport,
  revision: InteractionReport
): InteractionReport {
  const { incomplete = [], detail, ...rest } = revision;
  const targetUnread = first.incomplete?.includes("targetRef") ?? false;
  const parts = [
    ...(targetUnread ? (["targetRef"] as const) : []),
    ...incomplete.filter((part) => part !== "targetRef"),
  ];
  const why = targetUnread
    ? first.detail
    : parts.length > 0
      ? detail
      : undefined;
  return {
    ...rest,
    target: first.target,
    ...(parts.length > 0 ? { incomplete: parts } : {}),
    ...(why === undefined ? {} : { detail: why }),
  };
}

/** Playwright reported a Recorded Assertion, or an Interaction: an input the
 * gate never holds, or the report of a held input. Any other is not recorded. */
function interactionReported(
  state: Active,
  draft: Draft,
  { page, report, of }: Extract<BrowserSignal, { kind: "interactionReported" }>
) {
  // A revision from now on is of this report, not of a fill before it.
  changeGate(draft, page, { reported: true, lastFill: null });
  if (report.type === ASSERTED) return asserted(draft, page, report);
  const kind = heldKindOf(report);
  if (kind !== null) return reportOfHeld(state, draft, page, report, kind, of);
  if (REPORTED_ONLY.has(report.type)) knownFromReport(draft, page, report);
}

/** The mouse button of a held click, as Playwright's report names it. */
const buttonOf = (input: Input) =>
  input.held.kind === "click" ? (input.held.button ?? "left") : undefined;

/** Whether a report can be a held click's. A click's report names its
 * button. A check's and an uncheck's names none: Playwright reports a left
 * click and a middle click on a checkbox or a radio that way. */
const reportsClickOf = (input: Input, reported: InteractionReport) =>
  reported.type === "click"
    ? buttonOf(input) === (reported.values["button"] ?? "left")
    : buttonOf(input) !== "right";

/** The report a held click is saved with. A middle click toggles no
 * checkbox: what Playwright reports of it as a check or an uncheck is saved
 * as the middle click it was. */
const asHeld = (input: Input, reported: InteractionReport) =>
  buttonOf(input) === "middle" && reported.type !== "click"
    ? {
        ...reported,
        type: "click",
        values: { ...reported.values, button: "middle", clickCount: 1 },
      }
    : reported;

/** The report of an input of a kind the gate holds. */
function reportOfHeld(
  state: Active,
  draft: Draft,
  page: PageId,
  reported: InteractionReport,
  kind: HeldInput["kind"],
  of: InputId | undefined
) {
  // Reports come in the order of the inputs: this one belongs to the oldest
  // input of its page and its kind that has none, if that input is on its
  // way. A click's is a click of its button: a middle click's report is
  // never a left click's, and a check is no right click's. One the adapter
  // names is of that click (`of`).
  const input = draft.inputs.find(
    (held) =>
      held.page === page &&
      held.report === null &&
      held.joins === null &&
      (of
        ? held.id === of
        : held.held.kind === kind &&
          (kind !== "click" || reportsClickOf(held, reported)))
  );
  if (!input) {
    // A click or a key made while the recorder wraps up, once the pages no
    // longer hold inputs back: recording ends when "Paused" shows, so it is
    // recorded from Playwright's report alone. A click of count zero is a
    // key's or a label's, recorded with that key.
    if (
      state.phase === "wrappingUp" &&
      reported.values["clickCount"] !== 0 &&
      state.pages.some((open) => open.id === page)
    )
      knownFromReport(draft, page, reported);
    return;
  }
  // An input its page still holds back cannot be reported yet. A click
  // that reached its page untouched can, whatever it waits for.
  if (heldBack(input)) return;
  // A key pressed with nothing focused has no target, whatever element
  // Playwright names for it.
  // Stryker disable next-line ConditionalExpression: only a press says that nothing was focused; the check is for the type
  const press = input.held.kind === "press" ? input.held : null;
  const report = press?.nothingFocused
    ? { ...reported, target: null }
    : asHeld(input, reported);
  change(draft, input.id, { report });
  coverFollowingClicks(draft, input, report);
  giveUpEarlier(
    draft,
    input.page,
    draft.inputs.findIndex((held) => held.id === input.id),
    input.passedOnAt
  );
}

/**
 * An input known from its report only starts from its page's latest
 * snapshot, or takes one when there is none. It ends where the next held
 * input of its page starts; with none, once the page is settled and no
 * held input of the page is under way.
 */
function carryOnReported(draft: Draft, id: InputId) {
  const index = draft.inputs.findIndex((input) => input.id === id);
  const input = draft.inputs[index]!;
  if (input.held.kind !== "reported") return;
  if (input.stage !== "waiting" && input.stage !== "settling") return;
  // Without a start it is waiting, and may find one now. One whose page
  // could not be read looks for none: it starts where it ends.
  if (!input.before && !input.unread && !startReported(draft, index)) return;
  endReported(draft, index);
}

/**
 * Finds the start of an input known from its report only: its page's latest
 * snapshot. Returns whether it has one now. It has none yet while an
 * earlier input of its page has no "after", and while a snapshot is taken
 * for it.
 */
function startReported(draft: Draft, index: number): boolean {
  const input = draft.inputs[index]!;
  const earlier = draft.inputs
    .slice(0, index)
    .filter((before) => before.page === input.page);
  // A key the page held whose read ran out starts the typing at a lost
  // read; this waits for the key to reach the page, which is its moment.
  const lostStart = gateOf(draft, input.page)?.latest;
  if (
    lostStart?.lost &&
    earlier.some(
      (key) => key.stage === "passingOn" && key.before === lostStart.id
    )
  )
    return false;
  // The inputs of its page ahead of it that have no "after" yet. A key the
  // page held gives none: it is the typing's.
  let ahead = earlier.filter(
    (before) => before.stage !== "settled" && before.held.kind !== "typing"
  );
  // An assertion whose one read is still being taken when this is reported
  // would have it start after its first key: the page let it through. The
  // assertion is placed at the page as it was last read, and this starts
  // there too; the assertion still finds the element it picked in its own
  // read, when that comes (`targetRead`).
  const latest = gateOf(draft, input.page)?.latest;
  const reading = ahead.filter(
    (before) =>
      before.held.kind === "asserted" && before.stage === "takingBefore"
  );
  if (
    latest &&
    reading.length > 0 &&
    ahead.every(
      (before) => before.held.kind === "reported" || reading.includes(before)
    )
  ) {
    for (const assertion of reading)
      change(draft, assertion.id, {
        before: latest.id,
        after: latest.id,
        passedOnAt: latest.at,
      });
    ahead = ahead.filter((before) => !reading.includes(before));
  }
  // It starts from the "after" of an input the pages held, and from an
  // assertion's one snapshot: it waits for that. A held input that is
  // still on its way hands it its snapshot when it arrives.
  if (ahead.some((before) => before.held.kind !== "reported")) return false;
  // An earlier input known from its report only that has no "after" yet
  // ends where this one starts: one snapshot is both, as between two held
  // inputs. Starting from the page's latest snapshot instead would give the
  // two one "before", and the earlier one an "after" that is later than
  // this one's "before".
  const open = ahead.at(-1);
  if (open) {
    shareWithOpen(draft, open, input);
    return false;
  }
  if (!latest) {
    change(draft, input.id, {
      // Stryker disable next-line StringLiteral: no rule reads this stage of an input no page held; it is only no longer "waiting", as with any other name
      stage: "takingBefore",
      asked: askSnapshot(draft, input.page, false),
    });
    return false;
  }
  change(draft, input.id, { before: latest.id, passedOnAt: latest.at });
  return true;
}

/** An input known from its report only starts where an earlier one that is
 * still open ends, when that one has a start itself. */
function shareWithOpen(draft: Draft, open: Input, input: Input) {
  // A snapshot of it that is under way is its last: what revised it
  // meanwhile gets no further wait, and this one starts from that snapshot
  // when it is in. One that has no start of its own yet is waited for.
  change(draft, open.id, { revised: false });
  if (open.stage === "settling") askSharedSnapshot(draft, open, input);
}

/** Ends an input known from its report only where the next held input of
 * its page starts; with none, once the page is settled and no held input
 * of the page is under way. */
function endReported(draft: Draft, index: number) {
  const input = draft.inputs[index]!;
  const next = draft.inputs
    .slice(index + 1)
    .find(
      (later) =>
        later.page === input.page &&
        later.held.kind !== "typing" &&
        later.held.kind !== "reported"
    );
  if (next?.before) {
    change(draft, input.id, {
      stage: "settled",
      after: next.before,
      ...startAt(input, next.before, next.passedOnAt),
    });
    return;
  }
  if (next?.stage === "takingBefore") {
    change(draft, input.id, { stage: "takingAfter", asked: next.asked });
    return;
  }
  if (next || input.stage === "settling" || underWay(draft, input.page)) return;
  change(draft, input.id, { stage: "settling" });
  draft.todo.push(settleAfter(input));
}

/** An input known from Playwright's report only. It happened before every
 * input its page still holds back, and before a click that reached the
 * page untouched whose report has not come: Playwright reports in order.
 * And after everything reported before it. */
function knownFromReport(
  draft: Draft,
  page: PageId,
  report: InteractionReport
) {
  moved(draft, page);
  let place = draft.inputs.findIndex(
    (input) =>
      input.page === page &&
      // What was reported before it came first: an assertion, and an input
      // known from its report that still waits for its start.
      heldByItsPage(input) &&
      (input.stage === "waiting" ||
        input.stage === "takingBefore" ||
        (reachedAt(input) !== null && input.report === null))
  );
  if (place < 0) place = draft.inputs.length;
  giveUpEarlier(draft, page, place);
  draft.inputs = [
    ...draft.inputs.slice(0, place),
    // Its start is found as it carries on.
    newInput(
      `reported_${++draft.reportedOnly}` as InputId,
      page,
      { kind: "reported" },
      report
    ),
    ...draft.inputs.slice(place),
  ];
}

/** Playwright reports in the order inputs reached the page: the inputs of
 * a page held before the `index`th that have no report yet will get none,
 * but for one that has not reached the page yet, or reached it after the
 * reported one, which reached it at `reached`. Such an input is in another
 * document than a click that reached the page untouched. */
function giveUpEarlier(
  draft: Draft,
  page: PageId,
  index: number,
  reached: number | null = null
) {
  for (const earlier of draft.inputs.slice(0, index))
    // A click another one's report covers has none either: it goes with
    // the click that covers it, whatever is said of it here.
    if (
      earlier.page === page &&
      earlier.report === null &&
      !heldBack(earlier) &&
      !(
        reached !== null &&
        earlier.passedOnAt !== null &&
        earlier.passedOnAt > reached
      )
    )
      change(draft, earlier.id, { unreported: true });
}

const settleAfter = (input: Input): ToDo => ({
  kind: "browser",
  ask: { kind: "waitForSettled", page: input.page, input: input.id },
});

/**
 * Lets inputs reach a page that holds what follows, once nothing of it is
 * under way and it has a snapshot to start from. A page that no longer
 * holds inputs back lets them through by itself once nothing it held
 * waits to be passed on.
 */
function letThrough(draft: Draft) {
  for (const gate of draft.gates) {
    const held = draft.inputs.some(
      (input) =>
        input.page === gate.page &&
        input.held.kind !== "reported" &&
        input.stage !== "settled"
    );
    if (!gate.holding || held) continue;
    if (!gate.latest) continue;
    changeGate(draft, gate.page, { holding: false });
    draft.todo.push({
      kind: "browser",
      ask: { kind: "letInputsThrough", page: gate.page, upTo: gate.upTo },
    });
  }
}

/**
 * Accounts for inputs whose reports Playwright combined, so the engine
 * still waits for their snapshots. The timeline matches reports written separately.
 */
function coverFollowingClicks(
  draft: Draft,
  head: Input,
  report: InteractionReport
) {
  const count = report.values["clickCount"];
  if (typeof count !== "number") return;
  let last = clickCountOf(head);
  // Stryker disable next-line ConditionalExpression: a report with a count is a click's, and so is its input; the check is for the type
  if (last === null) return;
  const following = draft.inputs
    .slice(draft.inputs.findIndex((input) => input.id === head.id) + 1)
    .filter((input) => input.page === head.page);
  for (const input of following) {
    // The run of clicks ends at the first input that is not the next click
    // of it, and at the reported count. Reports come in order, so no input
    // after the head has a report or is covered already.
    if (clickCountOf(input) !== last + 1 || last + 1 > count) break;
    change(draft, input.id, { joins: head.id });
    last += 1;
  }
}

/** The count of a held click; null for any other input. */
const clickCountOf = (input: Input) =>
  // Stryker disable next-line ConditionalExpression: no other input has a count, so it reads as none either way
  input.held.kind === "click" ? input.held.count : null;

const settle = (draft: Draft): Flow => ({
  inputs: draft.inputs,
  snapshotsAsked: draft.snapshotsAsked,
  gates: draft.gates,
  reportedOnly: draft.reportedOnly,
});

/** What follows from a recording's state as it now stands, whatever
 * happened: the next input of a free page starts, an input with everything
 * it needs is written down, and a wrap-up that has all it waited for saves. */
function proceed(
  state: Active,
  done: readonly ToDo[],
  /** Playwright's recorder was just confirmed off. */
  reportsOff = false
): Step {
  const draft: Draft = {
    // An input with no "before", as one whose page went away before it was
    // read, is not recorded. It was kept until its report came, so that no
    // later input took the report for its own: now it is let go.
    inputs: state.inputs.filter(
      (input) =>
        input.stage !== "settled" ||
        !input.report ||
        input.before ||
        input.leftOut
    ),
    snapshotsAsked: state.snapshotsAsked,
    gates: state.gates,
    reportedOnly: state.reportedOnly,
    todo: [...done],
  };
  // Over before startNext, so that the input after it starts now.
  if (state.phase === "wrappingUp") leaveDialogsOpen(draft);
  startNext(draft);
  for (const input of draft.inputs) carryOnReported(draft, input.id);
  // Typing that reached its page is done with.
  draft.inputs = draft.inputs.filter(
    (input) => input.held.kind !== "typing" || input.stage !== "settled"
  );
  return state.phase === "recording"
    ? goOnRecording(state, draft)
    : goOnWrappingUp(state, draft, reportsOff);
}

/** Whether an input of a page known from its report only has no "after"
 * yet. */
const openReported = (draft: Draft, page: PageId) =>
  draft.inputs.some(
    (input) =>
      input.page === page &&
      input.held.kind === "reported" &&
      input.stage !== "settled"
  );

/** Starts the next held input of every page that has none under way. */
function startNext(draft: Draft) {
  for (const page of new Set(draft.inputs.map((input) => input.page))) {
    const next = underWay(draft, page);
    if (next?.stage !== "waiting") continue;
    // Stryker disable next-line OptionalChaining: a page that held an input has a gate; the check is for the type
    const latest = gateOf(draft, page)?.latest;
    const start = reachedAt(next) === null ? null : startOf(draft, next);
    const pressed = pressedAt(next);
    // Typing needs no "before" once the page has a snapshot to start from.
    if (next.held.kind === "typing" && latest) passOn(draft, next);
    // A click that reached its page untouched starts from the page's
    // latest snapshot: one taken now would show what the click did, as the
    // latest one does when an input before it ended after the click came.
    // Not while an input known from its report is still open, as typing
    // just before it: that one ends at a snapshot taken now, with all it
    // did.
    else if (start && !openReported(draft, page)) {
      // That read was taken before the press only if it ended before the
      // press was heard, two times on one clock, unlike the order in which
      // their messages come: a read that ended while the button was down,
      // or with no press heard, may show what the press did (#1537).
      if (pressed !== null && start.endedAt < pressed)
        change(draft, next.id, { startsBeforeItsPress: true });
      passOn(draft, next, start.id);
    } else
      change(draft, next.id, {
        stage: "takingBefore",
        asked: askSnapshot(draft, page, heldWaits(draft, page)),
      });
  }
}

/** What follows while recording: what is complete is written down, a page
 * with nothing under way is let through, and Assert visibility that waited
 * is asked for. */
function goOnRecording(
  state: Extract<LifecycleState, { phase: "recording" }>,
  draft: Draft
): Step {
  writeDown(draft, false);
  letThrough(draft);
  return {
    state: { ...state, ...settle(draft), picking: pickNow(state, draft) },
    todo: draft.todo,
  };
}

/** What follows while wrapping up: the last snapshots once nothing is under
 * way, then Playwright's recorder switched off, then what the wrap-up leads
 * to. */
function goOnWrappingUp(
  state: Extract<LifecycleState, { phase: "wrappingUp" }>,
  draft: Draft,
  reportsOff: boolean
): Step {
  // While the recorder wraps up, an input known from its report only can
  // still be revised, as typing goes on until "Paused" shows: it is written
  // at the last, when nothing newer can be reported.
  const nothingNewer = reportsOff || endsRecorder(state.then);
  const settled = draft.inputs.every((input) => input.stage === "settled");
  // The pages stop holding inputs back once no input is under way: what was
  // given before then is recorded as while recording.
  const gateOffAsked = state.gateOffAsked || settled;
  if (!state.gateOffAsked && settled) draft.todo.push(holdNoMore);
  const finals = finalReads(state, draft, settled);
  // The last snapshots may be in just now, as when no page is left.
  writeDown(draft, finals?.length === 0 && nothingNewer);
  const next = { ...state, ...settle(draft), gateOffAsked, finals };
  if (stillWrappingUp(next, draft)) return { state: next, todo: draft.todo };
  // A recorder that ends is let go with its browser. One that lives on has
  // Playwright's recorder switched off first: it is not recording any more.
  if (nothingNewer) return wrappedUp(next, draft.todo);
  return {
    state: { ...next, switchingOff: true },
    todo: [
      ...draft.todo,
      { kind: "browser", ask: { kind: "reportInteractions", on: false } },
    ],
  };
}

/** The last reads of a wrap-up: asked once, of every page, when the pages
 * hold nothing back and no input is under way, to pick up what changed
 * after the last Interaction. */
function finalReads(
  state: Extract<LifecycleState, { phase: "wrappingUp" }>,
  draft: Draft,
  settled: boolean
) {
  // A snapshot is marked in the trace, which a Finish pressed at once may
  // not have started yet.
  const ready =
    state.gateOff && state.finals === null && !state.traceStarting && settled;
  if (!ready) return state.finals;
  return state.pages.map((page) => ({
    page: page.id,
    snapshot: askSnapshot(draft, page.id, false),
  }));
}

/** Whether a wrap-up still waits: for its last reads, for an input that is
 * not done, for Playwright's recorder to be off, or for the trace to be
 * thrown away. */
const stillWrappingUp = (
  state: Extract<LifecycleState, { phase: "wrappingUp" }>,
  draft: Draft
) =>
  state.finals?.length !== 0 ||
  draft.inputs.some((input) => !awaitsTheLast(input)) ||
  state.switchingOff ||
  state.discardingTrace;

const holdNoMore: ToDo = {
  kind: "browser",
  ask: { kind: "holdInputs", on: false },
};

/** Whether a wrap-up ends the recorder: Playwright's recorder is then let
 * go with the browser, and never switched off. */
const endsRecorder = (then: AfterWrapUp) =>
  then === "save" || then === "clearAndEnd";

/** An input known from its report only that has all it needs, and waits to
 * be written at the last. */
const awaitsTheLast = (input: Input) =>
  input.held.kind === "reported" && input.stage === "settled";

/**
 * Writes down every input that has all it needs, in the order of the
 * inputs. `last`: nothing newer can happen any more, so an input known from
 * its report only is written too. Until then such an input shows as it
 * stands, once it has its start and every earlier input of its page shows:
 * the timeline is told it again whenever its text or its latest read
 * changes.
 */
function writeDown(draft: Draft, last: boolean) {
  for (const input of draft.inputs) {
    if (input.leftOut) {
      if (!behindUnwritten(draft, input)) writeGap(draft, input, input.leftOut);
      continue;
    }
    if (input.stage === "settled" && input.unreported) {
      draft.inputs = draft.inputs.filter((held) => held.id !== input.id);
      continue;
    }
    const { report, before } = input;
    if (!report || !before) continue;
    const covered = draft.inputs.filter((held) => held.joins === input.id);
    const complete =
      input.stage === "settled" &&
      (last || !mayBeRevised(draft, input)) &&
      !behindUnwritten(draft, input) &&
      covered.every((held) => held.stage === "settled");
    if (input.held.kind === "reported") {
      showOrWrite(draft, input, complete);
      continue;
    }
    if (!complete) continue;
    draft.todo.push({
      kind: "timeline",
      add: {
        kind: "interaction",
        interaction: written(input, report, before, covered),
      },
    });
    draft.inputs = draft.inputs.filter(
      (held) => held.id !== input.id && held.joins !== input.id
    );
  }
}

/** An input the pages held, with its report and its "before", as the
 * timeline is told it. */
function written(
  input: Input,
  report: InteractionReport,
  before: SnapshotId,
  covered: readonly Input[]
): RecordedInteraction {
  return {
    page: input.page,
    report,
    before,
    ...(covered.length && report.heldClick
      ? { coveredClicks: covered.length }
      : {}),
    // The clicks its report covers end where the last of them does.
    after: covered.length ? covered.at(-1)!.after : input.after,
    at: input.passedOnAt ?? 0,
    ...(input.targetRead ? { targetRead: input.targetRead } : {}),
    ...(input.startsBeforeItsPress ? { startsBeforeItsPress: true } : {}),
    ...(input.dialog ? { dialog: input.dialog } : {}),
  };
}

/** An input left out, as the timeline is told its Recording Gap: what it
 * was, as far as its report or the page that held it says. */
function writeGap(draft: Draft, input: Input, { at }: { at: number | null }) {
  const { report, held } = input;
  const missed: MissedInput | undefined = report
    ? missedOf(report)
    : held.kind === "click" || held.kind === "press"
      ? { type: held.kind }
      : undefined;
  draft.todo.push({
    kind: "timeline",
    add: {
      kind: "gap",
      page: input.page,
      ...(input.before ? { before: input.before } : {}),
      ...(at === null ? {} : { at }),
      ...(missed ? { missed } : {}),
    },
  });
  draft.inputs = draft.inputs.filter((held) => held.id !== input.id);
}

/** The name the timeline knows a fill by while it shows. */
const fillKey = (input: Input) => `${input.before}:${input.id}`;

/**
 * Shows an input known from its report only as it stands, or writes it
 * when it is final. A final one is let go; a revision Playwright sends of it
 * later sets its text, unless a newer input of its page has a report.
 */
function showOrWrite(draft: Draft, input: Input, final: boolean) {
  const report = input.report!;
  const told = input.told;
  const changed = !told || told.after !== input.after || told.report !== report;
  if (!final && (!changed || behindUnshown(draft, input))) return;
  // The final one is told even when it changed nothing since: it is what
  // the recording keeps.
  draft.todo.push({
    kind: "timeline",
    add: {
      kind: "interaction",
      key: fillKey(input),
      interaction: {
        page: input.page,
        report,
        before: input.before!,
        after: input.after,
        at: input.passedOnAt ?? 0,
        ...(input.unread ? { afterOnly: true } : { beforeFromReport: true }),
        ...(input.textLost ? { textLost: input.textLost } : {}),
      },
    },
  });
  if (!final) {
    change(draft, input.id, { told: { after: input.after, report } });
    return;
  }
  draft.inputs = draft.inputs.filter((held) => held.id !== input.id);
  const newer = draft.inputs.some(
    (other) => other.page === input.page && other.report !== null
  );
  changeGate(draft, input.page, {
    lastFill: newer ? null : { key: fillKey(input), type: report.type },
  });
}

/** An earlier input of its page does not show yet: one that shows comes
 * after it. */
const behindUnshown = (draft: Draft, input: Input) =>
  draft.inputs
    .slice(
      0,
      draft.inputs.findIndex((held) => held.id === input.id)
    )
    .some(
      (held) =>
        held.page === input.page &&
        !held.joins &&
        held.held.kind !== "typing" &&
        (held.held.kind !== "reported" || held.told === null)
    );

/** An input known from its report only may still be revised: it is written
 * once something newer happened on its page, or at the last. */
const mayBeRevised = (draft: Draft, input: Input) =>
  input.held.kind === "reported" &&
  !draft.inputs
    .slice(draft.inputs.indexOf(input) + 1)
    .some((later) => later.page === input.page && later.held.kind !== "typing");

/** Entries keep the order of the inputs: an earlier input of the page that
 * is not written down yet goes first. */
const behindUnwritten = (draft: Draft, input: Input) =>
  draft.inputs
    .slice(0, draft.inputs.indexOf(input))
    .some(
      (held) =>
        held.page === input.page && !held.joins && held.held.kind !== "typing"
    );

function wrappedUp(
  state: Extract<LifecycleState, { phase: "wrappingUp" }>,
  todo: readonly ToDo[]
): Step {
  const { pages } = state;
  switch (state.then) {
    case "save":
      return save(state, todo);
    case "pause":
      return {
        state: { phase: "paused", pages, snapshotsAsked: state.snapshotsAsked },
        todo,
      };
    case "clear":
    case "clearAndEnd":
      // Thrown away once the trace is gone, not before: the recorder takes
      // no Record meanwhile.
      return {
        state: { ...state, discardingTrace: true },
        todo: [...todo, discardTrace],
      };
  }
}

/**
 * The give-up's one rule, for every input still under way, in order: one
 * with a "before" ends at a read the timeline is told was lost, and is
 * written without its Change Tree, as when that read runs out; one with no
 * "before" is left out, a Recording Gap at its place, and holds nothing
 * behind it back. The inputs of a page end at one lost read.
 */
function endAtLostReads(
  state: Extract<LifecycleState, { phase: "wrappingUp" }>,
  draft: Draft
) {
  const lost = new Map<PageId, LostRead>();
  for (const input of draft.inputs) {
    if (input.stage === "settled") continue;
    if (!input.before) {
      leaveOut(draft, input);
      continue;
    }
    // An assertion placed at the page's latest read stands there: its read
    // carries no changes. Typing with an "after" from before a revision has
    // no end yet, and ends at the lost read as any other.
    if (input.held.kind === "asserted" && input.after) {
      change(draft, input.id, { stage: "settled", asked: null });
      continue;
    }
    const read = lost.get(input.page) ?? {
      page: input.page,
      url: state.pages.find((page) => page.id === input.page)?.url,
      at: input.passedOnAt ?? 0,
      // It stands for a read asked now, after all others.
      asked: draft.snapshotsAsked,
      id: null,
    };
    lost.set(input.page, read);
    change(draft, input.id, {
      stage: "settled",
      asked: null,
      after: lostId(draft, read),
    });
  }
}

/**
 * The wrap-up's time limit has passed: whatever is still owed is left out
 * of the recording, and what is complete is written. A click that is still
 * held back is the page's all the same, and is passed on. Nothing is waited
 * for any more.
 */
function giveUp(state: Extract<LifecycleState, { phase: "wrappingUp" }>): Step {
  // What is owed is only the trace, and it has its own answer.
  if (state.discardingTrace) return stay(state);
  // What has all it needs is written all the same; what is owed something
  // is in nobody's way any more. An input that still waits for its report
  // cannot be written: a click or a key press left out so is a
  // Recording Gap. Typing has no step of its own, a click another one's
  // report covers goes with that one, and one whose report is not coming
  // was left out already.
  const gap = (input: Input) =>
    input.report === null &&
    heldByItsPage(input) &&
    input.held.kind !== "typing" &&
    !input.joins &&
    !input.unreported;
  const draft: Draft = {
    inputs: state.inputs.filter((input) => input.report !== null || gap(input)),
    snapshotsAsked: state.snapshotsAsked,
    gates: state.gates,
    reportedOnly: state.reportedOnly,
    todo: [],
  };
  for (const input of draft.inputs) if (!input.report) leaveOut(draft, input);
  endAtLostReads(state, draft);
  writeDown(draft, true);
  const todo = [
    ...draft.todo,
    ...(state.gateOffAsked ? [] : [holdNoMore]),
    ...release(state.inputs),
  ];
  const livesOn = state.then === "pause" || state.then === "clear";
  if (livesOn && !state.switchingOff)
    todo.push({
      kind: "browser",
      ask: { kind: "reportInteractions", on: false },
    });
  // The lost reads it told are named: what follows names its reads after.
  return wrappedUp({ ...state, snapshotsAsked: draft.snapshotsAsked }, todo);
}

/** Whether a page held the input back: only such an input can be passed on.
 * An assertion and an input known from its report were never held. */
const heldByItsPage = (input: Input) =>
  input.held.kind !== "asserted" && input.held.kind !== "reported";

function release(inputs: readonly Input[]): ToDo[] {
  return inputs
    .filter(
      (input) =>
        heldByItsPage(input) &&
        reachedAt(input) === null &&
        (input.stage === "waiting" || input.stage === "takingBefore")
    )
    .map((input) => ({
      kind: "browser",
      ask: { kind: "passOn", input: input.id },
    }));
}

/**
 * The browser could not carry out a request, and no other answer to it
 * comes. Nothing may wait for one: each request has what follows when it
 * breaks.
 */
function failed(
  state: LifecycleState,
  request: Exclude<BrowserRequest, { kind: "saveStorage" }>,
  reason: string
): Step {
  switch (request.kind) {
    case "reportInteractions":
    case "holdInputs":
      return request.on
        ? cannotStart(state, request, reason)
        : switchedOff(state, request.kind);
    case "waitForSettled":
      // The wait is over: the page is read as it is.
      return step(state, {
        kind: "pageSettled",
        page: request.page,
        input: request.input,
      });
    case "takeSnapshot":
    case "passOn":
      return unanswered(state, request);
    case "stopTrace":
      // A trace that cannot be had is no reason to lose the recording: the
      // package is written without one. A trace that is thrown away anyway
      // is not missed, and its recording is over all the same.
      return request.keep ? writePackage(state, null) : traceGone(state);
    case "startTrace":
      return traceNotStarted(state, request, reason);
    // Every kind of input.
    // Stryker disable next-line ConditionalExpression: without its own line it falls to the next case, which asks nothing either
    case "letInputsThrough":
      // The page goes on holding what follows: each key it holds is told
      // of, passed on, and lets the page through once more.
      return stay(state);
    // Assert visibility.
    case "pick":
      // Picking that cannot start is off; picking that cannot be left
      // counts as left, as switching Playwright's recorder off does.
      return request.on ? pickingChanged(state, false, false) : stay(state);
    case "highlight":
      // Nothing is drawn: there is nothing to clear.
      return request.target
        ? answerHighlight(state, request.highlight, "notFound")
        : stay(state);
  }
}

/** Switching off cannot be confirmed, and nothing better can be had: it
 * counts as done. A click a page holds back all the same is passed on when
 * it tells of it, and a report that comes all the same is ignored. */
const switchedOff = (
  state: LifecycleState,
  what: "reportInteractions" | "holdInputs"
) =>
  stepOf(
    state,
    what === "holdInputs"
      ? { kind: "inputsHeld", on: false }
      : { kind: "reportingInteractions", on: false }
  );

/** The trace could not be started. Without its trace the recording would
 * have no snapshots to open: it does not start. A wrap-up that began
 * meanwhile goes on without it: it waited for the trace only to mark
 * snapshots in it. */
const traceNotStarted = (
  state: LifecycleState,
  request: Extract<BrowserRequest, { kind: "startTrace" }>,
  reason: string
) =>
  state.phase === "wrappingUp"
    ? stepOf(state, { kind: "traceStarted" })
    : cannotStart(state, request, reason);

/**
 * Recording cannot start: Playwright's recorder does not report, or the
 * pages do not hold inputs back. After Continue the recorder is paused
 * again, with what it recorded, and Continue is answered "ignored". After
 * Record there is nothing to go back to that could record: the recorder
 * ends "failed", and says why.
 */
function cannotStart(
  state: LifecycleState,
  request: Extract<
    BrowserRequest,
    { kind: "reportInteractions" | "holdInputs" | "startTrace" }
  >,
  reason: string
): Step {
  const recording = recordingOf(state);
  if (!recording?.starting) return stay(state);
  const ignored: ToDo = { kind: "replyDeferred", result: "ignored" };
  if (!recording.resumed) {
    const outcome: RecordingOutcome = {
      kind: "failed",
      reason: `Recording could not start. ${reason}`,
    };
    // A trace that was started is thrown away first, as nothing was
    // recorded: the storage state is saved once it is gone.
    if (recording.traceStarting || !recording.savesStorage)
      return ending(recording, outcome, [ignored]);
    return {
      state: {
        phase: "ending",
        pages: recording.pages,
        outcome,
        discardingTrace: true,
      },
      todo: [ignored, discardTrace],
    };
  }
  return {
    state: {
      phase: "paused",
      pages: recording.pages,
      snapshotsAsked: recording.snapshotsAsked,
    },
    todo: [
      ...release(recording.inputs),
      // What Continue had switched on is switched off again.
      ...(request.kind === "holdInputs"
        ? ([
            { kind: "browser", ask: { kind: "holdInputs", on: false } },
            { kind: "browser", ask: { kind: "reportInteractions", on: false } },
          ] satisfies ToDo[])
        : []),
      ignored,
    ],
  };
}

/** The read that ran out, as those who waited for it end or start at it. */
type LostRead = {
  readonly page: PageId;
  /** The address the page is at as the read is given up. */
  readonly url: string | undefined;
  /** The latest moment known of the page: no later than the read. */
  readonly at: number;
  /** The place of the read that ran out among the reads asked. */
  readonly asked: number;
  id: SnapshotId | null;
};

/**
 * The read that ran out as a read the timeline is told was lost, at once,
 * in the Visit of the document the page is at: so it holds its place before
 * any step that ends or starts at it is told. It has no moment of its own.
 * It is the page's latest, as a read the timeline could not keep is, and
 * typing after it starts there, unless a read asked after the one that ran
 * out is in: that one shows the page as it stands.
 */
function lostId(draft: Draft, lost: LostRead): SnapshotId {
  if (lost.id) return lost.id;
  const id = nextSnapshotId(draft);
  lost.id = id;
  if (lost.url !== undefined)
    draft.todo.push({
      kind: "timeline",
      add: { kind: "unread", snapshot: { id, page: lost.page, url: lost.url } },
    });
  const latest = gateOf(draft, lost.page)?.latest;
  if (!latest || lost.asked >= latest.asked)
    changeGate(draft, lost.page, {
      // Lost, it was taken no later than the latest moment known of it.
      latest: {
        id,
        at: lost.at,
        endedAt: lost.at,
        asked: lost.asked,
        lost: true,
      },
      moved: false,
    });
  return id;
}

/** A held input whose own read ran out: it is the page's, and is passed on
 * all the same. */
function passOnWithoutItsRead(draft: Draft, owner: Input, lost: LostRead) {
  // It is the page's: it is passed on, and goes its way like any other,
  // so that the inputs behind it keep their order. A click or a press
  // starts from the page's last read while that shows the page as it
  // stands, as the page's next document forgets it (`leftDocument`) and
  // an input since makes it older than the page (`moved`); otherwise from
  // a read the timeline is told was lost, and is recorded with no element
  // and no changes. Typing needs no "before" of its own once its page has
  // one to start from; without one, the lost read is the start of what
  // it types. A click that reached its page untouched takes a read of its
  // own only when no read before it can start it, and a read heard since
  // can show it already: it starts at the lost read.
  const gate = gateOf(draft, owner.page);
  const latest = gate?.latest;
  const start: Partial<Input> =
    owner.held.kind === "typing"
      ? latest
        ? {}
        : { before: lostId(draft, lost) }
      : latest && !gate.moved && reachedAt(owner) === null
        ? { before: latest.id, startsBeforeItsPress: true as const }
        : { before: lostId(draft, lost) };
  // A read under way for what came before it on the page would show the
  // page after this input too: what came before ends where it starts.
  const { before } = start;
  if (before)
    for (const ended of draft.inputs.filter(
      (input) => input.page === owner.page && input.stage === "takingAfter"
    ))
      change(draft, ended.id, {
        stage: "settled",
        after: before,
        asked: null,
        ...startAt(ended, before, null),
      });
  if (start.startsBeforeItsPress)
    change(draft, owner.id, { startsBeforeItsPress: true });
  passOn(draft, owner, before ?? undefined);
}

function withoutItsSnapshot(draft: Draft, owner: Input, lost: LostRead) {
  if (owner.stage === "takingAfter") {
    // One that was to start where it ends has neither now.
    if (owner.unread) return leaveOut(draft, owner);
    // It ends at a read the timeline is told was lost, so that it lists its
    // Change Tree as incomplete and nothing is compared across it.
    change(draft, owner.id, {
      stage: "settled",
      asked: null,
      after: lostId(draft, lost),
    });
    return;
  }
  if (heldByItsPage(owner)) return passOnWithoutItsRead(draft, owner, lost);
  // No page held it: there is nothing to pass on, and nothing behind it is
  // kept waiting on its account.
  const latest = gateOf(draft, owner.page)?.latest;
  if (owner.held.kind === "asserted") {
    // An assertion needs no snapshot of its own to be true: it is written
    // at the page as it was last read.
    if (!latest) return leaveOut(draft, owner);
    change(draft, owner.id, {
      stage: "settled",
      asked: null,
      before: latest.id,
      after: latest.id,
      passedOnAt: latest.at,
    });
    return;
  }
  // It finds its start again: the page's latest snapshot when there is one.
  change(draft, owner.id, { stage: "waiting", asked: null });
  if (latest) return;
  // With none, it is recorded with its "after" only, and marked so
  // (`showOrWrite`): it waits for the Settled Page, and the one snapshot
  // taken then is its start too.
  change(draft, owner.id, { stage: "settling", unread: true });
  draft.todo.push(settleAfter(owner));
}

/**
 * A revision of typing that could not be read: the typing it is of, found
 * as `interactionRevised` finds it, is marked as maybe missing its latest
 * keys, till a later revision is read. With no such typing it is a
 * Recording Gap after the last entry listed, in its page's Visit while that
 * page is open.
 */
function revisionLost(
  state: Active,
  draft: Draft,
  { page, type, detail }: Extract<BrowserSignal, { kind: "revisionLost" }>
) {
  const ofType = (reported: string | undefined) =>
    type === undefined || type === reported;
  const open = draft.inputs.findLast(
    (input) =>
      input.page === page && input.held.kind === "reported" && !input.elsewhere
  );
  const lastFill = gateOf(draft, page)?.lastFill;
  // Stryker disable next-line OptionalChaining: an input known from its report has one; the check is for the type
  if (open && ofType(open.report?.type))
    change(draft, open.id, { textLost: detail });
  else if (!open && lastFill && ofType(lastFill.type))
    draft.todo.push({
      kind: "timeline",
      add: { kind: "textLost", key: lastFill.key, detail },
    });
  else
    draft.todo.push({
      kind: "timeline",
      add: gapNoticed(state, detail, undefined, page),
    });
}

/** Leaves an input out of the recording that cannot be placed in it: it
 * stays among the inputs as a Recording Gap, done with and holding nothing
 * behind it back, and is written in its place (`writeDown`). It stands when
 * it reached its page, or else at its page's latest read; with neither, the
 * timeline places it. */
function leaveOut(draft: Draft, input: Input) {
  change(draft, input.id, {
    stage: "settled",
    asked: null,
    leftOut: {
      at:
        input.passedOnAt ??
        reachedAt(input) ??
        gateOf(draft, input.page)?.latest?.at ??
        null,
    },
  });
}

/** A snapshot that could not be taken, or an input that could not be passed
 * on. */
function unanswered(
  state: LifecycleState,
  request: Extract<BrowserRequest, { kind: "takeSnapshot" | "passOn" }>
): Step {
  // With no recording under way, nothing waited for it.
  if (!isActive(state)) return stay(state);
  const draft: Draft = {
    inputs: state.inputs,
    snapshotsAsked: state.snapshotsAsked,
    gates: state.gates,
    reportedOnly: state.reportedOnly,
    todo: [],
  };
  let next = state;
  if (request.kind === "passOn") {
    const input = draft.inputs.find(
      (held) => held.id === request.input && held.stage === "passingOn"
    );
    // One that opened a dialog reached its page, and is kept as one whose
    // page closed after it: with no "after", its dialog unanswered.
    if (input?.dialog)
      change(draft, input.id, { stage: "settled", asked: null });
    // Any other cannot reach its page: it is dropped, as one whose page is
    // gone.
    else draft.inputs = draft.inputs.filter((held) => held !== input);
  } else {
    const page = state.pages.find((open) => open.id === request.page);
    const owners = draft.inputs.filter(
      (input) => input.asked === request.snapshot
    );
    const lost: LostRead = {
      page: request.page,
      url: page?.url,
      at: Math.max(
        gateOf(draft, request.page)?.latest?.at ?? 0,
        ...owners.map((owner) => owner.passedOnAt ?? 0)
      ),
      asked: askedAs(request.snapshot),
      id: null,
    };
    for (const owner of owners) withoutItsSnapshot(draft, owner, lost);
    // A read Continue asked for is given up: its late answer is no one's,
    // and the page's next read is where recording resumes.
    const gate = gateOf(draft, request.page);
    if (gate?.resuming === request.snapshot)
      changeGate(draft, request.page, { resuming: null });
    if (gate && arrivingRead(gate) === request.snapshot)
      changeGate(draft, request.page, { arriving: null });
    const wrapping = wrappingUpOf(state);
    if (wrapping?.finals)
      next = {
        ...wrapping,
        finals: wrapping.finals.filter(
          (final) => final.snapshot !== request.snapshot
        ),
      };
  }
  return proceed({ ...next, ...settle(draft) }, draft.todo);
}

/** Playwright's name for an assertion that an element is visible. */
const ASSERTED = "assertVisible";

const pickRequest = (on: boolean): ToDo => ({
  kind: "browser",
  ask: { kind: "pick", on },
});

/** Whether an input a page held back has not reached it yet: picking would
 * swallow it when it is passed on. */
const anyHeld = (inputs: readonly Input[]) =>
  inputs.some(
    (input) =>
      (input.held.kind === "click" ||
        input.held.kind === "press" ||
        input.held.kind === "typing") &&
      input.passedOnAt === null
  );

/** Assert visibility, while recording: it takes effect only when no input
 * is held back, and waits until then. */
function assertVisibility(
  state: Extract<LifecycleState, { phase: "recording" }>
): Step {
  if (anyHeld(state.inputs))
    return {
      state: { ...state, picking: "waiting" },
      todo: [reply("applied")],
    };
  return {
    state: { ...state, picking: "asked" },
    todo: [pickRequest(true), reply("applied")],
  };
}

/** Leave Assert visibility: picking that was asked of Playwright is taken
 * back; one that still waited was never asked. */
function leaveAssertVisibility(
  state: Extract<LifecycleState, { phase: "recording" }>
): Step | null {
  if (state.picking === "off") return null;
  return {
    state: { ...state, picking: "off" },
    todo: [
      ...(state.picking === "waiting" ? [] : [pickRequest(false)]),
      reply("applied"),
    ],
  };
}

/** Assert visibility that waited is asked of Playwright once no input is
 * held back any more. */
function pickNow(
  state: Extract<LifecycleState, { phase: "recording" }>,
  draft: Draft
): Picking {
  if (state.picking !== "waiting" || anyHeld(draft.inputs))
    return state.picking;
  draft.todo.push(pickRequest(true));
  return "asked";
}

/**
 * Playwright's recorder entered its picking mode, or left it. Only a
 * recording picks: while it wraps up, picking is being left. Once picking
 * ends, the pages are told to hold inputs again: `tell` is false when the
 * request to pick is what broke.
 */
function pickingChanged(state: LifecycleState, on: boolean, tell = true): Step {
  const recording = recordingOf(state);
  if (!recording) return stay(state);
  if (on) return stay({ ...recording, picking: "on" });
  if (recording.picking === "off") return stay(state);
  return {
    state: { ...recording, picking: "off" },
    todo: tell ? [pickRequest(false)] : [],
  };
}

/**
 * An assertion Playwright reported. It takes one snapshot, after every
 * input of its page that came before it: an Interaction that is still
 * settling gets the same snapshot as its "after", so that what changed
 * after the assertion is never the Interaction's.
 */
function asserted(draft: Draft, page: PageId, report: InteractionReport) {
  const earlier = underWay(draft, page);
  const assertion = newInput(
    `reported_${++draft.reportedOnly}` as InputId,
    page,
    { kind: "asserted" },
    report
  );
  draft.inputs = [...draft.inputs, assertion];
  if (earlier?.stage === "settling")
    askSharedSnapshot(draft, earlier, assertion);
}

/** Whether the recording can be reviewed now, and its entries highlighted:
 * while recording or paused. */
const reviewable = (state: LifecycleState) =>
  state.phase === "recording" || state.phase === "paused";

const drawHighlight = (n: number, target: HighlightTarget | null): ToDo => ({
  kind: "browser",
  ask: { kind: "highlight", highlight: n, target },
});

const keyOf = (n: number) => `highlight_${n}`;

/** A highlight, or Clear highlight: each replaces the highlight before it. */
function highlight(
  state: LifecycleState,
  asked: Extract<RecorderCommand, { type: "highlight" | "clearHighlight" }>
): Step {
  const n = (state.highlights ?? 0) + 1;
  const next = { ...state, highlights: n };
  if (asked.type === "clearHighlight")
    return {
      state: next,
      todo: [drawHighlight(n, null), { kind: "reply", result: "applied" }],
    };
  // The element is the timeline's to find, and then the browser's.
  return {
    state: next,
    todo: [
      { kind: "keepReply", key: keyOf(n) },
      {
        kind: "locate",
        entry: asked.entry,
        row: asked.row,
        highlight: n,
      },
    ],
  };
}

/** The timeline found the element of highlight `n`, or found none. */
function located(
  state: LifecycleState,
  n: number,
  target: HighlightTarget | null
): Step {
  if (n !== state.highlights || !reviewable(state))
    return answerHighlight(state, n, "ignored");
  if (!target)
    return {
      state,
      todo: [
        { kind: "replyKept", key: keyOf(n), result: "notFound" },
        drawHighlight(n, null),
      ],
    };
  return { state, todo: [drawHighlight(n, target)] };
}

/** The browser drew highlight `n`, or found no element for it. */
const highlighted = (state: LifecycleState, n: number, found: boolean) =>
  answerHighlight(state, n, found ? "applied" : "notFound");

/** Answers highlight `n`: one that a later one replaced is "ignored". */
function answerHighlight(
  state: LifecycleState,
  n: number,
  result: CommandResult
): Step {
  return {
    state,
    todo: [
      {
        kind: "replyKept",
        key: keyOf(n),
        result: n === state.highlights ? result : "ignored",
      },
    ],
  };
}
