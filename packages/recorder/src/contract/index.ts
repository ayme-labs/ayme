// The plain data the engine shares with whoever drives or shows a recorder:
// the CLI, the window and the toolbar. Types only, no code: nothing here may
// need Node, Effect or Playwright.

/** How a recorder ended, and what its save left out. */
export type RecordingOutcome = RecordingEnd & {
  /** The storage state was asked for (`--save-storage`) and could not be
   * saved, or not in time: why, for a person. Absent when it was saved, or
   * not asked for. */
  readonly storageNotSaved?: string;
};

/** How a recorder ended. */
type RecordingEnd =
  /** Nothing was recorded: no package was written. */
  | { readonly kind: "empty" }
  /** A Recording Package was written. `folder` is its folder, as an absolute
   * path: `package.yaml` is in it. */
  | ({ readonly kind: "saved"; readonly folder: string } & PackageCount & {
        /** The package carries its trace, but not the call ids that open
         * each step in it: they could not be read. Absent when it has them,
         * or has no trace. */
        readonly traceWithoutCallIds?: true;
      })
  /** The recorder broke down after it had started, as when the package
   * could not be written. `reason` says what went wrong, for a person. */
  | { readonly kind: "failed"; readonly reason: string };

/** What a saved package lists, counted for whoever tells of the save. */
export type PackageCount = {
  /** Its Interactions and Recorded Assertions that are not discarded. */
  readonly steps: number;
  /** Of those, the ones recorded with less: with parts `incomplete`. */
  readonly recordedWithLess: number;
  /** Its Recording Gaps that are not discarded. */
  readonly gaps: number;
};

/** What the recorder is doing now. */
export type RecorderPhase =
  | { readonly phase: "notRecording" }
  | {
      readonly phase: "recording";
      /** Assert visibility is on: Playwright's picking mode waits for the
       * person to click the element that must be visible. Absent when it
       * is not. */
      readonly picking?: true;
    }
  /** Finishing what is under way before the recording is paused, cleared or
   * saved: commands are ignored meanwhile. `then` says which of the three
   * follows. */
  | { readonly phase: "wrappingUp"; readonly then: "pause" | "clear" | "save" }
  | { readonly phase: "saving" }
  | { readonly phase: "ended"; readonly outcome: RecordingOutcome }
  /** Stopped for now: nothing is recorded, and the page gets its input
   * untouched. What was recorded is kept, and Continue goes on from it. */
  | { readonly phase: "paused" };

/**
 * An entry's identity, such as "interaction_3", "change_1" or "gap_2": the engine
 * makes it, a window or the toolbar sends it back in a command, and the
 * engine checks it there as it arrives.
 */
export type EntryId = string & { readonly __brand: "EntryId" };

/** One Interaction or Recorded Assertion as it is recorded, and as the
 * Recording Package lists it: both are entries of the kind `interaction`,
 * so the types that hold either are named for the Interaction. */
export type InteractionDetails = {
  /** Its entry's id. */
  readonly id: EntryId;
  /** Playwright's name for it: "click", "check" and so on. */
  readonly type: string;
  /** The target's Structural Ref; null when the target is not known in the
   * page's structure. */
  readonly targetRef: string | null;
  readonly targetSelector?: string;
  /** A press of the left button the page acted on that no click on the
   * pressed element followed, as when the page took the pressed element
   * away on the press, or left, or the browser gave the click to an element
   * above it, as after a press, drag and release on a menu.
   * It is the recorder's, not Playwright's, and comes with no selector: its
   * element is known by `targetRef` alone. Absent for any other. */
  readonly pressOnly?: true;
  /** A press no click followed with no `targetRef`, in the words the page
   * gave its element, such as `option "Paris"`: no read lists the element,
   * as one the page took away with its whole list, or two elements fit it
   * alike. With no selector either, it is how a reader finds the element.
   * Absent for any other. */
  readonly pressedElement?: string;
  /** The dialog the page opened as it reached the page, with the person's
   * answer. Absent when it opened none. */
  readonly dialog?: RecordedDialog;
  /** Whatever else Playwright said of it: the button, the modifiers and so on. */
  readonly [value: string]: unknown;
};

/** A dialog a page opened, in the words of Playwright's `Dialog`, which a
 * test answers it with: its `type()`, its `message()`, and `accept()` or
 * `dismiss()`. */
export type RecordedDialog = {
  readonly type: "alert" | "confirm" | "prompt" | "beforeunload";
  readonly message: string;
  /** OK is "accept" and Cancel is "dismiss". "unanswered": it was still
   * open when the recording ended or stopped, or when its page closed. */
  readonly answer: "accept" | "dismiss" | "unanswered";
  /** The text a prompt was accepted with. Absent for any other answer. */
  readonly promptText?: string;
};

/**
 * One element of what an entry changed: a topmost element of its Change
 * Tree, as whoever shows a recorder lists it. What changed inside an element
 * that appeared, was removed or changed is not listed again.
 */
export type ChangeRow = {
  readonly kind: "added" | "removed" | "changed";
  /** The element by its role and its name, such as `button "Pay"`. One with
   * no name is named by its text or by a named element near it; "element"
   * for one that nothing names. Its states are not in it: for a changed
   * element they are in `changed`. */
  readonly element: string;
  /** For a changed element: each of its own properties that changed, in a
   * fixed order. Empty when what changed is none of these. */
  readonly changed?: readonly PropertyChange[];
  /** For an element that appeared or was removed: its own role, even when
   * `element` names it by an ancestor. Absent when the row names no
   * element. */
  readonly role?: string;
  /** For an element that appeared or was removed: its nearest ancestor that
   * has a name, by its Structural Ref, which tells one such ancestor from
   * another of the same name, and by that name. Absent when it has none. */
  readonly parent?: { readonly ref: string; readonly name: string };
};

/**
 * One property of an element that changed, as core's Change Tree lists it
 * (`StructuralPropertyChange`): its role, its name, its own text (its text
 * pieces, apart from the elements inside it, joined by a space, or, when only
 * where they stand among those elements changed, with `…` for the elements
 * between them), a state (`checked`, `disabled`, `expanded`, `active`,
 * `invalid`, `selected`, `pressed`, `required`, `level`), `cursor`, or one of
 * its properties under its name with a slash, such as `/url`. A value is
 * written as the package's trees write it, such as "true", "mixed" or "2"; one
 * that was absent or empty is left out.
 */
export type PropertyChange = {
  readonly property: string;
  readonly from?: string;
  readonly to?: string;
};

/** One entry of a Visit's timeline. */
export type TimelineEntry = (
  | {
      readonly kind: "interaction";
      /** Milliseconds on the monotonic clock of the Recorder's process. */
      readonly timestamp: number;
      readonly interaction: InteractionDetails;
      /** The target in the words of the page's structure, its label, such
       * as `textbox "Username"`, for whoever shows the entry: the Recording
       * Package does not have it. When the page's structure does not know
       * the target, its selector's words: a role and name as a label reads
       * them, or Playwright's own locator, as `getByText('Saved')`. Absent
       * for a target with neither. */
      readonly targetElement?: string;
      /** Playwright's own words for the target's selector, as its locator
       * generator writes them, such as
       * `getByRole('button', { name: 'Save' })`, for whoever shows the
       * selector: the Recording Package keeps the selector only. Absent
       * when Playwright gave none. */
      readonly targetLocator?: string;
      /** What it changed; null when it changed nothing, or when the page was
       * gone before that could be seen. */
      readonly changes: readonly ChangeRow[] | null;
    }
  /** What changed on the page with no Interaction to explain it. Where
   * the page may have changed so and that could not be read or worked out,
   * it has no rows, and its `incomplete` lists its changeTree. */
  | {
      readonly kind: "change";
      readonly timestamp: number;
      readonly changes: readonly ChangeRow[];
    }
  /** A Recording Gap: the person did something here, or may have, that the
   * Recorder has no Interaction for. What it missed is the package's alone:
   * the window says the same of each. */
  | {
      readonly kind: "gap";
      readonly timestamp: number;
    }
) & {
  /**
   * The entry's identity: the same in every update, after a reload of the
   * window and in the saved package, and the one a decision names. An
   * Interaction's is its own id. Whatever kind of entry is added, it has one.
   */
  readonly id: EntryId;
  /** The person left it out of the recording. It stays where it is: what it
   * changed is still here, and the package writes it as a stub. Absent when
   * it is kept. */
  readonly discarded?: true;
  /** Its parts the recorder could not read or work out, by the name the
   * Recording Package gives them, in the order `EntryPart` lists them: one
   * that is there may be wrong, and one that is not is missing. Absent when
   * none is. */
  readonly incomplete?: readonly EntryPart[];
  /** The Recording Package has what it changed, but its rows could not be
   * made: `changes` is empty. Absent when they could, or when it has no
   * Change Tree. */
  readonly changesNotListed?: true;
  /** SPIKE (recorder Page Objects): how the project's Page Objects changed
   * with the entry, in the notation of a Page Object Tool's `changes`: ""
   * when none did, null when it could not be read. Absent in a recording
   * without Page Objects, while it is still read, and for an entry that
   * left its page. */
  readonly pageObjectChanges?: string | null;
  /** SPIKE (recorder Page Objects): who holds the entry's target:
   * `Class.member (po1)` for a Page Object member's element, the same after
   * `inside` for an element under it, `inside Class (po1), under no member`
   * under a Page Object Root alone, or `outside every Page Object`. Null
   * when it is not known. Absent in a recording without Page Objects, while
   * it is still read, and for an entry without a target. */
  readonly pageObjectTarget?: string | null;
};

/**
 * A part of an entry the recorder can fall short on, by its name in the
 * Recording Package:
 * - targetRef: the Interaction's target in the page's structure.
 * - files: the names of the files an upload chose.
 * - changeTree: what the entry changed.
 * - text: typing's text, which may be missing its latest keys.
 */
export type EntryPart = "targetRef" | "files" | "changeTree" | "text";

/** One Visit of the recording, with the entries recorded in it so far. */
export type RecordedVisit = {
  readonly visitId: string;
  readonly url: string;
  /** Why it started. The first Visit of a recording is "initial". */
  readonly cause: "initial" | "navigate" | "openPage";
  /** A document of this Visit broke Playwright's reports, as a page that
   * replaces JSON.stringify does: what the person did here may be missing
   * from the recording. Absent when none did. */
  readonly inputsNotRecorded?: true;
  /** SPIKE (recorder Page Objects): the Page Object Tree where the Visit
   * starts, as `ayme page-objects` prints it, long collections cut short.
   * Absent when no Session read it. */
  readonly pageObjects?: string;
  /**
   * In the order they happened. An Interaction's entry joins when the
   * Interaction is complete; a change that belongs to no Interaction joins
   * with the next Interaction, or at the end of the recording.
   */
  readonly entries: readonly TimelineEntry[];
};

/** The recorder as it is now: what it is doing, and what it has recorded. */
export type RecorderState = RecorderPhase & {
  readonly visits: readonly RecordedVisit[];
  /** The commands that apply now: any other would be answered "ignored". */
  readonly commands: readonly RecorderCommandType[];
  /** The project's Playwright, when it is newer than the versions the
   * recorder is verified on: it is known from the start, and holds for
   * every recording, after Clear too. Absent when it is within them. */
  readonly playwright?: UnverifiedPlaywright;
  /** The address of the page that is open: the one that opened last of
   * those still open, as it is now, whether recording or not. Null while
   * no page is open. */
  readonly url: string | null;
  /** SPIKE (one window): the time, in epoch milliseconds, at which an
   * entry's `timestamp` is 0, so a window that lists steps beside a
   * Session's Runs can order both by one clock. */
  readonly clockOrigin?: number;
};

/** A Playwright newer than the recorder is verified on: the recorder
 * records on it all the same, and may miss or misread a step. */
export type UnverifiedPlaywright = {
  /** As the project's Playwright states it, such as "1.99.0". */
  readonly version: string;
  /** The newest Playwright minor the recorder is verified on, such as
   * "1.66". */
  readonly supportedUpTo: string;
};

/** A full picture of the recorder. `revision` grows with every change: a
 * receiver ignores an update whose revision is not above the last it applied. */
export type RecorderUpdate = {
  readonly revision: number;
  readonly state: RecorderState;
};

/** Something a person asks of the recorder. */
export type RecorderCommand =
  | { readonly type: "record" }
  | { readonly type: "finish" }
  /** Pauses the recording. */
  | { readonly type: "stop" }
  /** Goes on recording after a pause, into the same timeline. */
  | { readonly type: "continue" }
  /** Throws away everything recorded so far. */
  | { readonly type: "clear" }
  /** Until Finish or Clear is pressed: leaves the entry out of the
   * recording. It stays in the timeline, marked, also as it changes, and
   * Finish saves it as a stub. `entry` is the entry's `id`. */
  | { readonly type: "discard"; readonly entry: EntryId }
  /** Until Finish or Clear is pressed: puts a discarded entry back. */
  | { readonly type: "restore"; readonly entry: EntryId }
  // Assert visibility.
  /** While recording: the next element the person clicks is recorded as
   * "this must be visible", and the click does not reach the page. It takes
   * effect once no input is held back. */
  | { readonly type: "assertVisibility" }
  /** While Assert visibility is on, or waits to be: turns it off. */
  | { readonly type: "leaveAssertVisibility" }
  // Highlight.
  /** While recording or paused: highlights an element of the entry on the
   * page, in place of any other: its target, or with `row` the element of
   * that row of its `changes`, counted from 0. An entry of an earlier Visit
   * of the page is looked for on the page as it is now. Answered "notFound"
   * when its page is closed or does not have exactly one element that
   * matches: nothing is highlighted then. It changes no entry. */
  | {
      readonly type: "highlight";
      readonly entry: EntryId;
      readonly row?: number;
    }
  /** While recording or paused: highlights nothing. */
  | { readonly type: "clearHighlight" };

/** The answer to a command. One that does not apply now is "ignored": it
 * changes nothing, and is never queued or read as a toggle. */
export type CommandResult =
  | "applied"
  | "ignored"
  /** A highlight whose element could not be found for certain: nothing is
   * highlighted. */
  | "notFound";

/** The name of a command, as the state lists the ones that apply now. */
export type RecorderCommandType = RecorderCommand["type"];

/** What the in-page toolbar asks of the recorder. It calls the page function
 * named `ToolbarBinding` with one of these. */
export type ToolbarMessage =
  /** Answered with the command's `CommandResult`. */
  | { readonly kind: "send"; readonly command: RecorderCommand }
  /** Answered with the first `RecorderUpdate` whose revision is above
   * `after`: at once when there is one, or else when it comes. Answered with
   * null once the recorder has ended and the toolbar has been told so. */
  | { readonly kind: "update"; readonly after: number };

/** The name of the function the engine puts in every recorded page for the
 * toolbar. */
export type ToolbarBinding = "__aymeRecorderToolbar";
