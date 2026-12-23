import { describe, expect, it } from "vitest";

import type { EntryId, RecorderPhase } from "../../contract";
import {
  pictureRef,
  type InteractionReport,
  type PageId,
  type PageSnapshot,
  type SnapshotId,
} from "../../timeline/domain";
import {
  awaitsAnswer,
  initialState,
  HELD_READ_LIMIT_MS,
  offered,
  openAddress,
  READ_LIMIT_MS,
  shown,
  step as lifecycleStep,
  STORAGE_SAVE_LIMIT_MS,
  TRACE_STOP_LIMIT_MS,
  WRAP_UP_LIMIT_MS,
  type Happening,
  type LifecycleState,
  type ArrivalId,
  type BrowserRequest,
  type DialogAnswer,
  type HeldInput,
  type HighlightTarget,
  type InputId,
  type ToDo,
} from "./lifecycle";
import {
  arrivalId,
  clickDocumentId,
  entryId,
  inputId,
  pageId,
  snapshotId,
  snapshotRefOf,
} from "../../../testing/ids";

// The ids these rows name, as the browser and the lifecycle make them.
const change1 = entryId("change_1");
const input1 = inputId("input_1");
const input2 = inputId("input_2");
const input3 = inputId("input_3");
const input9 = inputId("input_9");
const interaction1 = entryId("interaction_1");
const interaction2 = entryId("interaction_2");
const page1 = pageId("page_1");
const page2 = pageId("page_2");
const page9 = pageId("page_9");
const reported1 = inputId("reported_1");
const reported2 = inputId("reported_2");
const snapshot1 = snapshotId("snapshot_1");
const snapshot2 = snapshotId("snapshot_2");
const snapshot3 = snapshotId("snapshot_3");
const snapshot4 = snapshotId("snapshot_4");
const snapshot5 = snapshotId("snapshot_5");
const snapshot6 = snapshotId("snapshot_6");
const snapshot7 = snapshotId("snapshot_7");
const snapshot8 = snapshotId("snapshot_8");
const snapshot9 = snapshotId("snapshot_9");

// The lifecycle as a table: things that happened, in order, must give this
// state and these lists of things to do. No browser, no clock.

const url = "http://shop.test/";
const opened: Happening = { kind: "pageOpened", page: page1, url };
const record: Happening = { kind: "command", command: { type: "record" } };
const finish: Happening = { kind: "command", command: { type: "finish" } };
const reporting: Happening = { kind: "reportingInteractions", on: true };
const holding: Happening = { kind: "inputsHeld", on: true };
const traceStarted: Happening = { kind: "traceStarted" };
/** Record, up to the pages holding inputs back. */
const started = [record, traceStarted, reporting, holding];
const outsideEnd: Happening = { kind: "outsideEnd" };
const clickHeld = (input: InputId): Happening => ({
  kind: "inputHeld",
  input,
  page: page1,
});
const snapshot = (id: SnapshotId): PageSnapshot => ({
  id,
  page: page1,
  url,
  at: 10,
  tree: `- button "Add" [ref=e2]`,
});
/** A read of the page, which `snapshot` says started at 10, taken by
 * `endedAt`. */
const taken = (id: SnapshotId, endedAt = 10): Happening => ({
  kind: "snapshotTaken",
  snapshot: snapshot(id),
  endedAt,
});
/** The last Interaction the lifecycle wrote. */
const lastWritten = (todo: readonly (readonly ToDo[])[]) =>
  todo
    .flat()
    .flatMap((item) =>
      item.kind === "timeline" && item.add.kind === "interaction"
        ? [item.add.interaction]
        : []
    )
    .at(-1);
const passedOn = (input: InputId, at = 20): Happening => ({
  kind: "inputPassedOn",
  input,
  at,
});
const settled = (input: InputId): Happening => ({
  kind: "pageSettled",
  page: page1,
  input,
});
const click: InteractionReport = {
  type: "click",
  selector: "internal:role=button",
  target: null,
  values: { button: "left" },
};
const reported: Happening = {
  kind: "interactionReported",
  page: page1,
  report: click,
};
const gateOff: Happening = { kind: "inputsHeld", on: false };
/** A package written with one step, which lacks nothing. */
const counted = { steps: 1, recordedWithLess: 0, gaps: 0 };
const saved: Happening = {
  kind: "saved",
  folder: "/project/rec_1",
  ...counted,
};

// What the lifecycle asks for, in short.
const reply = (result: "applied" | "ignored"): ToDo => ({
  kind: "reply",
  result,
});
/** A read a held click or key waits on: it is given a short time, so that
 * the input reaches the page soon. */
const takeSnapshot = (
  id: SnapshotId,
  within: number = HELD_READ_LIMIT_MS
): ToDo => ({
  kind: "browser",
  ask: { kind: "takeSnapshot", snapshot: id, page: page1 },
  within,
});
/** A read no held input waits on, as the one after a click: it is given a
 * longer time, as the next click's fallback. */
const readAfter = (id: SnapshotId): ToDo => takeSnapshot(id, READ_LIMIT_MS);
/** A read under way that a held input waits on from now on. */
const hurry = (id: SnapshotId): ToDo => ({
  kind: "limitAnswer",
  ask: { kind: "takeSnapshot", snapshot: id, page: page1 },
  within: HELD_READ_LIMIT_MS,
});
/** The give-up leaves out a click it cannot write: a Recording Gap at its
 * place, when it reached its page or else at its page's latest read, with
 * no moment when neither is known, in the Visit of its "before" when it has
 * one. */
const gaveUpOnInput = (at?: number, before?: SnapshotId): ToDo => ({
  kind: "timeline",
  add: {
    kind: "gap",
    page: page1,
    ...(before ? { before } : {}),
    ...(at === undefined ? {} : { at }),
    missed: { type: "click" },
  },
});
/** An Interaction whose "before" is its page's last read, as its own read
 * could not be had: taken before its press, it shows no focus the press
 * moved. */
const fromLastRead = (written: ToDo): ToDo => {
  if (written.kind !== "timeline" || written.add.kind !== "interaction")
    throw new Error("Not an Interaction.");
  return {
    ...written,
    add: {
      ...written.add,
      interaction: { ...written.add.interaction, startsBeforeItsPress: true },
    },
  };
};
/** A read that could not be taken, as the timeline is told of it: where a
 * click starts that had no read of its page to start from. */
const lostRead = (id: SnapshotId, address = url): ToDo => ({
  kind: "timeline",
  add: { kind: "unread", snapshot: { id, page: page1, url: address } },
});
const keep = (id: SnapshotId): ToDo => ({
  kind: "timeline",
  add: { kind: "snapshot", snapshot: snapshot(id) },
});
const passOn = (input: InputId): ToDo => ({
  kind: "browser",
  ask: { kind: "passOn", input },
});
const waitForSettled = (input: InputId): ToDo => ({
  kind: "browser",
  ask: { kind: "waitForSettled", page: page1, input },
});
const interaction = (
  before: SnapshotId,
  after: SnapshotId | null,
  at = 20
): ToDo => ({
  kind: "timeline",
  add: {
    kind: "interaction",
    interaction: { page: page1, report: click, before, after, at },
  },
});
const startVisit: ToDo = {
  kind: "timeline",
  add: { kind: "visit", page: page1, url, cause: "initial" },
};
const startTrace: ToDo = { kind: "browser", ask: { kind: "startTrace" } };
const reportInteractions: ToDo = {
  kind: "browser",
  ask: { kind: "reportInteractions", on: true },
};
const holdInputs: ToDo = {
  kind: "browser",
  ask: { kind: "holdInputs", on: true },
};
const recordApplied: ToDo = { kind: "replyDeferred", result: "applied" };
const holdNoMore: ToDo = {
  kind: "browser",
  ask: { kind: "holdInputs", on: false },
};
/** The request as the second stretch of recording asks it: after a first
 * Record, that of Continue, or of Record again. */
const again = (asked: ToDo): ToDo => {
  if (asked.kind !== "browser") throw new Error("Not a request.");
  return { ...asked, ask: { ...asked.ask, stretch: 2 } as BrowserRequest };
};
const startTimeLimit: ToDo = { kind: "startTimeLimit", ms: WRAP_UP_LIMIT_MS };
/** A wrap-up with nothing under way: the pages hold inputs back no more at
 * once. */
const wrapUp: ToDo[] = [holdNoMore, startTimeLimit];
const trace = { file: "/tmp/trace.zip", callIds: { snapshot_1: "call@11" } };
// Stopping a trace is given a time: a browser that never answers keeps
// neither a save nor a Clear waiting for ever.
const stopTrace: ToDo = {
  kind: "browser",
  ask: { kind: "stopTrace", keep: true },
  within: TRACE_STOP_LIMIT_MS,
};
const discardTrace: ToDo = {
  kind: "browser",
  ask: { kind: "stopTrace", keep: false },
  within: TRACE_STOP_LIMIT_MS,
};
const traceStopped: Happening = { kind: "traceStopped", trace };
const traceDiscarded: Happening = { kind: "traceDiscarded" };
const save: ToDo = { kind: "save", trace };
// Ticket #1356: with --save-storage, once the outcome is decided, the storage
// state is saved, with a time for it, and the recorder ends when that is
// answered.
const saveStorage: ToDo = {
  kind: "browser",
  ask: { kind: "saveStorage" },
  within: STORAGE_SAVE_LIMIT_MS,
};
const storageSaved: Happening = { kind: "storageSaved" };
const endEmpty: ToDo = { kind: "end", outcome: { kind: "empty" } };

// Ticket #1273: the commands, and Playwright's recorder switched off.
const stop: Happening = { kind: "command", command: { type: "stop" } };
const resume: Happening = { kind: "command", command: { type: "continue" } };
const clear: Happening = { kind: "command", command: { type: "clear" } };
const reportingOff: Happening = { kind: "reportingInteractions", on: false };
const stopReporting: ToDo = {
  kind: "browser",
  ask: { kind: "reportInteractions", on: false },
};
/** The browser could not carry out a request. */
const failed = (ask: ToDo): Happening => {
  if (ask.kind !== "browser") throw new Error("Not a request.");
  return { kind: "requestFailed", request: ask.ask, reason: "It broke." };
};
const cannotStart: ToDo = {
  kind: "end",
  outcome: { kind: "failed", reason: "Recording could not start. It broke." },
};
/** From a page being opened to Paused, with nothing recorded. */
const stopped = [
  opened,
  ...started,
  stop,
  gateOff,
  taken(snapshot1),
  reportingOff,
];
const navigated = (to: string, page = page1): Happening => ({
  kind: "pageNavigated",
  page,
  url: to,
});
const visitAt = (
  at: string,
  cause: "initial" | "navigate" | "openPage",
  page = page1
): ToDo => ({
  kind: "timeline",
  add: { kind: "visit", page, url: at, cause },
});
const letThrough = (upTo: InputId | null): ToDo => ({
  kind: "browser",
  ask: { kind: "letInputsThrough", page: page1, upTo },
});

/** The wait for a page to settle as it arrives at a document, before it
 * is read (#1529): the `n`th of the page. */
const arrivalWait = (page: PageId, n: number): ToDo => ({
  kind: "browser",
  ask: { kind: "waitForSettled", page, input: arrivalId(`arrival_${n}`) },
});

/** One click from held to settled, with nothing else going on. */
const oneClick = [
  clickHeld(input1),
  taken(snapshot1),
  passedOn(input1),
  settled(input1),
  taken(snapshot2),
];

/**
 * The lists as they read before typing showed while it was typed: a fill is
 * written once, when it is final, under no key. Final is when it has left
 * the lifecycle's inputs: what is told of it before then only shows, and is
 * held by the rows of "the lifecycle, for a fill while it is typed".
 */
function writes({
  todo,
  showing,
}: {
  todo: readonly (readonly ToDo[])[];
  showing: readonly ReadonlySet<string>[];
}): ToDo[][] {
  return todo.map((step, at) =>
    step.flatMap((item): ToDo[] => {
      if (item.kind !== "timeline" || item.add.kind !== "interaction")
        return [item];
      const { key, ...add } = item.add;
      if (key === undefined) return [item];
      return showing[at]!.has(key) ? [] : [{ ...item, add }];
    })
  );
}

/** The fills that show and can still change, by the key the timeline knows
 * each by: the lifecycle's inputs known from their report that it has told. */
function showingIn(state: LifecycleState): ReadonlySet<string> {
  const { inputs = [] } = state as {
    inputs?: readonly {
      id: string;
      before: string | null;
      held: { kind: string };
      told: unknown;
    }[];
  };
  return new Set(
    inputs
      .filter((input) => input.held.kind === "reported" && input.told !== null)
      .map((input) => `${input.before}:${input.id}`)
  );
}

/** The lifecycle's step, told as the browser tells it: an answer names the
 * stretch of recording its request named. A row says which only for an
 * answer to an earlier stretch; any other is of the one under way. */
function step(state: LifecycleState, happening: Happening) {
  const { stretch, recordedFrom } = state;
  switch (happening.kind) {
    case "reportingInteractions":
    case "inputsHeld":
      return lifecycleStep(state, { stretch, ...happening });
    case "traceStarted":
      return lifecycleStep(state, { stretch: recordedFrom, ...happening });
    case "requestFailed": {
      const { request } = happening;
      const of = request.kind === "startTrace" ? recordedFrom : stretch;
      return lifecycleStep(state, {
        ...happening,
        request: { stretch: of, ...request } as BrowserRequest,
      });
    }
    default:
      return lifecycleStep(state, happening);
  }
}

/** Everything the lifecycle asked for along the way, which fills show after
 * each step, and where it stands. */
function run(happened: readonly Happening[], from = initialState) {
  let state = from;
  const todo: ToDo[][] = [];
  const showing: ReadonlySet<string>[] = [];
  for (const happening of happened) {
    const next = step(state, happening);
    state = next.state;
    todo.push([...next.todo]);
    showing.push(showingIn(state));
  }
  return { state: shown(state), todo, showing };
}

describe("the lifecycle", () => {
  it("starts not recording", () => {
    expect(shown(initialState)).toEqual({ phase: "notRecording" });
  });

  it.each<{
    name: string;
    happened: Happening[];
    /** The lists of the last steps, one per step. */
    todo: ToDo[][];
    /** The phase it shows; what a wrap-up leads to may be left out. */
    state: Partial<RecorderPhase>;
  }>([
    // Before anything is recorded.
    {
      name: "an outside end before anything was recorded ends with 'empty'",
      happened: [outsideEnd],
      todo: [[{ kind: "end", outcome: { kind: "empty" } }]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },
    {
      name: "closing the last page is an outside end",
      happened: [opened, { kind: "pageClosed", page: page1, pagesLeft: 0 }],
      todo: [[{ kind: "end", outcome: { kind: "empty" } }]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },
    {
      name: "closing a page while another is open changes nothing",
      happened: [
        opened,
        { kind: "pageOpened", page: page2, url },
        { kind: "pageClosed", page: page2, pagesLeft: 1 },
      ],
      todo: [[]],
      state: { phase: "notRecording" },
    },
    {
      name: "a browser that disappears is an outside end",
      happened: [{ kind: "browserGone" }],
      todo: [[{ kind: "end", outcome: { kind: "empty" } }]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },
    {
      name: "a second outside end does nothing",
      happened: [outsideEnd, outsideEnd],
      todo: [[]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },
    {
      name: "the browser going away after the end does nothing",
      happened: [outsideEnd, { kind: "browserGone" }],
      todo: [[]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },
    {
      name: "Finish with nothing recorded is ignored",
      happened: [opened, finish],
      todo: [[reply("ignored")]],
      state: { phase: "notRecording" },
    },
    {
      name: "a command after the end is ignored",
      happened: [outsideEnd, record],
      todo: [[reply("ignored")]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },

    // Record.
    {
      name: "Record starts a Visit for the open page and has Interactions reported; its answer waits",
      happened: [opened, record],
      todo: [[startVisit, startTrace, { kind: "deferReply" }]],
      // Record is not answered yet: nothing is recorded, so it is not shown.
      state: { phase: "notRecording" },
    },
    {
      name: "once the trace is started, Playwright is asked to report Interactions",
      happened: [opened, record, traceStarted],
      todo: [[reportInteractions]],
      state: { phase: "notRecording" },
    },
    {
      name: "once Playwright reports Interactions, the pages are asked to hold inputs back",
      happened: [opened, record, traceStarted, reporting],
      todo: [[holdInputs]],
      state: { phase: "notRecording" },
    },
    {
      name: "once the pages hold inputs back, Record is answered",
      happened: [opened, record, traceStarted, reporting, holding],
      todo: [[recordApplied, arrivalWait(page1, 1)]],
      state: { phase: "recording" },
    },
    {
      name: "the Visit Record starts is for the page as it is now, not as it opened",
      happened: [
        opened,
        {
          kind: "pageNavigated",
          page: page1,
          url: "http://shop.test/cart",
        },
        record,
      ],
      todo: [
        [
          {
            kind: "timeline",
            add: {
              kind: "visit",
              page: page1,
              url: "http://shop.test/cart",
              cause: "initial",
            },
          },
          startTrace,
          { kind: "deferReply" },
        ],
      ],
      state: { phase: "notRecording" },
    },
    {
      name: "Record with no page open is ignored",
      happened: [record],
      todo: [[reply("ignored")]],
      state: { phase: "notRecording" },
    },
    {
      name: "Record while recording is ignored",
      happened: [opened, ...started, record],
      todo: [[reply("ignored")]],
      state: { phase: "recording" },
    },
    {
      name: "Record pressed again before the first is answered is ignored, and the first still waits",
      happened: [opened, record, record, traceStarted, reporting, holding],
      todo: [
        [reply("ignored")],
        [reportInteractions],
        [holdInputs],
        [recordApplied, arrivalWait(page1, 1)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a click held before every page has confirmed is recorded like any other",
      happened: [opened, record, traceStarted, reporting, clickHeld(input1)],
      todo: [[takeSnapshot(snapshot1)]],
      state: { phase: "notRecording" },
    },
    {
      name: "Finish before the pages hold inputs back answers Record, then wraps up",
      happened: [opened, record, finish, traceStarted, reporting, holding],
      todo: [[recordApplied, ...wrapUp, reply("applied")], [], [], []],
      state: { phase: "wrappingUp" },
    },
    {
      name: "an outside end before the pages hold inputs back answers Record, then wraps up",
      happened: [opened, record, outsideEnd],
      todo: [[recordApplied, ...wrapUp]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a breakdown before the pages hold inputs back answers Record",
      happened: [opened, record, { kind: "brokeDown", reason: "no recorder" }],
      todo: [
        [
          recordApplied,
          { kind: "end", outcome: { kind: "failed", reason: "no recorder" } },
        ],
      ],
      state: {
        phase: "ended",
        outcome: { kind: "failed", reason: "no recorder" },
      },
    },
    {
      name: "a click before Record is not the recorder's: nothing is held, and its report is ignored",
      happened: [opened, reported],
      todo: [[]],
      state: { phase: "notRecording" },
    },

    // A held click.
    {
      name: "a held click gets its 'before', is passed on, and gets its 'after' once the page is settled",
      happened: [opened, ...started, ...oneClick],
      todo: [
        [takeSnapshot(snapshot1)],
        [keep(snapshot1), passOn(input1)],
        [waitForSettled(input1)],
        [readAfter(snapshot2)],
        [keep(snapshot2), letThrough(input1)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "the Interaction is written down when Playwright's report arrives after the 'after'",
      happened: [opened, ...started, ...oneClick, reported],
      todo: [[interaction(snapshot1, snapshot2)]],
      state: { phase: "recording" },
    },
    {
      name: "the Interaction is written down with its 'after' when the report came first",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        passedOn(input1, 33),
        reported,
        settled(input1),
        taken(snapshot2),
      ],
      todo: [
        [],
        [readAfter(snapshot2)],
        [
          keep(snapshot2),
          interaction(snapshot1, snapshot2, 33),
          letThrough(input1),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a report with no held input to belong to is ignored",
      happened: [opened, ...started, reported],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "a report of an input the gate does not hold claims no held click",
      happened: [
        opened,
        ...started,
        ...oneClick,
        {
          kind: "interactionReported",
          page: page1,
          report: { ...click, type: "fill" },
        },
      ],
      todo: [[waitForSettled(reported1)]],
      state: { phase: "recording" },
    },
    {
      name: "a second click waits while the first is given its 'before' and passed on, then one snapshot is the first's 'after' and the second's 'before'",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        clickHeld(input2),
        taken(snapshot1),
        passedOn(input1),
        taken(snapshot2),
      ],
      todo: [
        [takeSnapshot(snapshot1)],
        [],
        [keep(snapshot1), passOn(input1)],
        [takeSnapshot(snapshot2)],
        [keep(snapshot2), passOn(input2)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a click held while the page is still settling ends the wait: its 'before' is the earlier click's 'after'",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        passedOn(input1),
        clickHeld(input2),
        // The wait that was cut short ends later: nothing more is asked.
        settled(input1),
        taken(snapshot2),
      ],
      todo: [
        [waitForSettled(input1)],
        [takeSnapshot(snapshot2)],
        [],
        [keep(snapshot2), passOn(input2)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a click held while the earlier click's 'after' is being taken gets a 'before' of its own, and that 'after' the time of a read a held click waits on",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        passedOn(input1),
        settled(input1),
        clickHeld(input2),
        taken(snapshot2),
        taken(snapshot3),
      ],
      todo: [
        [readAfter(snapshot2)],
        [hurry(snapshot2)],
        [keep(snapshot2), takeSnapshot(snapshot3)],
        [keep(snapshot3), passOn(input2)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "reports go to held clicks in the order the clicks were held",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        passedOn(input1, 21),
        clickHeld(input2),
        taken(snapshot2),
        passedOn(input2, 22),
        settled(input2),
        taken(snapshot3),
        reported,
        reported,
      ],
      todo: [
        [interaction(snapshot1, snapshot2, 21)],
        [interaction(snapshot2, snapshot3, 22)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a snapshot nobody waits for is not kept",
      happened: [opened, ...started, taken(snapshot9)],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "a click whose page closes before it is passed on is dropped",
      happened: [
        opened,
        { kind: "pageOpened", page: page2, url },
        ...started,
        clickHeld(input1),
        { kind: "pageClosed", page: page1, pagesLeft: 1 },
        taken(snapshot1),
      ],
      todo: [[takeSnapshot(snapshot1)], [], []],
      state: { phase: "recording" },
    },
    {
      name: "a click whose page closes after it was passed on keeps its 'before' only",
      happened: [
        opened,
        { kind: "pageOpened", page: page2, url },
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        passedOn(input1),
        { kind: "pageClosed", page: page1, pagesLeft: 1 },
        reported,
      ],
      todo: [[], [interaction(snapshot1, null)]],
      state: { phase: "recording" },
    },

    // Finish.
    {
      name: "Finish stops holding inputs and starts the wrap-up time limit",
      happened: [opened, ...started, finish],
      todo: [[...wrapUp, reply("applied")]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "once the pages confirm that no input is held, the wrap-up takes a last snapshot, then saves",
      happened: [
        opened,
        ...started,
        finish,
        gateOff,
        taken(snapshot1),
        traceStopped,
        saved,
      ],
      todo: [
        [keep(snapshot1), stopTrace],
        [save],
        [
          {
            kind: "end",
            outcome: { kind: "saved", folder: "/project/rec_1", ...counted },
          },
        ],
      ],
      state: {
        phase: "ended",
        outcome: { kind: "saved", folder: "/project/rec_1", ...counted },
      },
    },
    {
      name: "the recorder shows that it is saving while the package is written",
      happened: [opened, ...started, finish, gateOff, taken(snapshot1)],
      todo: [[keep(snapshot1), stopTrace]],
      state: { phase: "saving" },
    },
    {
      name: "Finish after a recorded click saves once the last snapshot is in",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        finish,
        gateOff,
        taken(snapshot3),
      ],
      todo: [
        [...wrapUp, reply("applied")],
        [readAfter(snapshot3)],
        [keep(snapshot3), stopTrace],
      ],
      state: { phase: "saving" },
    },
    {
      name: "Finish while a click is held: the click is passed on and is in the package, and the pages hold inputs back until it has its 'after'",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        finish,
        taken(snapshot1),
        passedOn(input1),
        settled(input1),
        taken(snapshot2),
        gateOff,
        reported,
        taken(snapshot3),
      ],
      todo: [
        [takeSnapshot(snapshot1)],
        [startTimeLimit, reply("applied")],
        [keep(snapshot1), passOn(input1)],
        [waitForSettled(input1)],
        [readAfter(snapshot2)],
        [keep(snapshot2), holdNoMore],
        [readAfter(snapshot3)],
        [interaction(snapshot1, snapshot2)],
        [keep(snapshot3), stopTrace],
      ],
      state: { phase: "saving" },
    },
    {
      name: "a click held after Finish, before the pages confirm, is still passed on and recorded",
      happened: [
        opened,
        ...started,
        finish,
        clickHeld(input1),
        gateOff,
        taken(snapshot1),
        passedOn(input1),
      ],
      todo: [
        [takeSnapshot(snapshot1)],
        [],
        [keep(snapshot1), passOn(input1)],
        [waitForSettled(input1)],
      ],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a click held after Stop while an earlier click's page still changes ends that click at its own 'before', and is recorded with its own change",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        passedOn(input1),
        stop,
        clickHeld(input2),
        taken(snapshot2),
        passedOn(input2),
        settled(input2),
        taken(snapshot3),
        reported,
        reported,
        gateOff,
      ],
      todo: [
        [startTimeLimit, reply("applied")],
        [takeSnapshot(snapshot2)],
        [keep(snapshot2), passOn(input2)],
        [waitForSettled(input2)],
        [readAfter(snapshot3)],
        [keep(snapshot3), holdNoMore],
        [interaction(snapshot1, snapshot2)],
        [interaction(snapshot2, snapshot3)],
        [readAfter(snapshot4)],
      ],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a click held after Stop is saved when the recorder is ended from outside before it has its 'after'",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        passedOn(input1),
        stop,
        clickHeld(input2),
        outsideEnd,
        taken(snapshot2),
        passedOn(input2),
        settled(input2),
        taken(snapshot3),
        reported,
        reported,
        gateOff,
        taken(snapshot4),
      ],
      todo: [
        [],
        [keep(snapshot2), passOn(input2)],
        [waitForSettled(input2)],
        [readAfter(snapshot3)],
        [keep(snapshot3), holdNoMore],
        [interaction(snapshot1, snapshot2)],
        [interaction(snapshot2, snapshot3)],
        [readAfter(snapshot4)],
        [keep(snapshot4), stopTrace],
      ],
      state: { phase: "saving" },
    },
    {
      name: "the wrap-up waits for the report of a click that was already passed on",
      happened: [
        opened,
        ...started,
        ...oneClick,
        finish,
        gateOff,
        taken(snapshot3),
        reported,
      ],
      todo: [
        [readAfter(snapshot3)],
        [keep(snapshot3)],
        [interaction(snapshot1, snapshot2), stopTrace],
      ],
      state: { phase: "saving" },
    },
    {
      name: "when the time limit passes, the wrap-up saves without the report that never came",
      happened: [
        opened,
        ...started,
        ...oneClick,
        finish,
        gateOff,
        taken(snapshot3),
        { kind: "timeLimitPassed" },
      ],
      todo: [[keep(snapshot3)], [gaveUpOnInput(20, snapshot1), stopTrace]],
      state: { phase: "saving" },
    },
    {
      name: "the time limit passing after the save has begun does nothing",
      happened: [
        opened,
        ...started,
        finish,
        gateOff,
        taken(snapshot1),
        { kind: "timeLimitPassed" },
      ],
      todo: [[]],
      state: { phase: "saving" },
    },
    {
      name: "Finish pressed twice saves once: the second is ignored while wrapping up",
      happened: [opened, ...started, finish, finish],
      todo: [[reply("ignored")]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "Finish pressed twice saves once: the second is ignored while saving",
      happened: [opened, ...started, finish, gateOff, taken(snapshot1), finish],
      todo: [[reply("ignored")]],
      state: { phase: "saving" },
    },
    {
      name: "Finish after the package is saved is ignored",
      happened: [
        opened,
        ...started,
        finish,
        gateOff,
        taken(snapshot1),
        traceStopped,
        saved,
        finish,
      ],
      todo: [[reply("ignored")]],
      state: {
        phase: "ended",
        outcome: { kind: "saved", folder: "/project/rec_1", ...counted },
      },
    },
    {
      name: "a recording with nothing to save ends with 'empty'",
      happened: [
        opened,
        ...started,
        finish,
        gateOff,
        taken(snapshot1),
        traceStopped,
        { kind: "saved", folder: null },
      ],
      todo: [[{ kind: "end", outcome: { kind: "empty" } }]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },
    {
      name: "a saved recording ends with what its package counts",
      happened: [
        opened,
        ...started,
        finish,
        gateOff,
        taken(snapshot1),
        traceStopped,
        {
          kind: "saved",
          folder: "/project/rec_1",
          steps: 7,
          recordedWithLess: 1,
          gaps: 2,
        },
      ],
      todo: [
        [
          {
            kind: "end",
            outcome: {
              kind: "saved",
              folder: "/project/rec_1",
              steps: 7,
              recordedWithLess: 1,
              gaps: 2,
            },
          },
        ],
      ],
      state: { phase: "ended" },
    },
    {
      name: "a recording whose trace came without all its call ids says so in its outcome",
      happened: [
        opened,
        ...started,
        finish,
        gateOff,
        taken(snapshot1),
        { kind: "traceStopped", trace: { ...trace, withoutCallIds: true } },
        saved,
      ],
      todo: [
        [{ kind: "save", trace: { ...trace, withoutCallIds: true } }],
        [
          {
            kind: "end",
            outcome: {
              kind: "saved",
              folder: "/project/rec_1",
              ...counted,
              traceWithoutCallIds: true,
            },
          },
        ],
      ],
      state: { phase: "ended" },
    },

    // The trace (ticket #1274): one per recording, from the first Record to
    // the save, through every pause. Clear throws it away.
    {
      name: "Stop leaves the trace running: only Playwright's recorder is switched off",
      happened: [...stopped],
      todo: [[keep(snapshot1), stopReporting], []],
      state: { phase: "paused" },
    },
    {
      name: "Continue goes on in the trace that is running",
      happened: [...stopped, resume],
      todo: [[again(reportInteractions), { kind: "deferReply" }]],
      state: { phase: "paused" },
    },
    {
      name: "Finish while paused stops the trace, and the package is written once it is stopped",
      happened: [...stopped, finish, traceStopped],
      todo: [[reply("applied"), stopTrace], [save]],
      state: { phase: "saving" },
    },
    {
      name: "an outside end while paused stops the trace and saves",
      happened: [...stopped, outsideEnd, traceStopped],
      todo: [[stopTrace], [save]],
      state: { phase: "saving" },
    },
    {
      name: "the package is written once, whatever tells of the stopped trace again",
      happened: [...stopped, finish, traceStopped, traceStopped],
      todo: [[save], []],
      state: { phase: "saving" },
    },
    {
      name: "a trace that cannot be stopped does not lose the recording: the package is written without it",
      happened: [...stopped, finish, failed(stopTrace)],
      todo: [[{ kind: "save" }]],
      state: { phase: "saving" },
    },
    {
      name: "Finish is ignored while the trace is being stopped",
      happened: [...stopped, finish, finish],
      todo: [[reply("ignored")]],
      state: { phase: "saving" },
    },
    {
      name: "a trace that is thrown away and cannot be stopped changes nothing",
      happened: [...stopped, clear, failed(discardTrace)],
      todo: [[{ kind: "clear" }]],
      state: { phase: "notRecording" },
    },
    {
      name: "a trace that breaks after Record was answered changes nothing",
      happened: [opened, ...started, failed(startTrace)],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "a new recording after Clear starts a new trace",
      happened: [...stopped, clear, traceDiscarded, record],
      todo: [[startVisit, again(startTrace), { kind: "deferReply" }]],
      state: { phase: "notRecording" },
    },

    // The trace's order (review of ticket #1274): the lifecycle decides it,
    // and the browser only carries it out. A trace is started before the
    // recorder reports, and thrown away before Clear is over.
    {
      name: "a wrap-up does not take its last snapshots before the trace is started: a mark needs a trace",
      happened: [opened, record, finish, gateOff],
      todo: [[]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "once the trace is started, the wrap-up that waited takes its last snapshots",
      happened: [opened, record, finish, gateOff, traceStarted],
      todo: [[readAfter(snapshot1)]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "Clear is not over before the trace is confirmed gone: the recorder is still wrapping up",
      happened: [
        opened,
        ...started,
        clear,
        gateOff,
        taken(snapshot1),
        reportingOff,
      ],
      todo: [[discardTrace]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "Record pressed while the trace is being thrown away is answered 'ignored'",
      happened: [
        opened,
        ...started,
        clear,
        gateOff,
        taken(snapshot1),
        reportingOff,
        record,
      ],
      todo: [[reply("ignored")]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "once the trace is gone, Clear is over, and Record starts a new trace",
      happened: [
        opened,
        ...started,
        clear,
        gateOff,
        taken(snapshot1),
        reportingOff,
        traceDiscarded,
        record,
      ],
      todo: [[startVisit, again(startTrace), { kind: "deferReply" }]],
      state: { phase: "notRecording" },
    },
    {
      name: "a trace that cannot be thrown away still ends Clear: nothing waits for an answer that cannot come",
      happened: [
        opened,
        ...started,
        clear,
        gateOff,
        taken(snapshot1),
        reportingOff,
        failed(discardTrace),
      ],
      todo: [[{ kind: "clear" }]],
      state: { phase: "notRecording" },
    },
    {
      name: "Clear while paused waits for the trace too, and answers Record 'ignored' meanwhile",
      happened: [...stopped, clear, record],
      todo: [[reply("ignored")]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "the answer that the trace is gone is told once: a second one changes nothing",
      happened: [...stopped, clear, traceDiscarded, traceDiscarded],
      todo: [[]],
      state: { phase: "notRecording" },
    },
    {
      name: "the wrap-up's time limit passing while the trace is thrown away does not ask for it again",
      happened: [
        opened,
        ...started,
        clear,
        gateOff,
        taken(snapshot1),
        reportingOff,
        { kind: "timeLimitPassed" },
      ],
      todo: [[]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "an outside end while the trace is thrown away ends 'empty' once it is gone",
      happened: [
        opened,
        ...started,
        clear,
        gateOff,
        taken(snapshot1),
        reportingOff,
        outsideEnd,
        traceDiscarded,
      ],
      todo: [[{ kind: "clear" }, { kind: "end", outcome: { kind: "empty" } }]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },

    // A breakdown.
    {
      name: "a recorder that breaks down ends 'failed' with the reason",
      happened: [
        opened,
        ...started,
        finish,
        gateOff,
        taken(snapshot1),
        { kind: "brokeDown", reason: "ENOSPC: no space left on device" },
      ],
      todo: [
        [
          {
            kind: "end",
            outcome: {
              kind: "failed",
              reason: "ENOSPC: no space left on device",
            },
          },
        ],
      ],
      state: {
        phase: "ended",
        outcome: { kind: "failed", reason: "ENOSPC: no space left on device" },
      },
    },
    {
      name: "a package that cannot be written ends 'failed' with why, asking nothing of the storage state without --save-storage",
      happened: [
        opened,
        ...started,
        finish,
        gateOff,
        taken(snapshot1),
        traceStopped,
        { kind: "saveFailed", reason: "EEXIST: file already exists" },
      ],
      todo: [
        [
          {
            kind: "end",
            outcome: { kind: "failed", reason: "EEXIST: file already exists" },
          },
        ],
      ],
      state: {
        phase: "ended",
        outcome: { kind: "failed", reason: "EEXIST: file already exists" },
      },
    },
    {
      name: "a breakdown after the end changes nothing",
      happened: [outsideEnd, { kind: "brokeDown", reason: "too late" }],
      todo: [[]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },

    // An end from outside while recording.
    {
      name: "an outside end while recording wraps up and saves, as Finish does",
      happened: [opened, ...started, outsideEnd, gateOff, taken(snapshot1)],
      todo: [wrapUp, [readAfter(snapshot1)], [keep(snapshot1), stopTrace]],
      state: { phase: "saving" },
    },
    {
      name: "an outside end while wrapping up joins the wrap-up already running",
      happened: [opened, ...started, finish, outsideEnd],
      todo: [[]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "an outside end while saving joins the save already running",
      happened: [
        opened,
        ...started,
        finish,
        gateOff,
        taken(snapshot1),
        outsideEnd,
      ],
      todo: [[]],
      state: { phase: "saving" },
    },
    {
      name: "closing the last page while recording saves what was recorded, with no last snapshot of it",
      happened: [
        opened,
        ...started,
        { kind: "pageClosed", page: page1, pagesLeft: 0 },
        gateOff,
      ],
      todo: [wrapUp, [stopTrace]],
      state: { phase: "saving" },
    },

    // Visits.
    {
      name: "a page that goes to another address while recording starts a Visit there",
      happened: [opened, ...started, navigated("http://shop.test/cart")],
      todo: [
        [visitAt("http://shop.test/cart", "navigate"), arrivalWait(page1, 2)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a page opened while recording starts a Visit of its own",
      happened: [
        opened,
        ...started,
        {
          kind: "pageOpened",
          page: page2,
          url: "http://shop.test/help",
        },
      ],
      todo: [
        [
          visitAt("http://shop.test/help", "openPage", page2),
          arrivalWait(page2, 1),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a page opened blank while recording starts its Visit at the first address it goes to",
      happened: [
        opened,
        ...started,
        { kind: "pageOpened", page: page2, url: "about:blank" },
        navigated("http://shop.test/help", page2),
        navigated("http://shop.test/faq", page2),
      ],
      todo: [
        [],
        [
          visitAt("http://shop.test/help", "openPage", page2),
          arrivalWait(page2, 1),
        ],
        [
          visitAt("http://shop.test/faq", "navigate", page2),
          arrivalWait(page2, 2),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a page that goes elsewhere while not recording starts no Visit",
      happened: [opened, navigated("http://shop.test/cart")],
      todo: [[]],
      state: { phase: "notRecording" },
    },
    {
      name: "a held click whose document is gone before it reaches it is dropped, and the next click goes on",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        clickHeld(input2),
        taken(snapshot1),
        navigated("http://shop.test/cart"),
        { kind: "inputGone", input: input1 },
        // A report of the click is of no held click any more.
        reported,
      ],
      todo: [
        [keep(snapshot1), passOn(input1)],
        [visitAt("http://shop.test/cart", "navigate"), arrivalWait(page1, 2)],
        [takeSnapshot(snapshot2)],
        [],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a held click whose document is gone while wrapping up is dropped, and the recording saves",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        finish,
        { kind: "inputGone", input: input1 },
        gateOff,
        taken(snapshot2),
      ],
      todo: [
        [holdNoMore],
        [readAfter(snapshot2)],
        [keep(snapshot2), stopTrace],
      ],
      state: { phase: "saving" },
    },
    {
      name: "a page that went elsewhere while paused starts a Visit there at Continue, and the timeline is told at once that it left its Visit",
      happened: [...stopped, navigated("http://shop.test/cart"), resume],
      todo: [
        [
          {
            kind: "timeline",
            add: {
              kind: "elsewhere",
              page: page1,
              url: "http://shop.test/cart",
            },
          },
        ],
        [
          visitAt("http://shop.test/cart", "navigate"),
          again(reportInteractions),
          { kind: "deferReply" },
        ],
      ],
      state: { phase: "paused" },
    },
    {
      name: "a page that goes elsewhere twice while paused, first by its hash alone, has the timeline told each time: the second leaves its Visit",
      happened: [
        ...stopped,
        navigated(`${url}#reviews`),
        navigated("http://shop.test/cart"),
      ],
      todo: [
        [
          {
            kind: "timeline",
            add: { kind: "elsewhere", page: page1, url: `${url}#reviews` },
          },
        ],
        [
          {
            kind: "timeline",
            add: {
              kind: "elsewhere",
              page: page1,
              url: "http://shop.test/cart",
            },
          },
        ],
      ],
      state: { phase: "paused" },
    },
    {
      name: "a page opened while paused starts a Visit of its own at Continue",
      happened: [
        ...stopped,
        { kind: "pageOpened", page: page2, url: "about:blank" },
        navigated("http://shop.test/help", page2),
        resume,
      ],
      todo: [
        [],
        [],
        [
          visitAt("http://shop.test/help", "openPage", page2),
          again(reportInteractions),
          { kind: "deferReply" },
        ],
      ],
      state: { phase: "paused" },
    },
  ])("$name", ({ happened, todo, state }) => {
    const result = run(happened);
    expect(writes(result).slice(-todo.length)).toEqual(todo);
    // A row names the state it is about; what a wrap-up leads to has rows
    // of its own (ticket #1276).
    expect(result.state).toMatchObject(state);
  });

  // Ticket #1273, the full lifecycle: Stop, Continue, Clear, and every way
  // out of each state. A row that is a bug path of the lifecycle model says
  // which rule of the spec it keeps.
  it.each<{
    name: string;
    happened: Happening[];
    /** The lists of the last steps, one per step. */
    todo: ToDo[][];
    /** The phase it shows; what a wrap-up leads to may be left out. */
    state: Partial<RecorderPhase>;
  }>([
    // Stop.
    {
      name: "Stop wraps up as Finish does, and is answered at once",
      happened: [opened, ...started, stop],
      todo: [[...wrapUp, reply("applied")]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "once nothing is held back and the last snapshot is in, a wrap-up after Stop has Playwright's recorder switched off",
      happened: [opened, ...started, stop, gateOff, taken(snapshot1)],
      todo: [[readAfter(snapshot1)], [keep(snapshot1), stopReporting]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "the recorder is not paused before the pages confirm that they hold nothing back, whatever else is in (rule 3)",
      happened: [opened, ...started, stop, reportingOff, taken(snapshot1)],
      todo: [[], []],
      state: { phase: "wrappingUp" },
    },
    {
      name: "the recorder is paused once Playwright's recorder is off",
      happened: [...stopped],
      todo: [[]],
      state: { phase: "paused" },
    },
    {
      name: "while wrapping up, every command is ignored (rule 10)",
      happened: [opened, ...started, stop, stop, resume, clear, record, finish],
      todo: [
        [reply("ignored")],
        [reply("ignored")],
        [reply("ignored")],
        [reply("ignored")],
        [reply("ignored")],
      ],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a click held after Stop, before the pages confirm, is still recorded: the recorder is paused only after it",
      happened: [
        opened,
        ...started,
        stop,
        clickHeld(input1),
        gateOff,
        taken(snapshot1),
        passedOn(input1),
        settled(input1),
        taken(snapshot2),
        reported,
        taken(snapshot3),
        reportingOff,
      ],
      todo: [
        [takeSnapshot(snapshot1)],
        [],
        [keep(snapshot1), passOn(input1)],
        [waitForSettled(input1)],
        [readAfter(snapshot2)],
        [keep(snapshot2), readAfter(snapshot3)],
        [interaction(snapshot1, snapshot2)],
        [keep(snapshot3), stopReporting],
        [],
      ],
      state: { phase: "paused" },
    },
    {
      name: "Stop right after a click: the recorder is paused only once the click's report is in, so the report is not thrown away (rule 13)",
      happened: [
        opened,
        ...started,
        ...oneClick,
        stop,
        gateOff,
        taken(snapshot3),
        reported,
      ],
      todo: [
        [readAfter(snapshot3)],
        [keep(snapshot3)],
        [interaction(snapshot1, snapshot2), stopReporting],
      ],
      state: { phase: "wrappingUp" },
    },
    {
      name: "when the time limit passes, a wrap-up after Stop pauses without the report that never came",
      happened: [
        opened,
        ...started,
        ...oneClick,
        stop,
        gateOff,
        taken(snapshot3),
        { kind: "timeLimitPassed" },
      ],
      todo: [[keep(snapshot3)], [gaveUpOnInput(20, snapshot1), stopReporting]],
      state: { phase: "paused" },
    },
    {
      name: "when the time limit passes with a click still held, the click is passed on all the same (rule 1)",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        clickHeld(input2),
        stop,
        { kind: "timeLimitPassed" },
      ],
      todo: [
        [
          gaveUpOnInput(),
          gaveUpOnInput(),
          holdNoMore,
          passOn(input1),
          passOn(input2),
          stopReporting,
        ],
      ],
      state: { phase: "paused" },
    },
    {
      name: "when the time limit passes on a Finish with a click still held, the click is passed on before the save (rule 1)",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        finish,
        { kind: "timeLimitPassed" },
      ],
      todo: [[gaveUpOnInput(), holdNoMore, passOn(input1), stopTrace]],
      state: { phase: "saving" },
    },
    {
      name: "the time limit passing while Playwright's recorder is switched off pauses at once",
      happened: [
        opened,
        ...started,
        stop,
        gateOff,
        taken(snapshot1),
        { kind: "timeLimitPassed" },
        reportingOff,
      ],
      todo: [[], []],
      state: { phase: "paused" },
    },

    // Paused.
    {
      name: "a report that arrives while paused is ignored: nothing done while not recording appears (rules 3 and 13)",
      happened: [...stopped, reported],
      todo: [[]],
      state: { phase: "paused" },
    },
    {
      name: "a click a page still held back while paused is passed on at once, and is not recorded (rules 1 and 3)",
      happened: [...stopped, clickHeld(input1), passedOn(input1), reported],
      todo: [[passOn(input1)], [], []],
      state: { phase: "paused" },
    },
    {
      name: "a click a page held back before Record is passed on at once (rule 1)",
      happened: [opened, clickHeld(input1)],
      todo: [[passOn(input1)]],
      state: { phase: "notRecording" },
    },
    {
      name: "a click a page held back while the package is saved is passed on at once (rule 1)",
      happened: [
        opened,
        ...started,
        finish,
        gateOff,
        taken(snapshot1),
        clickHeld(input1),
      ],
      todo: [[passOn(input1)]],
      state: { phase: "saving" },
    },
    {
      name: "while paused, Stop and Record are ignored: no command is a toggle",
      happened: [...stopped, stop, record],
      todo: [[reply("ignored")], [reply("ignored")]],
      state: { phase: "paused" },
    },

    // Continue.
    {
      name: "Continue has Playwright report Interactions again, starts no Visit, and its answer waits",
      happened: [...stopped, resume],
      todo: [[again(reportInteractions), { kind: "deferReply" }]],
      state: { phase: "paused" },
    },
    {
      name: "Continue is answered once the pages hold inputs back again, and the page is read as it stands then",
      happened: [...stopped, resume, reporting, holding],
      todo: [[again(holdInputs)], [recordApplied, readAfter(snapshot2)]],
      state: { phase: "recording" },
    },
    {
      name: "after Continue the snapshots go on counting: the timeline is the same one, and a 'before' comes after every earlier 'after' (rule 12)",
      happened: [...stopped, resume, reporting, holding, clickHeld(input1)],
      todo: [[takeSnapshot(snapshot3)]],
      state: { phase: "recording" },
    },
    {
      name: "a report of a click made while paused that arrives after Continue claims nothing (rule 3)",
      happened: [...stopped, resume, reporting, holding, reported],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "Continue with nothing paused is ignored",
      happened: [opened, resume, ...started, resume],
      todo: [
        [reply("ignored")],
        ...started.map(() => expect.anything()),
        [reply("ignored")],
      ],
      state: { phase: "recording" },
    },

    // Clear.
    {
      name: "Clear while recording wraps up, and is answered at once",
      happened: [opened, ...started, clear],
      todo: [[...wrapUp, reply("applied")]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "once a wrap-up after Clear is over, everything recorded is thrown away and the recorder is not recording (rule 5)",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        clear,
        gateOff,
        taken(snapshot3),
        reportingOff,
        traceDiscarded,
      ],
      todo: [
        [...wrapUp, reply("applied")],
        [readAfter(snapshot3)],
        [keep(snapshot3), stopReporting],
        [discardTrace],
        [{ kind: "clear" }],
      ],
      state: { phase: "notRecording" },
    },
    {
      name: "a wrap-up after Clear waits for the report of a click that was passed on, so that it cannot arrive in the next recording (rule 5)",
      happened: [
        opened,
        ...started,
        ...oneClick,
        clear,
        gateOff,
        taken(snapshot3),
        reported,
      ],
      todo: [
        [keep(snapshot3)],
        [interaction(snapshot1, snapshot2), stopReporting],
      ],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a report the time limit gave up on is ignored after Clear, also once Record is pressed again (rule 5)",
      happened: [
        opened,
        ...started,
        ...oneClick,
        clear,
        gateOff,
        taken(snapshot3),
        { kind: "timeLimitPassed" },
        reported,
        traceDiscarded,
        ...started,
        reported,
      ],
      todo: [
        [gaveUpOnInput(20, snapshot1), stopReporting, discardTrace],
        [],
        [{ kind: "clear" }],
        [startVisit, again(startTrace), { kind: "deferReply" }],
        [again(reportInteractions)],
        [again(holdInputs)],
        [recordApplied, arrivalWait(page1, 1)],
        [],
      ],
      state: { phase: "recording" },
    },
    {
      name: "Clear while paused is answered at once, and throws everything away when the trace is gone",
      happened: [...stopped, clear, traceDiscarded],
      todo: [[discardTrace, reply("applied")], [{ kind: "clear" }]],
      state: { phase: "notRecording" },
    },
    {
      name: "after Clear, Record starts a recording of its own: a new Visit, and a first snapshot named anew, as no read asked before is answered for it",
      happened: [
        ...stopped,
        clear,
        traceDiscarded,
        ...started,
        clickHeld(input1),
      ],
      todo: [
        [startVisit, again(startTrace), { kind: "deferReply" }],
        [again(reportInteractions)],
        [again(holdInputs)],
        [recordApplied, arrivalWait(page1, 1)],
        [takeSnapshot(snapshot2)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "Clear with nothing recorded is ignored",
      happened: [opened, clear],
      todo: [[reply("ignored")]],
      state: { phase: "notRecording" },
    },

    // Finish and an end from outside, from every state (rule 9).
    {
      name: "Finish while paused is answered and saves at once: nothing is under way, and nothing of the pause is read",
      happened: [...stopped, finish],
      todo: [[reply("applied"), stopTrace]],
      state: { phase: "saving" },
    },
    {
      name: "an outside end while paused saves what was recorded",
      happened: [...stopped, outsideEnd, outsideEnd],
      todo: [[stopTrace], []],
      state: { phase: "saving" },
    },
    {
      name: "closing the last page while paused saves what was recorded",
      happened: [...stopped, { kind: "pageClosed", page: page1, pagesLeft: 0 }],
      todo: [[stopTrace]],
      state: { phase: "saving" },
    },
    {
      name: "an outside end during a wrap-up after Stop turns it into a save",
      happened: [
        opened,
        ...started,
        stop,
        outsideEnd,
        gateOff,
        taken(snapshot1),
      ],
      todo: [[], [readAfter(snapshot1)], [keep(snapshot1), stopTrace]],
      state: { phase: "saving" },
    },
    {
      name: "an outside end while Playwright's recorder is switched off after Stop saves once that is done",
      happened: [
        opened,
        ...started,
        stop,
        gateOff,
        taken(snapshot1),
        outsideEnd,
        reportingOff,
      ],
      todo: [[], [stopTrace]],
      state: { phase: "saving" },
    },
    {
      name: "an outside end during a wrap-up after Clear still throws everything away, and ends with 'empty'",
      happened: [
        opened,
        ...started,
        clear,
        outsideEnd,
        gateOff,
        taken(snapshot1),
        traceDiscarded,
      ],
      todo: [
        [],
        [readAfter(snapshot1)],
        [keep(snapshot1), discardTrace],
        [{ kind: "clear" }, { kind: "end", outcome: { kind: "empty" } }],
      ],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },
    {
      name: "an outside end after Clear ends with 'empty'",
      happened: [...stopped, clear, outsideEnd, traceDiscarded],
      todo: [[{ kind: "clear" }, { kind: "end", outcome: { kind: "empty" } }]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },

    // A request the browser could not carry out: nothing waits for ever.
    {
      name: "Record is answered 'ignored' and the recorder ends 'failed' when Playwright's recorder cannot be started",
      happened: [opened, record, traceStarted, failed(reportInteractions)],
      todo: [[{ kind: "replyDeferred", result: "ignored" }, cannotStart]],
      state: {
        phase: "ended",
        outcome: {
          kind: "failed",
          reason: "Recording could not start. It broke.",
        },
      },
    },
    {
      name: "Record is answered 'ignored' and the recorder ends 'failed' when the trace cannot be started",
      happened: [opened, record, failed(startTrace)],
      todo: [[{ kind: "replyDeferred", result: "ignored" }, cannotStart]],
      state: {
        phase: "ended",
        outcome: {
          kind: "failed",
          reason: "Recording could not start. It broke.",
        },
      },
    },
    {
      name: "Record is answered 'ignored' and the recorder ends 'failed' when the pages cannot hold inputs back",
      happened: [opened, record, traceStarted, reporting, failed(holdInputs)],
      todo: [[{ kind: "replyDeferred", result: "ignored" }, cannotStart]],
      state: {
        phase: "ended",
        outcome: {
          kind: "failed",
          reason: "Recording could not start. It broke.",
        },
      },
    },
    {
      name: "Continue is answered 'ignored' and the recorder stays paused when Playwright's recorder cannot be switched on: what was recorded is kept",
      happened: [...stopped, resume, failed(reportInteractions), finish],
      todo: [
        [{ kind: "replyDeferred", result: "ignored" }],
        [reply("applied"), stopTrace],
      ],
      state: { phase: "saving" },
    },
    {
      name: "Continue is answered 'ignored' when the pages cannot hold inputs back, and what it switched on is switched off again",
      happened: [
        ...stopped,
        resume,
        reporting,
        failed(holdInputs),
        gateOff,
        reportingOff,
      ],
      todo: [
        [
          again(holdNoMore),
          again(stopReporting),
          { kind: "replyDeferred", result: "ignored" },
        ],
        [],
        [],
      ],
      state: { phase: "paused" },
    },
    {
      name: "a failure to start that comes when recording has started changes nothing",
      happened: [opened, ...started, failed(reportInteractions)],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "pages that cannot confirm that they hold nothing back count as having confirmed: the wrap-up goes on",
      happened: [opened, ...started, stop, failed(wrapUp[0]!)],
      todo: [[readAfter(snapshot1)]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "the recorder pauses also when Playwright's recorder cannot be switched off: its reports are ignored from then on",
      happened: [
        opened,
        ...started,
        stop,
        gateOff,
        taken(snapshot1),
        failed(stopReporting),
        reported,
      ],
      todo: [[], []],
      state: { phase: "paused" },
    },
    // Issue #1525, its third page shape: a page whose read never answers.
    {
      name: "a click whose 'before' cannot be taken, on a page never read, is passed on and starts at a read the timeline is told was lost (rules 1 and 2)",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        failed(takeSnapshot(snapshot1)),
        passedOn(input1),
        settled(input1),
        taken(snapshot3),
        reported,
      ],
      todo: [
        [lostRead(snapshot2), passOn(input1)],
        [waitForSettled(input1)],
        [readAfter(snapshot3)],
        [keep(snapshot3), letThrough(input1)],
        [interaction(snapshot2, snapshot3)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a click whose 'before' cannot be taken starts from its page's last read, with nothing lost (rules 1 and 2)",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        clickHeld(input2),
        failed(takeSnapshot(snapshot3)),
        passedOn(input2, 22),
        settled(input2),
        taken(snapshot4),
        reported,
      ],
      todo: [
        [passOn(input2)],
        [waitForSettled(input2)],
        [readAfter(snapshot4)],
        [keep(snapshot4), letThrough(input2)],
        [fromLastRead(interaction(snapshot2, snapshot4, 22))],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a page's last read is no start for a click once the page is at another document: the click starts at a lost read",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        navigated("http://shop.test/cart"),
        clickHeld(input2),
        failed(takeSnapshot(snapshot3)),
        passedOn(input2),
      ],
      todo: [
        [lostRead(snapshot4, "http://shop.test/cart"), passOn(input2)],
        [waitForSettled(input2)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a click held while the read after the click before it is under way gives that read the time of a read a held click waits on, once",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        passedOn(input1),
        settled(input1),
        clickHeld(input2),
        clickHeld(input3),
      ],
      todo: [[readAfter(snapshot2)], [hurry(snapshot2)], []],
      state: { phase: "recording" },
    },
    {
      name: "a click held while the page settles after the one before shares one read with it, a read a held click waits on",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        passedOn(input1),
        clickHeld(input2),
      ],
      todo: [[takeSnapshot(snapshot2)]],
      state: { phase: "recording" },
    },
    {
      name: "a click whose 'before' could not be taken keeps its own report, and the next click the next (rule 13)",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        failed(takeSnapshot(snapshot1)),
        passedOn(input1),
        clickHeld(input2),
        taken(snapshot3),
        passedOn(input2, 22),
        settled(input2),
        taken(snapshot4),
        reported,
        reported,
      ],
      todo: [
        [interaction(snapshot2, snapshot3)],
        [interaction(snapshot3, snapshot4, 22)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a click whose 'after' cannot be taken ends at a read the timeline is told was lost, which is the page's latest",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        passedOn(input1),
        settled(input1),
        reported,
        failed(takeSnapshot(snapshot2)),
      ],
      todo: [
        [
          lostRead(snapshot3),
          interaction(snapshot1, snapshot3),
          letThrough(input1),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a last snapshot that cannot be taken is left out: the wrap-up goes on",
      happened: [
        opened,
        ...started,
        finish,
        gateOff,
        failed(takeSnapshot(snapshot1)),
      ],
      todo: [[stopTrace]],
      state: { phase: "saving" },
    },
    {
      name: "a click that cannot be passed on is dropped, and the next one of its page goes on",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        clickHeld(input2),
        taken(snapshot1),
        failed(passOn(input1)),
        reported,
      ],
      todo: [[takeSnapshot(snapshot2)], []],
      state: { phase: "recording" },
    },
    {
      name: "a wait for a Settled Page that breaks is over: the 'after' is taken",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        passedOn(input1),
        failed(waitForSettled(input1)),
      ],
      todo: [[readAfter(snapshot2)]],
      state: { phase: "recording" },
    },
    {
      name: "a request that failed when nothing is recorded any more changes nothing",
      happened: [
        ...stopped,
        failed(takeSnapshot(snapshot1)),
        failed(passOn(input1)),
        failed(stopReporting),
        failed(wrapUp[0]!),
      ],
      todo: [[], [], [], []],
      state: { phase: "paused" },
    },
  ])("$name", ({ happened, todo, state }) => {
    const result = run(happened);
    expect(writes(result).slice(-todo.length)).toEqual(todo);
    // A row names the state it is about; what a wrap-up leads to has rows
    // of its own (ticket #1276).
    expect(result.state).toMatchObject(state);
  });

  it("saves once, however often Finish is pressed", () => {
    const { todo } = run([
      opened,
      ...started,
      finish,
      finish,
      gateOff,
      finish,
      taken(snapshot1),
      finish,
      traceStopped,
      saved,
      finish,
    ]);

    expect(todo.flat().filter((item) => item.kind === "save")).toHaveLength(1);
    expect(todo.flat().filter((item) => item.kind === "end")).toHaveLength(1);
  });
});

// Ticket #1356: --save-storage. Once the outcome is decided, and the package
// is written with its trace over, the recorded context's storage state is
// saved; the recorder ends when that is answered. Nothing it does is
// recorded: the recording is over.
describe("the lifecycle, for the storage state", () => {
  /** A recorder started with --save-storage. */
  const savingStorage: LifecycleState = { ...initialState, savesStorage: true };
  const savedPackage = [
    opened,
    ...started,
    finish,
    gateOff,
    taken(snapshot1),
    traceStopped,
    saved,
  ];
  const endSaved: ToDo = {
    kind: "end",
    outcome: { kind: "saved", folder: "/project/rec_1", ...counted },
  };
  /** A Record that could not start, whose storage state was not saved. */
  const notStarted = {
    kind: "failed",
    reason: "Recording could not start. It broke.",
    storageNotSaved: "It broke.",
  } as const;
  /** The end of a saved package whose storage state could not be saved,
   * with why. */
  const savedWithoutStorage = {
    kind: "end",
    outcome: {
      kind: "saved",
      folder: "/project/rec_1",
      ...counted,
      storageNotSaved: "It broke.",
    },
  } as const satisfies ToDo;

  it.each<{
    name: string;
    happened: Happening[];
    todo: ToDo[][];
    state: Partial<RecorderPhase>;
  }>([
    {
      name: "an outside end before anything was recorded saves the storage state, then ends 'empty'",
      happened: [outsideEnd, storageSaved],
      todo: [[saveStorage], [endEmpty]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },
    {
      name: "closing the last page saves the storage state, then ends 'empty'",
      happened: [
        opened,
        { kind: "pageClosed", page: page1, pagesLeft: 0 },
        storageSaved,
      ],
      todo: [[saveStorage], [endEmpty]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },
    {
      name: "an outside end while a recording is thrown away saves the storage state once its trace is gone",
      happened: [...stopped, clear, outsideEnd, traceDiscarded, storageSaved],
      todo: [[{ kind: "clear" }, saveStorage], [endEmpty]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },
    {
      name: "a Record whose trace cannot start saves the storage state at once, and ends 'failed'",
      happened: [opened, record, failed(startTrace), storageSaved],
      todo: [
        [{ kind: "replyDeferred", result: "ignored" }, saveStorage],
        [cannotStart],
      ],
      state: {
        phase: "ended",
        outcome: {
          kind: "failed",
          reason: "Recording could not start. It broke.",
        },
      },
    },
    {
      name: "a Record that cannot start after its trace started throws the trace away, then saves the storage state, and ends 'failed'",
      happened: [
        opened,
        record,
        traceStarted,
        reporting,
        failed(holdInputs),
        traceDiscarded,
        storageSaved,
      ],
      todo: [
        [{ kind: "replyDeferred", result: "ignored" }, discardTrace],
        [saveStorage],
        [cannotStart],
      ],
      state: {
        phase: "ended",
        outcome: {
          kind: "failed",
          reason: "Recording could not start. It broke.",
        },
      },
    },
    {
      name: "a package that cannot be written saves the storage state all the same, and ends 'failed' with why",
      happened: [
        ...savedPackage.slice(0, -1),
        { kind: "saveFailed", reason: "EEXIST: file already exists" },
        storageSaved,
      ],
      todo: [
        [saveStorage],
        [
          {
            kind: "end",
            outcome: { kind: "failed", reason: "EEXIST: file already exists" },
          },
        ],
      ],
      state: {
        phase: "ended",
        outcome: { kind: "failed", reason: "EEXIST: file already exists" },
      },
    },
    {
      name: "a package told not written when no save is under way changes nothing",
      happened: [opened, { kind: "saveFailed", reason: "too late" }],
      todo: [[]],
      state: { phase: "notRecording" },
    },
    {
      name: "the storage state is saved once the package is written, and the recorder shows that it is saving meanwhile",
      happened: savedPackage,
      todo: [[saveStorage]],
      state: { phase: "saving" },
    },
    {
      name: "the recorder ends with the package once the storage state is saved",
      happened: [...savedPackage, storageSaved],
      todo: [[endSaved]],
      state: {
        phase: "ended",
        outcome: { kind: "saved", folder: "/project/rec_1", ...counted },
      },
    },
    {
      name: "a storage state that cannot be saved is said in the outcome, with why, and the recording is saved all the same",
      happened: [...savedPackage, failed(saveStorage)],
      todo: [[savedWithoutStorage]],
      state: {
        phase: "ended",
        outcome: savedWithoutStorage.outcome,
      },
    },
    {
      name: "a storage state that cannot be saved with nothing recorded is said in the outcome, which stays 'empty'",
      happened: [outsideEnd, failed(saveStorage)],
      todo: [
        [saveStorage],
        [
          {
            kind: "end",
            outcome: { kind: "empty", storageNotSaved: "It broke." },
          },
        ],
      ],
      state: {
        phase: "ended",
        outcome: { kind: "empty", storageNotSaved: "It broke." },
      },
    },
    {
      name: "the storage state is saved with nothing recorded too",
      happened: [opened, outsideEnd],
      todo: [[saveStorage]],
      state: { phase: "saving" },
    },
    {
      name: "a command while the storage state is saved is ignored",
      happened: [...savedPackage, finish],
      todo: [[reply("ignored")]],
      state: { phase: "saving" },
    },
    {
      name: "an outside end while the storage state is saved changes nothing",
      happened: [...savedPackage, outsideEnd],
      todo: [[]],
      state: { phase: "saving" },
    },
    {
      name: "closing the last page while the storage state is saved changes nothing",
      happened: [
        ...savedPackage,
        { kind: "pageClosed", page: page1, pagesLeft: 0 },
      ],
      todo: [[]],
      state: { phase: "saving" },
    },
    {
      name: "a click a page holds back while the storage state is saved is passed on, and nothing is recorded",
      happened: [...savedPackage, clickHeld(input1)],
      todo: [[passOn(input1)]],
      state: { phase: "saving" },
    },
    {
      name: "a report while the storage state is saved is ignored",
      happened: [...savedPackage, reported],
      todo: [[]],
      state: { phase: "saving" },
    },
    {
      name: "a Record that cannot start, after its trace started, saves the storage state once the trace is gone, or could not be stopped in time",
      happened: [
        opened,
        record,
        traceStarted,
        failed(reportInteractions),
        failed(discardTrace),
      ],
      todo: [[saveStorage]],
      state: { phase: "saving" },
    },
    {
      name: "a storage state told saved while a failed start's trace is thrown away changes nothing: the save was not asked",
      happened: [
        opened,
        record,
        traceStarted,
        failed(reportInteractions),
        storageSaved,
      ],
      todo: [[]],
      state: { phase: "saving" },
    },
    {
      name: "a failure to save the storage state while a failed start's trace is thrown away changes nothing: the save was not asked",
      happened: [
        opened,
        record,
        traceStarted,
        failed(reportInteractions),
        failed(saveStorage),
      ],
      todo: [[]],
      state: { phase: "saving" },
    },
    {
      name: "an outside end while a failed start's trace is thrown away changes nothing",
      happened: [
        opened,
        record,
        traceStarted,
        failed(reportInteractions),
        outsideEnd,
      ],
      todo: [[]],
      state: { phase: "saving" },
    },
    {
      name: "a breakdown while a failed start's trace is thrown away ends at once, with the outcome decided and the storage state not saved",
      happened: [
        opened,
        record,
        traceStarted,
        failed(reportInteractions),
        { kind: "brokeDown", reason: "It broke." },
      ],
      todo: [[{ kind: "end", outcome: notStarted }]],
      state: { phase: "ended", outcome: notStarted },
    },
    {
      name: "a storage state told saved when no end waits for it changes nothing",
      happened: [opened, storageSaved],
      todo: [[]],
      state: { phase: "notRecording" },
    },
    {
      name: "a storage state told saved a second time changes nothing",
      happened: [outsideEnd, storageSaved, storageSaved],
      todo: [[]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },
    {
      name: "a failure to save the storage state when no end waits for it changes nothing",
      happened: [outsideEnd, storageSaved, failed(saveStorage)],
      todo: [[]],
      state: { phase: "ended", outcome: { kind: "empty" } },
    },
    {
      name: "a breakdown while the storage state is saved ends at once, with the outcome decided and the storage state not saved: nothing would hear the answer",
      happened: [...savedPackage, { kind: "brokeDown", reason: "It broke." }],
      todo: [[savedWithoutStorage]],
      state: { phase: "ended", outcome: savedWithoutStorage.outcome },
    },
  ])("$name", ({ happened, todo, state }) => {
    const result = run(happened, savingStorage);
    expect(result.todo.slice(-todo.length)).toEqual(todo);
    expect(result.state).toMatchObject(state);
  });

  it.each<{ name: string; happened: Happening[]; of: ToDo; awaited: boolean }>([
    {
      name: "a Record that cannot start waits for its trace to be thrown away",
      happened: [opened, record, traceStarted, failed(reportInteractions)],
      of: discardTrace,
      awaited: true,
    },
    {
      name: "a Record that cannot start waits for no trace that never started",
      happened: [opened, record, failed(startTrace)],
      of: discardTrace,
      awaited: false,
    },
    {
      name: "a Record that cannot start does not wait for the storage state while its trace is thrown away",
      happened: [opened, record, traceStarted, failed(reportInteractions)],
      of: saveStorage,
      awaited: false,
    },
    {
      name: "an end waits for the storage state to be saved",
      happened: [outsideEnd],
      of: saveStorage,
      awaited: true,
    },
    {
      name: "an end whose storage state is saved waits for it no more",
      happened: [outsideEnd, storageSaved],
      of: saveStorage,
      awaited: false,
    },
    {
      name: "a save does not wait for the storage state before the package is written",
      happened: [...stopped, finish],
      of: saveStorage,
      awaited: false,
    },
  ])("$name", ({ happened, of, awaited }) => {
    let state = savingStorage;
    for (const happening of happened) state = step(state, happening).state;
    if (of.kind !== "browser") throw new Error("Not a request.");
    expect(awaitsAnswer(state, of.ask)).toBe(awaited);
  });

  it("offers no command while the storage state is saved", () => {
    let state = savingStorage;
    for (const happening of savedPackage) state = step(state, happening).state;
    expect(offered(state)).toEqual([]);
  });
});

// Ticket #1276: what the window shows of the lifecycle. While it wraps up,
// the state says what the wrap-up leads to, and in every state it says which
// commands apply now, so that the window offers only those.
describe("what the lifecycle shows", () => {
  /** The state after these things happened, and the commands it offers. */
  const after = (happened: readonly Happening[]) => {
    let state = initialState;
    for (const happening of happened) state = step(state, happening).state;
    return { shown: shown(state), offered: offered(state) };
  };

  it.each<{ name: string; happened: Happening[]; shown: RecorderPhase }>([
    {
      name: "a wrap-up after Stop leads to a pause",
      happened: [opened, ...started, stop],
      shown: { phase: "wrappingUp", then: "pause" },
    },
    {
      name: "a wrap-up after Clear leads to clearing",
      happened: [opened, ...started, clear],
      shown: { phase: "wrappingUp", then: "clear" },
    },
    {
      name: "a wrap-up after Finish leads to saving",
      happened: [opened, ...started, finish],
      shown: { phase: "wrappingUp", then: "save" },
    },
    {
      name: "an outside end turns a wrap-up that would pause into one that saves",
      happened: [opened, ...started, stop, outsideEnd],
      shown: { phase: "wrappingUp", then: "save" },
    },
    {
      name: "an outside end leaves a wrap-up that clears clearing",
      happened: [opened, ...started, clear, outsideEnd],
      shown: { phase: "wrappingUp", then: "clear" },
    },
    // Rule 13: "recording" is shown only once a click is certain to be
    // recorded, when Record is answered. A click given before Playwright
    // reports and the pages hold inputs back is the page's alone.
    {
      name: "while Record waits for Playwright to report, it still shows not recording",
      happened: [opened, record],
      shown: { phase: "notRecording" },
    },
    {
      name: "while Record waits for the pages to hold inputs back, it still shows not recording",
      happened: [opened, record, reporting],
      shown: { phase: "notRecording" },
    },
    {
      name: "once the pages hold inputs back, Record is answered and it shows recording",
      happened: [opened, ...started],
      shown: { phase: "recording" },
    },
    {
      name: "while Continue waits for Playwright and the pages, it still shows paused",
      happened: [...stopped, resume, reporting],
      shown: { phase: "paused" },
    },
  ])("$name", ({ happened, shown }) => {
    expect(after(happened).shown).toEqual(shown);
  });

  it.each<{ name: string; happened: Happening[]; offered: string[] }>([
    { name: "no page open: nothing applies", happened: [], offered: [] },
    {
      name: "not recording, with a page open: Record",
      happened: [opened],
      offered: ["record"],
    },
    {
      name: "recording: Finish, Stop, Clear, Discard, Restore, Assert visibility and the highlight",
      happened: [opened, ...started],
      offered: [
        "finish",
        "stop",
        "clear",
        "discard",
        "restore",
        "assertVisibility",
        "highlight",
        "clearHighlight",
      ],
    },
    {
      name: "while Record waits for the pages: Finish, Stop, Clear, Discard, Restore and the highlight",
      happened: [opened, record],
      offered: [
        "finish",
        "stop",
        "clear",
        "discard",
        "restore",
        "highlight",
        "clearHighlight",
      ],
    },
    {
      name: "wrapping up towards a pause: Discard and Restore",
      happened: [opened, ...started, stop],
      offered: ["discard", "restore"],
    },
    {
      name: "wrapping up towards a save: nothing applies",
      happened: [opened, ...started, finish],
      offered: [],
    },
    {
      name: "wrapping up towards a clear: nothing applies",
      happened: [opened, ...started, clear],
      offered: [],
    },
    {
      name: "paused: Finish, Continue, Clear, Discard, Restore and the highlight",
      happened: stopped,
      offered: [
        "finish",
        "continue",
        "clear",
        "discard",
        "restore",
        "highlight",
        "clearHighlight",
      ],
    },
    {
      name: "saving: nothing applies",
      happened: [...stopped, finish],
      offered: [],
    },
    {
      name: "ended: nothing applies",
      happened: [outsideEnd],
      offered: [],
    },
  ])("$name", ({ happened, offered }) => {
    expect(after(happened).offered).toEqual(offered);
  });
});

// Every kind of input: clicks of more than one count, key presses, typing,
// and the inputs Playwright reports that the gate never holds.
describe("the lifecycle, for every kind of input", () => {
  const held = (input: InputId, what: HeldInput): Happening => ({
    kind: "inputHeld",
    input,
    page: page1,
    held: what,
  });
  const clickOf = (count: number): InteractionReport => ({
    ...click,
    values: { button: "left", clickCount: count },
  });
  const enter: InteractionReport = {
    type: "press",
    selector: "internal:role=textbox",
    target: null,
    values: { key: "Enter", modifiers: 0 },
  };
  const fill = (text: string): InteractionReport => ({
    type: "fill",
    selector: "internal:role=textbox",
    target: null,
    values: { text },
  });
  const choose: InteractionReport = {
    type: "select",
    selector: "internal:role=combobox",
    target: null,
    values: { options: ["eggs"] },
  };
  const revised = (report: InteractionReport): Happening => ({
    kind: "interactionRevised",
    page: page1,
    report,
  });
  const fromReport = (
    report: InteractionReport,
    before: SnapshotId,
    after: SnapshotId
  ): ToDo => ({
    kind: "timeline",
    add: {
      kind: "interaction",
      interaction: {
        page: page1,
        report,
        before,
        after,
        at: 10,
        beforeFromReport: true,
      },
    },
  });
  const reportedAs = (report: InteractionReport): Happening => ({
    kind: "interactionReported",
    page: page1,
    report,
  });
  const written = (
    report: InteractionReport,
    before: SnapshotId,
    after: SnapshotId | null,
    at = 20
  ): ToDo => ({
    kind: "timeline",
    add: {
      kind: "interaction",
      interaction: { page: page1, report, before, after, at },
    },
  });
  /** Two clicks of one double click, from held to settled. */
  const doubleClick = [
    held(input1, { kind: "click", count: 1 }),
    held(input2, { kind: "click", count: 2 }),
    taken(snapshot1),
    passedOn(input1, 21),
    taken(snapshot2),
    passedOn(input2, 22),
    settled(input2),
    taken(snapshot3),
  ];

  it("sends the covered click count when Playwright reports only the last two clicks of a triple click together", () => {
    const report = {
      ...clickOf(3),
      heldClick: { document: clickDocumentId("doc"), seq: 3, count: 3 },
    };
    const state = [
      opened,
      ...started,
      held(input1, { kind: "click", count: 1 }),
      held(input2, { kind: "click", count: 2 }),
      held(input3, { kind: "click", count: 3 }),
      taken(snapshot1),
      passedOn(input1, 21),
      taken(snapshot2),
      reportedAs(clickOf(1)),
      passedOn(input2, 22),
      taken(snapshot3),
      passedOn(input3, 23),
      settled(input3),
      taken(snapshot4),
    ].reduce<LifecycleState>(
      (state, event) => step(state, event).state,
      initialState
    );

    expect(step(state, reportedAs(report)).todo).toContainEqual({
      kind: "timeline",
      add: {
        kind: "interaction",
        interaction: {
          page: page1,
          report,
          coveredClicks: 1,
          before: snapshot2,
          after: snapshot4,
          at: 22,
        },
      },
    });
  });

  it.each<{
    name: string;
    happened: Happening[];
    todo: ToDo[][];
    /** The phase it shows; what a wrap-up leads to may be left out. */
    state: Partial<RecorderPhase>;
  }>([
    {
      name: "one report of a double click covers both held clicks: one Interaction from the first's 'before' to the second's 'after'",
      happened: [opened, ...started, ...doubleClick, reportedAs(clickOf(2))],
      todo: [[written(clickOf(2), snapshot1, snapshot3, 21)]],
      state: { phase: "recording" },
    },
    {
      name: "a double click reported as two clicks is two Interactions",
      happened: [
        opened,
        ...started,
        ...doubleClick,
        reportedAs(clickOf(1)),
        reportedAs(clickOf(2)),
      ],
      todo: [
        [written(clickOf(1), snapshot1, snapshot2, 21)],
        [written(clickOf(2), snapshot2, snapshot3, 22)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "the wrap-up saves a double click once its one report is in, without waiting out the time limit",
      happened: [
        opened,
        ...started,
        ...doubleClick,
        finish,
        gateOff,
        taken(snapshot4),
        reportedAs(clickOf(2)),
      ],
      todo: [
        [keep(snapshot4)],
        [written(clickOf(2), snapshot1, snapshot3, 21), stopTrace],
      ],
      state: { phase: "saving" },
    },
    {
      name: "a held key press gets its 'before', is passed on, and is written down with its report",
      happened: [
        opened,
        ...started,
        held(input1, { kind: "press" }),
        taken(snapshot1),
        passedOn(input1),
        settled(input1),
        taken(snapshot2),
        reportedAs(enter),
      ],
      todo: [
        [takeSnapshot(snapshot1)],
        [keep(snapshot1), passOn(input1)],
        [waitForSettled(input1)],
        [readAfter(snapshot2)],
        [keep(snapshot2), letThrough(input1)],
        [written(enter, snapshot1, snapshot2)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a key press held while a click is held waits behind the click, and each report goes to its own kind of input",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        held(input2, { kind: "press" }),
        taken(snapshot1),
        passedOn(input1, 21),
        taken(snapshot2),
        passedOn(input2, 22),
        settled(input2),
        taken(snapshot3),
        reported,
        reportedAs(enter),
      ],
      todo: [
        [takeSnapshot(snapshot1)],
        [],
        [keep(snapshot1), passOn(input1)],
        [takeSnapshot(snapshot2)],
        [keep(snapshot2), passOn(input2)],
        [waitForSettled(input2)],
        [readAfter(snapshot3)],
        [keep(snapshot3), letThrough(input2)],
        [interaction(snapshot1, snapshot2, 21)],
        [written(enter, snapshot2, snapshot3, 22)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a held click whose report never comes is left out once a later input is reported: reports come in order",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        held(input2, { kind: "press" }),
        taken(snapshot1),
        passedOn(input1, 21),
        taken(snapshot2),
        passedOn(input2, 22),
        settled(input2),
        taken(snapshot3),
        reportedAs(enter),
      ],
      todo: [[written(enter, snapshot2, snapshot3, 22)]],
      state: { phase: "recording" },
    },

    // Typing waits behind a held input.
    {
      name: "a key typed while a click is held waits: the click's 'after' is taken before the typing reaches the page, which gets no snapshot or wait of its own",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        held(input2, { kind: "typing" }),
        taken(snapshot1),
        passedOn(input1, 21),
        taken(snapshot2),
        passedOn(input2, 22),
        reported,
      ],
      todo: [
        [takeSnapshot(snapshot1)],
        [],
        [keep(snapshot1), passOn(input1)],
        [takeSnapshot(snapshot2)],
        [keep(snapshot2), passOn(input2)],
        [letThrough(input2)],
        [interaction(snapshot1, snapshot2, 21)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "keys typed one after another while held are passed on in order, with no snapshot between them",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        held(input2, { kind: "typing" }),
        held(input3, { kind: "typing" }),
        taken(snapshot1),
        passedOn(input1),
        taken(snapshot2),
        passedOn(input2),
        passedOn(input3),
      ],
      todo: [
        [keep(snapshot2), passOn(input2)],
        [passOn(input3)],
        [letThrough(input3)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "after Record a page holds what follows until its first input has a 'before': a key typed first gets one, then the page lets inputs through",
      happened: [
        opened,
        ...started,
        held(input1, { kind: "typing" }),
        taken(snapshot1),
        passedOn(input1),
      ],
      todo: [
        [takeSnapshot(snapshot1)],
        [keep(snapshot1), passOn(input1)],
        [letThrough(input1)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a page lets inputs through once a held click has its 'after' and nothing else is held",
      happened: [opened, ...started, ...oneClick],
      todo: [
        [takeSnapshot(snapshot1)],
        [keep(snapshot1), passOn(input1)],
        [waitForSettled(input1)],
        [readAfter(snapshot2)],
        [keep(snapshot2), letThrough(input1)],
      ],
      state: { phase: "recording" },
    },

    // What Playwright reports that the gate never holds.
    {
      name: "typing is written from the page's latest snapshot to its 'after' on a Settled Page, once the next input comes",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        clickHeld(input2),
      ],
      todo: [
        [waitForSettled(reported1)],
        [readAfter(snapshot3)],
        [keep(snapshot3)],
        [takeSnapshot(snapshot4), fromReport(fill("m"), snapshot2, snapshot3)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "the wrap-up writes typing that has its 'after', at the last: it can be revised until then",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        finish,
        gateOff,
        taken(snapshot4),
      ],
      todo: [
        [...wrapUp, reply("applied")],
        [readAfter(snapshot4)],
        [
          keep(snapshot4),
          fromReport(fill("m"), snapshot2, snapshot3),
          stopTrace,
        ],
      ],
      state: { phase: "saving" },
    },
    {
      name: "Playwright's revision of typing replaces its report",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(fill("m")),
        revised(fill("milk")),
        settled(reported1),
        taken(snapshot3),
        finish,
        gateOff,
        taken(snapshot4),
      ],
      todo: [
        [...wrapUp, reply("applied")],
        [readAfter(snapshot4)],
        [
          keep(snapshot4),
          fromReport(fill("milk"), snapshot2, snapshot3),
          stopTrace,
        ],
      ],
      state: { phase: "saving" },
    },
    {
      name: "typing revised after its 'after' was taken waits for the page again, and ends at the newer snapshot",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        revised(fill("milk")),
        settled(reported1),
        taken(snapshot4),
        finish,
        gateOff,
        taken(snapshot5),
      ],
      todo: [
        [waitForSettled(reported1)],
        [readAfter(snapshot4)],
        [keep(snapshot4)],
        [...wrapUp, reply("applied")],
        [readAfter(snapshot5)],
        [
          keep(snapshot5),
          fromReport(fill("milk"), snapshot2, snapshot4),
          stopTrace,
        ],
      ],
      state: { phase: "saving" },
    },
    {
      name: "a reported select with no snapshot of its page yet gets one to start from",
      happened: [opened, ...started, reportedAs(choose), taken(snapshot1)],
      todo: [
        [readAfter(snapshot1)],
        [keep(snapshot1), waitForSettled(reported1), letThrough(null)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a click held while typing waits for its Settled Page closes the typing: one snapshot is the typing's 'after' and the click's 'before'",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(fill("m")),
        clickHeld(input2),
        taken(snapshot3),
      ],
      todo: [
        [waitForSettled(reported1)],
        [takeSnapshot(snapshot3)],
        [
          keep(snapshot3),
          passOn(input2),
          fromReport(fill("m"), snapshot2, snapshot3),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "typing reported after a key press was held behind it ends where the press starts, and is written before it",
      happened: [
        opened,
        ...started,
        held(input1, { kind: "typing" }),
        held(input2, { kind: "press" }),
        taken(snapshot1),
        passedOn(input1),
        reportedAs(fill("m")),
        taken(snapshot2),
        passedOn(input2, 22),
        settled(input2),
        taken(snapshot3),
        reportedAs(enter),
      ],
      todo: [
        [takeSnapshot(snapshot1)],
        [],
        [keep(snapshot1), passOn(input1)],
        [takeSnapshot(snapshot2)],
        [],
        [
          keep(snapshot2),
          passOn(input2),
          fromReport(fill("m"), snapshot1, snapshot2),
        ],
        [waitForSettled(input2)],
        [readAfter(snapshot3)],
        [keep(snapshot3), letThrough(input2)],
        [written(enter, snapshot2, snapshot3, 22)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a choice reported while the key press that made it waits for its Settled Page starts from the press's 'after'",
      happened: [
        opened,
        ...started,
        held(input1, { kind: "press" }),
        taken(snapshot1),
        passedOn(input1),
        reportedAs(choose),
        settled(input1),
        taken(snapshot2),
        settled(reported1),
        taken(snapshot3),
        finish,
        gateOff,
        taken(snapshot4),
      ],
      todo: [
        [],
        [readAfter(snapshot2)],
        [keep(snapshot2), waitForSettled(reported1), letThrough(input1)],
        [readAfter(snapshot3)],
        [keep(snapshot3)],
        [...wrapUp, reply("applied")],
        [readAfter(snapshot4)],
        [keep(snapshot4), fromReport(choose, snapshot2, snapshot3), stopTrace],
      ],
      state: { phase: "saving" },
    },
    {
      name: "a key pressed with nothing focused is written with no target, whatever element Playwright names",
      happened: [
        opened,
        ...started,
        held(input1, { kind: "press", nothingFocused: true }),
        taken(snapshot1),
        passedOn(input1),
        settled(input1),
        taken(snapshot2),
        reportedAs({
          ...enter,
          target: { ref: pictureRef("e1"), tree: "- generic [ref=e1]" },
        }),
      ],
      todo: [[written({ ...enter, target: null }, snapshot1, snapshot2)]],
      state: { phase: "recording" },
    },
  ])("$name", ({ happened, todo, state }) => {
    const result = run(happened);
    expect(writes(result).slice(-todo.length)).toEqual(todo);
    // A row names the state it is about; what a wrap-up leads to has rows
    // of its own (ticket #1276).
    expect(result.state).toMatchObject(state);
  });
});

// Ticket #1279: discard and restore. They are commands like the others: the
// lifecycle says whether one applies, and what it asks of the timeline. It
// knows no entry, so it cannot tell a missing one: the timeline leaves what
// it does not have alone.
describe("the lifecycle, for discard and restore", () => {
  const discard = (entry: EntryId): Happening => ({
    kind: "command",
    command: { type: "discard", entry },
  });
  const restore = (entry: EntryId): Happening => ({
    kind: "command",
    command: { type: "restore", entry },
  });
  const timelineDiscards = (entry: EntryId): ToDo => ({
    kind: "timeline",
    add: { kind: "discard", entry },
  });
  const timelineRestores = (entry: EntryId): ToDo => ({
    kind: "timeline",
    add: { kind: "restore", entry },
  });

  it.each<{
    name: string;
    happened: Happening[];
    todo: ToDo[];
    state: Partial<RecorderPhase>;
  }>([
    {
      name: "Discard while paused is applied, and the timeline is asked to discard the entry (rule 6)",
      happened: [...stopped, discard(interaction1)],
      todo: [timelineDiscards(interaction1), reply("applied")],
      state: { phase: "paused" },
    },
    {
      name: "Restore while paused is applied, and the timeline is asked to restore the entry (rule 6)",
      happened: [...stopped, restore(change1)],
      todo: [timelineRestores(change1), reply("applied")],
      state: { phase: "paused" },
    },
    {
      name: "Discard with nothing recorded is ignored: there is no recording",
      happened: [opened, discard(interaction1)],
      todo: [reply("ignored")],
      state: { phase: "notRecording" },
    },
    {
      name: "Discard while recording is applied, with no Stop (rule 6)",
      happened: [opened, ...started, discard(interaction1)],
      todo: [timelineDiscards(interaction1), reply("applied")],
      state: { phase: "recording" },
    },
    {
      name: "Restore while recording is applied (rule 6)",
      happened: [opened, ...started, restore(interaction1)],
      todo: [timelineRestores(interaction1), reply("applied")],
      state: { phase: "recording" },
    },
    {
      name: "Discard while the recorder wraps up for a pause is applied: the buttons do not leave between Stop and Paused (rule 6)",
      happened: [opened, ...started, stop, discard(interaction1)],
      todo: [timelineDiscards(interaction1), reply("applied")],
      state: { phase: "wrappingUp" },
    },
    {
      name: "Discard while Continue waits for the pages is applied: it still shows paused (rule 6)",
      happened: [...stopped, resume, discard(interaction1)],
      todo: [timelineDiscards(interaction1), reply("applied")],
      state: { phase: "paused" },
    },
    {
      name: "Discard after Finish, while the recorder wraps up for the save, is ignored: the decisions stand as they stood at Finish (rule 6)",
      happened: [opened, ...started, finish, discard(interaction1)],
      todo: [reply("ignored")],
      state: { phase: "wrappingUp" },
    },
    {
      name: "Discard after Clear, while the recorder wraps up, is ignored (rule 6)",
      happened: [opened, ...started, clear, discard(interaction1)],
      todo: [reply("ignored")],
      state: { phase: "wrappingUp" },
    },
    {
      name: "Discard after an end from outside turned a pause's wrap-up into a save is ignored (rule 6)",
      happened: [opened, ...started, stop, outsideEnd, discard(interaction1)],
      todo: [reply("ignored")],
      state: { phase: "wrappingUp" },
    },
    {
      name: "Discard while the package is written is ignored: review ended with Finish",
      happened: [...stopped, finish, discard(interaction1)],
      todo: [reply("ignored")],
      state: { phase: "saving" },
    },
    {
      name: "Restore after the end is ignored",
      happened: [
        ...stopped,
        finish,
        traceStopped,
        saved,
        restore(entryId("a")),
      ],
      todo: [reply("ignored")],
      state: { phase: "ended" },
    },
    {
      name: "Continue after a discard goes on as it does without one: the decision is the timeline's, and nothing is thrown away",
      happened: [...stopped, discard(interaction1), resume],
      todo: [again(reportInteractions), { kind: "deferReply" }],
      state: { phase: "paused" },
    },
    {
      name: "Finish after a discard saves as it does without one: the timeline writes the decisions",
      happened: [...stopped, discard(interaction1), finish],
      todo: [reply("applied"), stopTrace],
      state: { phase: "saving" },
    },
    {
      name: "Clear after a discard throws the timeline away, decisions with it (rule 5)",
      happened: [...stopped, discard(interaction1), clear, traceDiscarded],
      todo: [{ kind: "clear" }],
      state: { phase: "notRecording" },
    },
  ])("$name", ({ happened, todo, state }) => {
    const result = run(happened);
    expect(writes(result).at(-1)).toEqual(todo);
    expect(result.state).toMatchObject(state);
  });

  it("offers Discard and Restore from Record until Finish or Clear", () => {
    const after = (happened: readonly Happening[]) => {
      let state = initialState;
      for (const happening of happened) state = step(state, happening).state;
      return offered(state);
    };
    expect(after(stopped)).toEqual([
      "finish",
      "continue",
      "clear",
      "discard",
      "restore",
      "highlight",
      "clearHighlight",
    ]);
    expect(after([opened, ...started])).toContain("discard");
    expect(after([opened, ...started, stop])).toContain("restore");
    expect(after([opened])).not.toContain("discard");
    expect(after([...stopped, finish])).toEqual([]);
  });
});

describe("the lifecycle, for a page that is blank at Record", () => {
  const blank: Happening = {
    kind: "pageOpened",
    page: page1,
    url: "about:blank",
  };

  it("starts no Visit for it, and starts its Visit, as the first, at its first real address", () => {
    const { todo, state } = run([
      blank,
      record,
      { kind: "pageNavigated", page: page1, url },
    ]);

    expect(todo.at(-2)).toEqual([startTrace, { kind: "deferReply" }]);
    expect(todo.at(-1)).toEqual([startVisit]);
    expect(state).toEqual({ phase: "notRecording" });
  });

  // As `ayme capture <url> --start-recording` opens it: blank at Record, and at
  // its address only once Record holds inputs back.
  const readBlank = (id: SnapshotId): Happening => ({
    kind: "snapshotTaken",
    snapshot: { ...snapshot(id), url: "about:blank", tree: "" },
    endedAt: 10,
  });
  const loaded: Happening = { kind: "pageNavigated", page: page1, url };
  const keyHeld = (input: InputId): Happening => ({
    kind: "inputHeld",
    input,
    page: page1,
    held: { kind: "typing" },
  });
  const fill: InteractionReport = {
    type: "fill",
    selector: "internal:role=textbox",
    target: { ref: pictureRef("e2"), tree: `- textbox "Name" [ref=e2]` },
    values: { text: "a" },
  };
  /** The "before" each fill is told to the timeline with. */
  const fillStarts = (todo: readonly (readonly ToDo[])[]) =>
    todo
      .flat()
      .flatMap((item) =>
        item.kind === "timeline" &&
        item.add.kind === "interaction" &&
        item.add.interaction.report.type === "fill"
          ? [item.add.interaction.before]
          : []
      );
  /** Once the page is loaded: a key, the read it waits for, and the fill
   * Playwright reports for it. */
  const typedOnceLoaded = (input: InputId, read: SnapshotId): Happening[] => [
    loaded,
    keyHeld(input),
    taken(read),
    passedOn(input, 30),
    { kind: "interactionReported", page: page1, report: fill },
  ];

  it("reads the loaded page for the first key typed once it is at its address, when it was read for a click while it was blank", () => {
    const { todo } = run([
      blank,
      ...started,
      clickHeld(input1),
      readBlank(snapshot1),
      passedOn(input1),
      settled(input1),
      readBlank(snapshot2),
      ...typedOnceLoaded(input2, snapshot3),
    ]);

    // The key waits for the read of the loaded page.
    expect(todo.at(-4)).toEqual([takeSnapshot(snapshot3)]);
    expect(fillStarts(todo)).toEqual([snapshot3]);
  });

  it("reads the loaded page for the first key typed once it is at its address, when Stop and Continue read it while it was blank", () => {
    const { todo } = run([
      blank,
      ...started,
      stop,
      gateOff,
      readBlank(snapshot1),
      reportingOff,
      resume,
      reporting,
      holding,
      readBlank(snapshot2),
      ...typedOnceLoaded(input1, snapshot3),
    ]);

    expect(todo.at(-4)).toEqual([takeSnapshot(snapshot3)]);
    expect(fillStarts(todo)).toEqual([snapshot3]);
  });

  it("tells the timeline nothing when it goes to its address while paused: it had no Visit to leave", () => {
    const { todo } = run([
      blank,
      ...started,
      stop,
      gateOff,
      readBlank(snapshot1),
      reportingOff,
      loaded,
    ]);

    expect(todo.at(-1)).toEqual([]);
  });

  /** Another page, at its address all along, and a read of it. */
  const other: Happening = {
    kind: "pageOpened",
    page: page2,
    url: "http://shop.test/help",
  };
  const readOther = (id: SnapshotId): Happening => ({
    kind: "snapshotTaken",
    snapshot: { ...snapshot(id), page: page2, url: "http://shop.test/help" },
    endedAt: 10,
  });
  const onOther = (
    input: InputId,
    held?: Extract<Happening, { kind: "inputHeld" }>["held"]
  ): Happening => ({
    kind: "inputHeld" as const,
    input,
    page: page2,
    ...(held && { held }),
  });

  it("keeps the read of another page when one goes from blank to its address: a key typed on that other page starts from it", () => {
    const { todo } = run([
      blank,
      other,
      ...started,
      onOther(input1),
      readOther(snapshot1),
      passedOn(input1),
      settledOn(page2, input1),
      readOther(snapshot2),
      loaded,
      onOther(input2, { kind: "typing" }),
    ]);

    // No read is asked for the key: the other page's latest is its start.
    expect(todo.at(-1)).not.toContainEqual(
      expect.objectContaining({
        ask: expect.objectContaining({ kind: "takeSnapshot" }),
      })
    );
  });

  it("takes no read of the blank page that comes after the page went to its address as the page's read, while another page is open too", () => {
    const { todo } = run([
      blank,
      other,
      ...started,
      stop,
      gateOff,
      readBlank(snapshot1),
      readOther(snapshot2),
      reportingOff,
      resume,
      reporting,
      holding,
      loaded,
      readBlank(snapshot3),
      keyHeld(input1),
    ]);

    expect(todo.at(-1)).toContainEqual(
      expect.objectContaining({
        ask: expect.objectContaining({ kind: "takeSnapshot", page: page1 }),
      })
    );
  });

  it("takes a read of a page that is still blank as its read, while another page is at its address", () => {
    const { todo } = run([
      blank,
      other,
      ...started,
      clickHeld(input1),
      readBlank(snapshot1),
      passedOn(input1),
      settled(input1),
      readBlank(snapshot2),
      keyHeld(input2),
    ]);

    // The key starts from the blank page's latest read: none is asked.
    expect(todo.at(-1)).not.toContainEqual(
      expect.objectContaining({
        ask: expect.objectContaining({ kind: "takeSnapshot" }),
      })
    );
  });

  it("takes no read of the blank page that comes after the page went to its address as the page's read", () => {
    const { todo } = run([
      blank,
      ...started,
      stop,
      gateOff,
      readBlank(snapshot1),
      reportingOff,
      resume,
      reporting,
      holding,
      // The read asked at Continue comes once the page is at its address.
      loaded,
      readBlank(snapshot2),
      keyHeld(input1),
    ]);

    expect(todo.at(-1)).toEqual([takeSnapshot(snapshot3)]);
  });
});

// A page can go to another document with no input the gate held: the
// browser's Back button, a redirect. A key typed there starts from a read of
// the document it is typed in.
describe("the lifecycle, for a page that goes elsewhere with no held input", () => {
  const keyHeld = (input: InputId): Happening => ({
    kind: "inputHeld",
    input,
    page: page1,
    held: { kind: "typing" },
  });
  const fill: InteractionReport = {
    type: "fill",
    selector: "internal:role=textbox",
    target: { ref: pictureRef("e2"), tree: `- textbox "Name" [ref=e2]` },
    values: { text: "a" },
  };
  /** A click recorded on the first page: its "after" is the page's latest
   * read. */
  const clickedFirst = [
    opened,
    ...started,
    clickHeld(input1),
    taken(snapshot1),
    passedOn(input1),
    settled(input1),
    taken(snapshot2),
    reported,
  ];
  /** A key typed at `address`, and the read it waits for, of that address. */
  const typedThere = (address: string): Happening[] => [
    keyHeld(input2),
    {
      kind: "snapshotTaken",
      snapshot: { ...snapshot(snapshot3), url: address },
      endedAt: 10,
    },
    passedOn(input2, 30),
    { kind: "interactionReported", page: page1, report: fill },
  ];
  /** The "before" each fill is told to the timeline with. */
  const fillStarts = (todo: readonly (readonly ToDo[])[]) =>
    todo
      .flat()
      .flatMap((item) =>
        item.kind === "timeline" &&
        item.add.kind === "interaction" &&
        item.add.interaction.report.type === "fill"
          ? [item.add.interaction.before]
          : []
      );

  it("reads the new document for the first key typed there: the read before it was of the document the page left", () => {
    const { todo } = run([
      ...clickedFirst,
      navigated("http://shop.test/cart"),
      ...typedThere("http://shop.test/cart"),
    ]);

    // The key waits for a read of the new document, and starts from it.
    expect(todo.at(-4)).toEqual([takeSnapshot(snapshot3)]);
    expect(fillStarts(todo)).toEqual([snapshot3]);
  });

  it("takes no read of the document the page left, coming once it went elsewhere, as its read: a key typed there starts from a read of where it went", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      settled(input1),
      navigated("http://shop.test/cart"),
      // Read before the page went: its address is the one it left.
      taken(snapshot2),
      reported,
      ...typedThere("http://shop.test/cart"),
    ]);

    expect(todo.at(-4)).toEqual([takeSnapshot(snapshot3)]);
    expect(fillStarts(todo)).toEqual([snapshot3]);
  });

  it("takes a read of the document, coming once the page went only to another part of it, as its read", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      settled(input1),
      navigated(`${url}#reviews`),
      taken(snapshot2),
      reported,
      keyHeld(input2),
      passedOn(input2, 30),
      { kind: "interactionReported", page: page1, report: fill },
    ]);

    expect(fillStarts(todo)).toEqual([snapshot2]);
  });

  it("lets the page through after a held click that took it to another document, once that click's read is in", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      navigated("http://shop.test/cart"),
      settled(input1),
      {
        kind: "snapshotTaken",
        snapshot: { ...snapshot(snapshot2), url: "http://shop.test/cart" },
        endedAt: 10,
      },
    ]);

    expect(todo.at(-1)).toContainEqual(through(page1, input1));
  });

  it("starts the first key typed once the page went only to another part of its document from the read before: it is a read of that document", () => {
    const { todo } = run([
      ...clickedFirst,
      navigated(`${url}#reviews`),
      keyHeld(input2),
      passedOn(input2, 30),
      { kind: "interactionReported", page: page1, report: fill },
    ]);

    expect(fillStarts(todo)).toEqual([snapshot2]);
  });
});

describe("the lifecycle, for a click made while the recorder wraps up", () => {
  const clickReport = (count: number): InteractionReport => ({
    ...click,
    values: { button: "left", clickCount: count },
  });
  const reportedClick = (count: number): Happening => ({
    kind: "interactionReported",
    page: page1,
    report: clickReport(count),
  });
  /** Stop, up to Playwright's recorder being switched off. */
  const stopping = [opened, ...started, stop, gateOff, taken(snapshot1)];

  it("records a click the pages no longer held from Playwright's report alone, before the recorder is paused", () => {
    const ran = run([
      ...stopping,
      reportedClick(1),
      settled(reported1),
      taken(snapshot2),
      reportingOff,
    ]);
    const { state } = ran;

    expect(writes(ran).slice(-4)).toEqual([
      [waitForSettled(reported1)],
      [readAfter(snapshot2)],
      [keep(snapshot2)],
      // Written once Playwright's recorder is off: until then Playwright
      // may still revise what it reported.
      [
        {
          kind: "timeline",
          add: {
            kind: "interaction",
            interaction: {
              page: page1,
              report: clickReport(1),
              before: snapshot1,
              after: snapshot2,
              at: 10,
              beforeFromReport: true,
            },
          },
        },
      ],
    ]);
    expect(state).toEqual({ phase: "paused" });
  });

  it("waits for such a click when Playwright's recorder is switched off before it has its 'after'", () => {
    const { todo, state } = run([
      ...stopping,
      reportedClick(1),
      reportingOff,
      settled(reported1),
      taken(snapshot2),
      reportingOff,
    ]);

    expect(todo.at(-2)).toContainEqual(stopReporting);
    expect(state).toEqual({ phase: "paused" });
  });

  it("ignores a click of count zero, which a key or a label caused", () => {
    const { todo } = run([...stopping, reportedClick(0)]);

    expect(todo.at(-1)).toEqual([]);
  });
});

describe("the lifecycle, for a problem with no known place", () => {
  const detail = "Cannot read properties of null (reading 'name')";
  const opened2: Happening = {
    kind: "pageOpened",
    page: page2,
    url: "http://shop.test/help",
  };
  const noticed = (
    page: PageId | null,
    more: { missed?: { type: string; targetSelector?: string } } = {}
  ): ToDo => ({
    kind: "timeline",
    add: { kind: "gapNoticed", page, detail, ...more },
  });

  it.each<{ name: string; problem: Happening; todo: ToDo }>([
    {
      name: "a report of Playwright's the browser could not read",
      problem: { kind: "reportLost", detail },
      todo: noticed(page2),
    },
    {
      name: "a part of the worker's own work that broke",
      problem: { kind: "workBroke", detail },
      todo: noticed(page2),
    },
    {
      name: "an Interaction the timeline could not take, with what was missed",
      problem: {
        kind: "workBroke",
        detail,
        missed: { type: "click", targetSelector: "internal:role=button" },
      },
      todo: noticed(page2, {
        missed: { type: "click", targetSelector: "internal:role=button" },
      }),
    },
  ])(
    "has $name be a Recording Gap in the Visit of the page that is open, the one that opened last",
    ({ problem, todo }) => {
      expect(run([opened, opened2, ...started, problem]).todo.at(-1)).toEqual([
        todo,
      ]);
    }
  );

  it("has a report the browser could not read be a Recording Gap in its own page's Visit, when it knows the page and that page is open", () => {
    expect(
      run([
        opened,
        opened2,
        ...started,
        { kind: "reportLost", detail, page: page1 },
      ]).todo.at(-1)
    ).toEqual([noticed(page1)]);
  });

  it("has it be in no page's Visit when no page is open", () => {
    expect(
      run([
        opened,
        ...started,
        { kind: "pageClosed", page: page1, pagesLeft: 0 },
        { kind: "workBroke", detail },
      ]).todo.at(-1)
    ).toEqual([noticed(null)]);
  });

  it("keeps it while paused, when the recording is still to be saved", () => {
    const { todo, state } = run([
      opened,
      ...started,
      stop,
      gateOff,
      taken(snapshot1),
      reportingOff,
      { kind: "workBroke", detail },
    ]);

    expect(state).toEqual({ phase: "paused" });
    expect(todo.at(-1)).toEqual([noticed(page1)]);
  });

  it("keeps it while saving, as long as the trace is stopping and the package is not written yet", () => {
    const finished = [
      opened,
      ...started,
      finish,
      gateOff,
      taken(snapshot1),
      reportingOff,
    ];
    const { todo, state } = run([...finished, { kind: "workBroke", detail }]);

    expect(state).toEqual({ phase: "saving" });
    expect(todo.at(-1)).toEqual([noticed(page1)]);
    // Once the trace is stopped the package is written in that step: a
    // problem noticed after it has no package to go in.
    expect(
      run([...finished, traceStopped, { kind: "workBroke", detail }]).todo.at(
        -1
      )
    ).toEqual([]);
  });

  it("has nothing say so before Record, or while a cleared recording is thrown away", () => {
    expect(run([opened, { kind: "reportLost", detail }]).todo.at(-1)).toEqual(
      []
    );
    expect(
      run([
        opened,
        ...started,
        { kind: "command", command: { type: "clear" } },
        gateOff,
        taken(snapshot1),
        reportingOff,
        { kind: "workBroke", detail },
      ]).todo.at(-1)
    ).toEqual([]);
  });

  describe("a revision of typing the browser could not read", () => {
    const fill = (text: string): InteractionReport => ({
      type: "fill",
      selector: "internal:role=textbox",
      target: null,
      values: { text },
    });
    const reportedAs = (report: InteractionReport): Happening => ({
      kind: "interactionReported",
      page: page1,
      report,
    });
    const lost: Happening = {
      kind: "revisionLost",
      page: page1,
      type: "fill",
      detail,
    };
    /** What the timeline was last told of the fill. */
    const lastToldOfFill = (todo: readonly (readonly ToDo[])[]) =>
      todo
        .flat()
        .findLast(
          (item) =>
            item.kind === "timeline" &&
            item.add.kind === "interaction" &&
            item.add.interaction.report.type === "fill"
        );
    const typedThenFinished = (...revisions: Happening[]) => [
      opened,
      ...started,
      reportedAs(fill("m")),
      taken(snapshot1),
      ...revisions,
      settled(reported1),
      taken(snapshot2),
      finish,
      gateOff,
      taken(snapshot3),
    ];

    it("marks the typing still open on its page with the Recorder's error, which the timeline writes as its text that may lack its latest keys", () => {
      expect(lastToldOfFill(run(typedThenFinished(lost)).todo)).toMatchObject({
        add: { interaction: { report: fill("m"), textLost: detail } },
      });
    });

    it("clears the mark when a later revision is read, since that holds the whole text", () => {
      const told = lastToldOfFill(
        run(
          typedThenFinished(lost, {
            kind: "interactionRevised",
            page: page1,
            report: fill("mi"),
          })
        ).todo
      );

      expect(told).toMatchObject({
        add: { interaction: { report: fill("mi") } },
      });
      expect(told).not.toMatchObject({
        add: { interaction: { textLost: expect.anything() } },
      });
    });

    it("keeps what the first report could not read of the target in each revision, which keeps that target", () => {
      const inPart: InteractionReport = {
        ...fill("m"),
        incomplete: ["targetRef"],
        detail,
      };
      const told = lastToldOfFill(
        run([
          opened,
          ...started,
          reportedAs(inPart),
          taken(snapshot1),
          { kind: "interactionRevised", page: page1, report: fill("mi") },
          settled(reported1),
          taken(snapshot2),
          finish,
          gateOff,
          taken(snapshot3),
        ]).todo
      );

      expect(told).toMatchObject({
        add: {
          interaction: {
            report: { ...fill("mi"), ...inPart, values: { text: "mi" } },
          },
        },
      });
    });

    it("lists no target as read in part for a revision read in part, as the target is the first report's", () => {
      const told = lastToldOfFill(
        run([
          opened,
          ...started,
          reportedAs(fill("m")),
          taken(snapshot1),
          {
            kind: "interactionRevised",
            page: page1,
            report: { ...fill("mi"), incomplete: ["targetRef"], detail },
          },
          settled(reported1),
          taken(snapshot2),
          finish,
          gateOff,
          taken(snapshot3),
        ]).todo
      );

      expect(told).toMatchObject({
        add: { interaction: { report: fill("mi") } },
      });
      expect(told).not.toMatchObject({
        add: { interaction: { report: { incomplete: expect.anything() } } },
      });
      expect(told).not.toMatchObject({
        add: { interaction: { report: { detail: expect.anything() } } },
      });
    });

    it("keeps what a revision could not read besides the target, with its error", () => {
      const told = lastToldOfFill(
        run(
          typedThenFinished({
            kind: "interactionRevised",
            page: page1,
            report: { ...fill("mi"), incomplete: ["files"], detail },
          })
        ).todo
      );

      expect(told).toMatchObject({
        add: {
          interaction: {
            report: { ...fill("mi"), incomplete: ["files"], detail },
          },
        },
      });
    });

    it("marks the typing still open on its page whatever its kind when the revision's kind is not known", () => {
      const { type, ...unknownKind } = lost as Extract<
        Happening,
        { kind: "revisionLost" }
      >;
      void type;
      expect(
        lastToldOfFill(run(typedThenFinished(unknownKind)).todo)
      ).toMatchObject({
        add: { interaction: { report: fill("m"), textLost: detail } },
      });
    });

    it("is a Recording Gap when the typing still open on its page is of another kind, which it is not tied to", () => {
      const { todo } = run([
        opened,
        ...started,
        reportedAs(fill("m")),
        { ...lost, type: "select" },
      ]);

      expect(todo.at(-1)).toEqual([noticed(page1)]);
    });

    it("is a Recording Gap when the typing still open is on another page, which it is not tied to", () => {
      const { todo } = run([
        opened,
        opened2,
        ...started,
        reportedAs(fill("m")),
        { ...lost, page: page2 },
      ]);

      expect(todo.at(-1)).toEqual([noticed(page2)]);
    });

    it("is a Recording Gap in the Visit of the page that is open when its own page is not", () => {
      expect(
        run([opened, ...started, { ...lost, page: page9 }]).todo.at(-1)
      ).toEqual([noticed(page1)]);
    });

    it("marks the page's last fill when it is written already", () => {
      const { todo } = run([
        ...typedThenFinished().slice(0, -3),
        // The next input on the fill's page makes the fill final.
        clickHeld(input2),
        lost,
      ]);

      expect(todo.at(-1)).toEqual([
        {
          kind: "timeline",
          add: { kind: "textLost", key: expect.any(String), detail },
        },
      ]);
    });

    it("is a Recording Gap when no typing of its kind is there to tie it to", () => {
      expect(run([opened, ...started, lost]).todo.at(-1)).toEqual([
        noticed(page1),
      ]);
    });

    it("is a Recording Gap in its own page's Visit while that page is open, not in the page that opened last", () => {
      expect(run([opened, opened2, ...started, lost]).todo.at(-1)).toEqual([
        noticed(page1),
      ]);
    });

    it("is a Recording Gap in its own page's Visit once the wrap-up after Finish gave up, while the trace is stopping", () => {
      // The wrap-up that gives up leaves Playwright's recorder on: its
      // revisions can still come.
      const gaveUp = [
        opened,
        opened2,
        ...started,
        finish,
        { kind: "timeLimitPassed" } as const,
      ];
      const { todo, state } = run([...gaveUp, lost]);

      expect(state).toEqual({ phase: "saving" });
      expect(todo.at(-1)).toEqual([noticed(page1)]);
      expect(run([...gaveUp, traceStopped, lost]).todo.at(-1)).toEqual([]);
    });

    it("is a Recording Gap while paused, when the recording is still to be saved", () => {
      const { todo, state } = run([
        opened,
        ...started,
        stop,
        gateOff,
        taken(snapshot1),
        reportingOff,
        lost,
      ]);

      expect(state).toEqual({ phase: "paused" });
      expect(todo.at(-1)).toEqual([noticed(page1)]);
    });

    it("is nothing before Record, or while a cleared recording is thrown away", () => {
      expect(run([opened, lost]).todo.at(-1)).toEqual([]);
      expect(
        run([
          opened,
          ...started,
          { kind: "command", command: { type: "clear" } },
          gateOff,
          taken(snapshot1),
          reportingOff,
          lost,
        ]).todo.at(-1)
      ).toEqual([]);
    });
  });
});

describe("the lifecycle, for a page that breaks Playwright's reports", () => {
  const broke: Happening = { kind: "inputsNotRecorded", page: page1 };

  it("has the page's Visit say so while recording", () => {
    expect(run([opened, ...started, broke]).todo.at(-1)).toEqual([
      { kind: "timeline", add: { kind: "inputsNotRecorded", page: page1 } },
    ]);
  });

  it("has nothing say so before Record, when there is no recording to say it in", () => {
    expect(run([opened, broke]).todo.at(-1)).toEqual([]);
  });
});

// Ticket #1278: Assert visibility. Playwright's own picking mode picks the
// element and reports the assertion; the lifecycle decides when picking
// starts and what ends it.
describe("the lifecycle, for Assert visibility", () => {
  const assertVisibility: Happening = {
    kind: "command",
    command: { type: "assertVisibility" },
  };
  const leaveAssertVisibility: Happening = {
    kind: "command",
    command: { type: "leaveAssertVisibility" },
  };
  const picking = (on: boolean): Happening => ({ kind: "picking", on });
  const pick = (on: boolean): ToDo => ({
    kind: "browser",
    ask: { kind: "pick", on },
  });
  const asserted: InteractionReport = {
    type: "assertVisible",
    selector: 'internal:role=button[name="Add"i]',
    target: null,
    values: {},
  };
  const assertionReported: Happening = {
    kind: "interactionReported",
    page: page1,
    report: asserted,
  };
  const assertion = (snapshot: SnapshotId): ToDo => ({
    kind: "timeline",
    add: {
      kind: "interaction",
      interaction: {
        page: page1,
        report: asserted,
        before: snapshot,
        after: snapshot,
        at: 10,
      },
    },
  });
  const recording = [opened, ...started];
  const pickingOn = [...recording, assertVisibility, picking(true)];

  it.each<{
    name: string;
    happened: Happening[];
    todo: ToDo[];
    state: RecorderPhase;
  }>([
    {
      name: "Assert visibility while recording asks Playwright to pick, and shows picking only once Playwright is in its picking mode",
      happened: [...recording, assertVisibility],
      todo: [pick(true), reply("applied")],
      state: { phase: "recording" },
    },
    {
      name: "Playwright's mode change to picking shows picking, whoever switched it",
      happened: pickingOn,
      todo: [],
      state: { phase: "recording", picking: true },
    },
    {
      name: "Playwright leaving its picking mode by itself, after the pick or on Escape, ends picking, and the pages are told",
      happened: [...pickingOn, picking(false)],
      todo: [pick(false)],
      state: { phase: "recording" },
    },
    {
      name: "Leave Assert visibility while picking asks Playwright to stop picking",
      happened: [...pickingOn, leaveAssertVisibility],
      todo: [pick(false), reply("applied")],
      state: { phase: "recording" },
    },
    {
      name: "Assert visibility while picking is ignored: it is no toggle",
      happened: [...pickingOn, assertVisibility],
      todo: [reply("ignored")],
      state: { phase: "recording", picking: true },
    },
    {
      name: "Leave Assert visibility while not picking is ignored: it is no toggle",
      happened: [...recording, leaveAssertVisibility],
      todo: [reply("ignored")],
      state: { phase: "recording" },
    },
    {
      name: "Assert visibility while not recording is ignored",
      happened: [opened, assertVisibility],
      todo: [reply("ignored")],
      state: { phase: "notRecording" },
    },
    {
      name: "Assert visibility while Record waits for the pages is ignored",
      happened: [opened, record, assertVisibility],
      todo: [reply("ignored")],
      state: { phase: "notRecording" },
    },
    {
      name: "Assert visibility while paused is ignored",
      happened: [...stopped, assertVisibility],
      todo: [reply("ignored")],
      state: { phase: "paused" },
    },
    {
      name: "Assert visibility while a click is held waits: picking would swallow the click when it is passed on (rule 1)",
      happened: [...recording, clickHeld(input1), assertVisibility],
      todo: [reply("applied")],
      state: { phase: "recording" },
    },
    {
      name: "Assert visibility that waited takes effect once no input is held",
      happened: [
        ...recording,
        clickHeld(input1),
        assertVisibility,
        taken(snapshot1),
        passedOn(input1),
      ],
      todo: [waitForSettled(input1), pick(true)],
      state: { phase: "recording" },
    },
    {
      name: "Leave Assert visibility while it waits for a held input cancels it, with nothing to ask of the browser",
      happened: [
        ...recording,
        clickHeld(input1),
        assertVisibility,
        leaveAssertVisibility,
      ],
      todo: [reply("applied")],
      state: { phase: "recording" },
    },
    {
      name: "Stop while picking leaves picking as part of its wrap-up: Assert visibility is never left on (rule 3)",
      happened: [...pickingOn, stop],
      todo: [pick(false), ...wrapUp, reply("applied")],
      state: { phase: "wrappingUp", then: "pause" },
    },
    {
      name: "Finish while picking leaves picking as part of its wrap-up",
      happened: [...pickingOn, finish],
      todo: [pick(false), ...wrapUp, reply("applied")],
      state: { phase: "wrappingUp", then: "save" },
    },
    {
      name: "Clear while picking leaves picking as part of its wrap-up",
      happened: [...pickingOn, clear],
      todo: [pick(false), ...wrapUp, reply("applied")],
      state: { phase: "wrappingUp", then: "clear" },
    },
    {
      name: "an outside end while picking leaves picking as part of its wrap-up",
      happened: [...pickingOn, outsideEnd],
      todo: [pick(false), ...wrapUp],
      state: { phase: "wrappingUp", then: "save" },
    },
    {
      name: "Stop while Playwright is only asked to pick leaves picking too",
      happened: [...recording, assertVisibility, stop],
      todo: [pick(false), ...wrapUp, reply("applied")],
      state: { phase: "wrappingUp", then: "pause" },
    },
    {
      name: "Playwright entering its picking mode while the recorder wraps up is ignored: picking is being left",
      happened: [...recording, assertVisibility, stop, picking(true)],
      todo: [],
      state: { phase: "wrappingUp", then: "pause" },
    },
    {
      name: "an assertion takes one snapshot of the page as it stands",
      happened: [...pickingOn, assertionReported],
      todo: [readAfter(snapshot1)],
      state: { phase: "recording", picking: true },
    },
    {
      name: "an assertion's snapshot is both its 'before' and its 'after': it never carries changes (rule 7)",
      happened: [...pickingOn, assertionReported, taken(snapshot1)],
      todo: [keep(snapshot1), assertion(snapshot1), letThrough(null)],
      state: { phase: "recording", picking: true },
    },
    {
      name: "an assertion whose read comes once the page went to another document is written at that read, which the timeline is told (rule 13a; config Input-ReadAcrossNavigation)",
      happened: [
        ...pickingOn,
        assertionReported,
        navigated("http://shop.test/cart"),
        // Read before the page went: its address is the one it left.
        taken(snapshot1),
      ],
      // The new document is not let through on a read of the one it left:
      // what is done there waits for a read of it.
      todo: [keep(snapshot1), assertion(snapshot1)],
      state: { phase: "recording", picking: true },
    },
  ])("$name", ({ happened, todo, state }) => {
    const result = run(happened);
    expect(writes(result).at(-1)).toEqual(todo);
    expect(result.state).toEqual(state);
  });

  it("closes an Interaction that is still settling with the assertion's snapshot: what changed after it is not the Interaction's (rule 7)", () => {
    const { todo } = run([
      ...recording,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      reported,
      assertVisibility,
      picking(true),
      assertionReported,
      taken(snapshot2),
    ]);

    expect(todo.at(-2)).toEqual([readAfter(snapshot2)]);
    expect(todo.at(-1)).toEqual([
      keep(snapshot2),
      interaction(snapshot1, snapshot2),
      assertion(snapshot2),
      letThrough(input1),
    ]);
  });

  // Rule 7: a fill is measured from the page before its first key. Once a
  // page lets inputs through, a key is not held: typing straight after a
  // pick can be reported before the assertion's own read is taken.
  const filled: Happening = {
    kind: "interactionReported",
    page: page1,
    report: {
      type: "fill",
      selector: "internal:role=textbox",
      target: { ref: pictureRef("e2"), tree: `- textbox "Name" [ref=e2]` },
      values: { text: "a" },
    },
  };
  /** Each Interaction told to the timeline: its type, "before" and "after". */
  const told = (todo: readonly (readonly ToDo[])[]) =>
    todo.flat().flatMap((item) =>
      item.kind === "timeline" && item.add.kind === "interaction"
        ? [
            {
              type: item.add.interaction.report.type,
              before: item.add.interaction.before,
              after: item.add.interaction.after,
              ...(item.add.interaction.targetRead
                ? { targetRead: item.add.interaction.targetRead }
                : {}),
            },
          ]
        : []
    );
  const pickedThenTyped = [
    assertVisibility,
    picking(true),
    picking(false),
    assertionReported,
    filled,
  ];

  it("starts typing reported before an assertion's read is taken from the page's read before it, after Stop and Continue; the assertion is placed there and finds its element in its own read (rule 7)", () => {
    const { todo } = run([
      ...stopped,
      resume,
      reporting,
      holding,
      taken(snapshot2),
      ...pickedThenTyped,
      taken(snapshot3),
    ]);

    expect(told(todo)).toEqual([
      {
        type: "assertVisible",
        before: snapshot2,
        after: snapshot2,
        targetRead: snapshot3,
      },
      { type: "fill", before: snapshot2, after: null },
    ]);
  });

  it("starts typing reported before an assertion's read is taken from the page's read before it, after a click let the page through; the assertion finds its element in its own read (rule 7)", () => {
    const { todo } = run([
      ...recording,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      settled(input1),
      taken(snapshot2),
      reported,
      ...pickedThenTyped,
      taken(snapshot3),
    ]);

    expect(told(todo)).toEqual([
      { type: "click", before: snapshot1, after: snapshot2 },
      {
        type: "assertVisible",
        before: snapshot2,
        after: snapshot2,
        targetRead: snapshot3,
      },
      { type: "fill", before: snapshot2, after: null },
    ]);
  });

  it("keeps an assertion placed at the page's latest read there when the wrap-up gives up on its own read: it carries no changes (rule 7)", () => {
    const { todo } = run([
      ...recording,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      settled(input1),
      taken(snapshot2),
      reported,
      ...pickedThenTyped,
      finish,
      { kind: "timeLimitPassed" },
    ]);

    expect(told(todo)).toContainEqual(
      expect.objectContaining({
        type: "assertVisible",
        before: snapshot2,
        after: snapshot2,
      })
    );
  });

  it("places no assertion at the page's earlier read when typing is reported while a click ahead of it still waits for that read: the click ends there, and the assertion and the typing start there", () => {
    const { todo } = run([
      ...recording,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      reported,
      assertVisibility,
      picking(true),
      assertionReported,
      filled,
      taken(snapshot2),
    ]);

    expect(told(todo)).toEqual([
      { type: "click", before: snapshot1, after: snapshot2 },
      { type: "assertVisible", before: snapshot2, after: snapshot2 },
      { type: "fill", before: snapshot2, after: null },
    ]);
  });

  it("places an assertion at the page's latest read when typing is reported while a choice ahead of it is still open, and starts the typing where the choice ends", () => {
    const { todo } = run([
      ...recording,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      settled(input1),
      taken(snapshot2),
      reported,
      {
        kind: "interactionReported",
        page: page1,
        report: {
          type: "select",
          selector: "internal:role=combobox",
          target: null,
          values: { options: ["Large"] },
        },
      },
      assertVisibility,
      picking(true),
      assertionReported,
      filled,
      taken(snapshot3),
    ]);

    expect(told(todo)).toEqual([
      { type: "click", before: snapshot1, after: snapshot2 },
      // Shown once reported, and written with its "after".
      { type: "select", before: snapshot2, after: null },
      { type: "select", before: snapshot2, after: snapshot3 },
      {
        type: "assertVisible",
        before: snapshot2,
        after: snapshot2,
        targetRead: snapshot3,
      },
      { type: "fill", before: snapshot3, after: null },
    ]);
  });

  it("places no assertion on a page with no read yet when typing is reported before its read: both start from that read", () => {
    const { todo } = run([...recording, ...pickedThenTyped, taken(snapshot1)]);

    expect(told(todo)).toEqual([
      { type: "assertVisible", before: snapshot1, after: snapshot1 },
      { type: "fill", before: snapshot1, after: null },
    ]);
  });

  it("places typing reported while a click's read is still being taken ahead of that click: its keys came first, and it ends where the click starts", () => {
    const { todo } = run([
      ...recording,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      settled(input1),
      taken(snapshot2),
      reported,
      clickHeld(input2),
      filled,
      taken(snapshot3),
      passedOn(input2),
      settled(input2),
      taken(snapshot4),
      reported,
    ]);

    expect(told(todo)).toEqual([
      { type: "click", before: snapshot1, after: snapshot2 },
      // Shown at once, then written with its "after".
      { type: "fill", before: snapshot2, after: null },
      { type: "fill", before: snapshot2, after: snapshot3 },
      { type: "click", before: snapshot3, after: snapshot4 },
    ]);
  });

  it("keeps an assertion's own read when it is in before typing is reported, and the typing starts from it", () => {
    const { todo } = run([
      ...recording,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      settled(input1),
      taken(snapshot2),
      reported,
      assertVisibility,
      picking(true),
      picking(false),
      assertionReported,
      taken(snapshot3),
      filled,
    ]);

    expect(told(todo)).toEqual([
      { type: "click", before: snapshot1, after: snapshot2 },
      { type: "assertVisible", before: snapshot3, after: snapshot3 },
      { type: "fill", before: snapshot3, after: null },
    ]);
  });

  it("offers Assert visibility while recording, and Leave Assert visibility while picking or waiting to", () => {
    const after = (happened: readonly Happening[]) => {
      let state = initialState;
      for (const happening of happened) state = step(state, happening).state;
      return offered(state);
    };
    expect(after(recording)).toContain("assertVisibility");
    expect(after(recording)).not.toContain("leaveAssertVisibility");
    expect(after(pickingOn)).toContain("leaveAssertVisibility");
    expect(after(pickingOn)).not.toContain("assertVisibility");
    expect(
      after([...recording, clickHeld(input1), assertVisibility])
    ).toContain("leaveAssertVisibility");
    expect(after(stopped)).not.toContain("assertVisibility");
    expect(after([opened])).not.toContain("assertVisibility");
  });
});

// Ticket #1278: hovering an entry's target in the window highlights its
// element on the page. Highlighting is a command, never an entry.
describe("the lifecycle, for the highlight", () => {
  const highlight = (entry: EntryId): Happening => ({
    kind: "command",
    command: { type: "highlight", entry },
  });
  const clearHighlight: Happening = {
    kind: "command",
    command: { type: "clearHighlight" },
  };
  const target: HighlightTarget = {
    page: page1,
    find: { by: "ref", ref: snapshotRefOf("e2") },
  };
  const located = (n: number, found = true): Happening => ({
    kind: "located",
    highlight: n,
    target: found ? target : null,
  });
  const highlighted = (n: number, found = true): Happening => ({
    kind: "highlighted",
    highlight: n,
    found,
  });
  const locate = (entry: EntryId, n: number): ToDo => ({
    kind: "locate",
    entry,
    highlight: n,
  });
  const keepReply = (n: number): ToDo => ({
    kind: "keepReply",
    key: `highlight_${n}`,
  });
  const replyKept = (
    n: number,
    result: "applied" | "ignored" | "notFound"
  ): ToDo => ({ kind: "replyKept", key: `highlight_${n}`, result });
  const draw = (n: number, drawn: typeof target | null = target): ToDo => ({
    kind: "browser",
    ask: { kind: "highlight", highlight: n, target: drawn },
  });
  const recording = [opened, ...started];

  it.each<{
    name: string;
    happened: Happening[];
    todo: ToDo[];
  }>([
    {
      name: "a highlight while recording keeps its answer and has the timeline find the entry's element",
      happened: [...recording, highlight(interaction1)],
      todo: [keepReply(1), locate(interaction1, 1)],
    },
    {
      name: "a highlight of a row of the entry's changes has the timeline find that row's element",
      happened: [
        ...recording,
        {
          kind: "command",
          command: { type: "highlight", entry: interaction1, row: 2 },
        },
      ],
      todo: [
        keepReply(1),
        { kind: "locate", entry: interaction1, row: 2, highlight: 1 },
      ],
    },
    {
      name: "a highlight while paused does the same: reviewing is when it is used most",
      happened: [...stopped, highlight(interaction1)],
      todo: [keepReply(1), locate(interaction1, 1)],
    },
    {
      name: "an element the timeline finds is drawn by the browser",
      happened: [...recording, highlight(interaction1), located(1)],
      todo: [draw(1)],
    },
    {
      name: "the browser drawing it answers 'applied'",
      happened: [
        ...recording,
        highlight(interaction1),
        located(1),
        highlighted(1),
      ],
      todo: [replyKept(1, "applied")],
    },
    {
      name: "an element the browser cannot find for certain is answered 'notFound'",
      happened: [
        ...recording,
        highlight(interaction1),
        located(1),
        highlighted(1, false),
      ],
      todo: [replyKept(1, "notFound")],
    },
    {
      name: "an element the timeline has no way to look for is answered 'notFound', and what was drawn is cleared",
      happened: [...recording, highlight(interaction1), located(1, false)],
      todo: [replyKept(1, "notFound"), draw(1, null)],
    },
    {
      name: "a highlight that a later one replaced is answered 'ignored'",
      happened: [
        ...recording,
        highlight(interaction1),
        highlight(interaction2),
        located(1),
      ],
      todo: [replyKept(1, "ignored")],
    },
    {
      name: "the browser's answer to a highlight that a later one replaced is 'ignored'",
      happened: [
        ...recording,
        highlight(interaction1),
        located(1),
        highlight(interaction2),
        highlighted(1),
      ],
      todo: [replyKept(1, "ignored")],
    },
    {
      name: "Clear highlight has the browser draw nothing, and replaces a highlight on its way",
      happened: [...recording, highlight(interaction1), clearHighlight],
      todo: [draw(2, null), reply("applied")],
    },
    // Every order of a highlight, Clear highlight, and the element being
    // found: nothing is drawn after Clear highlight, and every highlight is
    // answered.
    {
      name: "Clear highlight before the timeline found the element: the element found then is not drawn, and the highlight is answered 'ignored'",
      happened: [
        ...recording,
        highlight(interaction1),
        clearHighlight,
        located(1),
      ],
      todo: [replyKept(1, "ignored")],
    },
    {
      name: "Clear highlight before the timeline found no element: nothing more is cleared, and the highlight is answered 'ignored'",
      happened: [
        ...recording,
        highlight(interaction1),
        clearHighlight,
        located(1, false),
      ],
      todo: [replyKept(1, "ignored")],
    },
    {
      name: "Clear highlight while the browser still looks the element up: the clear is asked after the drawing, and the browser draws only the latest",
      happened: [
        ...recording,
        highlight(interaction1),
        located(1),
        clearHighlight,
      ],
      todo: [draw(2, null), reply("applied")],
    },
    {
      name: "the browser's answer to a highlight that Clear highlight replaced while it looked the element up is 'ignored'",
      happened: [
        ...recording,
        highlight(interaction1),
        located(1),
        clearHighlight,
        highlighted(1),
      ],
      todo: [replyKept(1, "ignored")],
    },
    {
      name: "Clear highlight after the browser drew it clears it",
      happened: [
        ...recording,
        highlight(interaction1),
        located(1),
        highlighted(1),
        clearHighlight,
      ],
      todo: [draw(2, null), reply("applied")],
    },
    {
      name: "a highlight after Clear highlight is drawn as any other",
      happened: [
        ...recording,
        highlight(interaction1),
        located(1),
        clearHighlight,
        highlight(interaction1),
        located(3),
      ],
      todo: [draw(3)],
    },
    {
      name: "a highlight while not recording is ignored: there is no entry",
      happened: [opened, highlight(interaction1)],
      todo: [reply("ignored")],
    },
    {
      name: "a highlight while the recorder wraps up is ignored",
      happened: [...recording, stop, highlight(interaction1)],
      todo: [reply("ignored")],
    },
    {
      name: "a highlight that is still drawn is cleared when the recording stops",
      happened: [...recording, highlight(interaction1), stop],
      todo: [...wrapUp, reply("applied"), draw(2, null)],
    },
    {
      name: "a highlight is cleared when a paused recording is saved",
      happened: [...stopped, highlight(interaction1), finish],
      todo: [reply("applied"), stopTrace, draw(2, null)],
    },
    {
      name: "the browser's answer is given whatever the recorder does meanwhile",
      happened: [
        ...stopped,
        highlight(interaction1),
        located(1),
        finish,
        highlighted(1),
      ],
      todo: [replyKept(1, "ignored")],
    },
    {
      name: "a highlight the browser could not carry out is answered 'notFound'",
      happened: [
        ...recording,
        highlight(interaction1),
        located(1),
        {
          kind: "requestFailed",
          request: { kind: "highlight", highlight: 1, target },
          reason: "It broke.",
        },
      ],
      todo: [replyKept(1, "notFound")],
    },
  ])("$name", ({ happened, todo }) => {
    expect(writes(run(happened)).at(-1)).toEqual(todo);
  });

  it("goes from Record to the trace started, to Playwright reporting, to the pages holding inputs, to Record answered, and shows recording only then", () => {
    const shownAfter = (happened: readonly Happening[]) => {
      const phases: string[] = [];
      let state = initialState;
      for (const happening of happened) {
        const next = step(state, happening);
        state = next.state;
        phases.push(shown(state).phase);
      }
      return phases;
    };
    const asks = (happening: Happening, after: readonly Happening[]) => {
      let state = initialState;
      for (const earlier of after) state = step(state, earlier).state;
      return step(state, happening).todo;
    };

    expect(
      shownAfter([opened, record, traceStarted, reporting, holding])
    ).toEqual([
      "notRecording",
      "notRecording",
      "notRecording",
      "notRecording",
      "recording",
    ]);
    // Each is asked when the one before it is answered, and no sooner.
    expect(asks(record, [opened])).toEqual([
      startVisit,
      startTrace,
      { kind: "deferReply" },
    ]);
    expect(asks(traceStarted, [opened, record])).toEqual([reportInteractions]);
    expect(asks(reporting, [opened, record, traceStarted])).toEqual([
      holdInputs,
    ]);
    expect(asks(holding, [opened, record, traceStarted, reporting])).toEqual([
      recordApplied,
      arrivalWait(page1, 1),
    ]);
  });

  it("offers the highlight while recording and while paused", () => {
    const after = (happened: readonly Happening[]) => {
      let state = initialState;
      for (const happening of happened) state = step(state, happening).state;
      return offered(state);
    };
    expect(after(recording)).toEqual(
      expect.arrayContaining(["highlight", "clearHighlight"])
    );
    expect(after(stopped)).toEqual(
      expect.arrayContaining(["highlight", "clearHighlight"])
    );
    expect(after([opened])).toEqual(["record"]);
    expect(after([...recording, stop])).toEqual(["discard", "restore"]);
  });
});

// A choice in a dropdown and an upload show as a step as soon as
// Playwright reports them, as typing does; unlike typing, nothing revises
// them: what follows changes their rows, never their value.
describe("the lifecycle, for a choice or an upload", () => {
  const reports: InteractionReport[] = [
    {
      type: "select",
      selector: "internal:role=combobox",
      target: null,
      values: { options: ["eggs"] },
    },
    {
      type: "setInputFiles",
      selector: "internal:role=button",
      target: null,
      values: { files: ["photo.png"] },
    },
  ];

  it.each(reports)(
    "shows a $type at once, and every time it is told again it has the value it showed",
    (report) => {
      const { todo } = run([
        opened,
        ...started,
        ...oneClick,
        reported,
        { kind: "interactionReported", page: page1, report },
        { kind: "pageSettled", page: page1, input: "reported_1" as InputId },
        taken(snapshot3),
        stop,
      ]);
      const told = todo
        .flat()
        .flatMap((item) =>
          item.kind === "timeline" &&
          item.add.kind === "interaction" &&
          item.add.interaction.report.type === report.type
            ? [item.add]
            : []
        );

      // Shown before its "after", then told again with its rows.
      expect(told.map((add) => add.interaction.after)).toEqual([
        null,
        snapshot3,
      ]);
      for (const add of told) expect(add.interaction.report).toEqual(report);
    }
  );
});

// The review of the whole recorder against the spec: one row or test for
// each fault it found in the lifecycle, named by the rule it keeps.
describe("the lifecycle, for what the review against the spec found", () => {
  const reportedAs = (report: InteractionReport): Happening => ({
    kind: "interactionReported",
    page: page1,
    report,
  });
  const choose = (option: string): InteractionReport => ({
    type: "select",
    selector: `internal:role=combobox[name="${option}"]`,
    target: null,
    values: { options: [option] },
  });
  const fromReport = (
    report: InteractionReport,
    before: SnapshotId,
    after: SnapshotId
  ): ToDo => ({
    kind: "timeline",
    add: {
      kind: "interaction",
      interaction: {
        page: page1,
        report,
        before,
        after,
        at: 10,
        beforeFromReport: true,
      },
    },
  });
  const fill = (text: string): InteractionReport => ({
    type: "fill",
    selector: "internal:role=textbox",
    target: null,
    values: { text },
  });
  const revised = (report: InteractionReport): Happening => ({
    kind: "interactionRevised",
    page: page1,
    report,
  });
  /** A page's first snapshot since a pause, kept as such. */
  const resumesAt = (id: SnapshotId): ToDo => ({
    kind: "timeline",
    add: { kind: "snapshot", snapshot: snapshot(id), resumes: true },
  });
  const visible: InteractionReport = {
    type: "assertVisible",
    selector: "internal:role=heading",
    target: null,
    values: {},
  };

  it.each<{
    name: string;
    happened: Happening[];
    todo: ToDo[][];
    state: Partial<RecorderPhase>;
  }>([
    // Each "after" is no later than the next "before" (rule 12).
    {
      name: "a second input that is not held back, reported while the first waits for its Settled Page, closes the first: one snapshot is the first's 'after' and the second's 'before' (rule 12)",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(choose("milk")),
        reportedAs(choose("eggs")),
        taken(snapshot3),
        // The wait that was cut short ends later: nothing more is asked.
        settled(reported1),
        settled(reported2),
        taken(snapshot4),
        finish,
        gateOff,
        taken(snapshot5),
      ],
      todo: [
        [waitForSettled(reported1)],
        [readAfter(snapshot3)],
        [
          keep(snapshot3),
          waitForSettled(reported2),
          fromReport(choose("milk"), snapshot2, snapshot3),
        ],
        [],
        [readAfter(snapshot4)],
        [keep(snapshot4)],
        [...wrapUp, reply("applied")],
        [readAfter(snapshot5)],
        [
          keep(snapshot5),
          fromReport(choose("eggs"), snapshot3, snapshot4),
          stopTrace,
        ],
      ],
      state: { phase: "saving" },
    },
    {
      name: "a second input that is not held back, reported while the first's 'after' is being taken, starts at that snapshot, and what revised the first gets no further wait (rule 12)",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(choose("milk")),
        settled(reported1),
        {
          kind: "interactionRevised",
          page: page1,
          report: choose("bread"),
        },
        reportedAs(choose("eggs")),
        taken(snapshot3),
      ],
      todo: [
        [readAfter(snapshot3)],
        [],
        [],
        [
          keep(snapshot3),
          waitForSettled(reported2),
          fromReport(choose("bread"), snapshot2, snapshot3),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      // The assertion's read is taken after the input: starting there would
      // leave out what the input did itself (rule 7).
      name: "an input that is not held back, reported while an assertion's snapshot is being taken, starts at the page's read before it, where the assertion is written too, in time order (rules 7 and 12)",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(visible),
        reportedAs(choose("eggs")),
        taken(snapshot3),
        settled(reported2),
        taken(snapshot4),
        finish,
        gateOff,
        taken(snapshot5),
      ],
      todo: [
        [readAfter(snapshot3)],
        // The choice starts at the read before it; its wait for a Settled
        // Page comes once nothing ahead of it is under way.
        [],
        // The read taken for the assertion is where it finds its element.
        [
          keep(snapshot3),
          waitForSettled(reported2),
          {
            kind: "timeline",
            add: {
              kind: "interaction",
              interaction: {
                page: page1,
                report: visible,
                before: snapshot2,
                after: snapshot2,
                at: 10,
                targetRead: snapshot3,
              },
            },
          },
        ],
        [readAfter(snapshot4)],
        [keep(snapshot4)],
        [...wrapUp, reply("applied")],
        [readAfter(snapshot5)],
        [
          keep(snapshot5),
          fromReport(choose("eggs"), snapshot2, snapshot4),
          stopTrace,
        ],
      ],
      state: { phase: "saving" },
    },

    // "Paused" on screen is the moment recording ends (rule 13).
    {
      name: "typing that is revised while the recorder wraps up is written as revised: it is written only once Playwright's recorder is off (rule 13)",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        stop,
        revised(fill("milk")),
        gateOff,
        settled(reported1),
        taken(snapshot4),
        taken(snapshot5),
        reportingOff,
      ],
      todo: [
        [...wrapUp, reply("applied")],
        [waitForSettled(reported1)],
        [],
        [readAfter(snapshot4)],
        [keep(snapshot4), readAfter(snapshot5)],
        [keep(snapshot5), stopReporting],
        [fromReport(fill("milk"), snapshot2, snapshot4)],
      ],
      state: { phase: "paused" },
    },
    {
      name: "typing that is revised while Playwright's recorder is being switched off is written as revised (rule 13)",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        stop,
        gateOff,
        taken(snapshot4),
        revised(fill("milk")),
        reportingOff,
        settled(reported1),
        taken(snapshot5),
        reportingOff,
      ],
      todo: [
        [keep(snapshot4), stopReporting],
        [waitForSettled(reported1)],
        [],
        [readAfter(snapshot5)],
        [keep(snapshot5), stopReporting],
        [fromReport(fill("milk"), snapshot2, snapshot5)],
      ],
      state: { phase: "paused" },
    },
    {
      name: "typing that is revised after Finish was pressed is saved as revised (rules 4 and 13)",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        finish,
        revised(fill("milk")),
        gateOff,
        settled(reported1),
        taken(snapshot4),
        taken(snapshot5),
      ],
      todo: [
        [...wrapUp, reply("applied")],
        [waitForSettled(reported1)],
        [],
        [readAfter(snapshot4)],
        [keep(snapshot4), readAfter(snapshot5)],
        [
          keep(snapshot5),
          fromReport(fill("milk"), snapshot2, snapshot4),
          stopTrace,
        ],
      ],
      state: { phase: "saving" },
    },
    {
      name: "when the time limit passes, typing that waited to be revised is written all the same",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        stop,
        { kind: "timeLimitPassed" },
      ],
      todo: [
        [...wrapUp, reply("applied")],
        [fromReport(fill("m"), snapshot2, snapshot3), stopReporting],
      ],
      state: { phase: "paused" },
    },

    // Nothing done while not recording appears (rule 13): what the page
    // changed while paused is left out.
    {
      name: "Continue has each page read once the pages hold inputs back: where recording resumes is the new point to compare from (rule 13)",
      happened: [...stopped, resume, reporting, holding, taken(snapshot2)],
      todo: [
        [again(holdInputs)],
        [recordApplied, readAfter(snapshot2)],
        [resumesAt(snapshot2), letThrough(null)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a read after Continue that is not answered in time is given up: its late answer is kept by nothing, and the page's next read is where recording resumes (rule 13)",
      happened: [
        ...stopped,
        resume,
        reporting,
        holding,
        failed(readAfter(snapshot2)),
        taken(snapshot2),
        clickHeld(input1),
        taken(snapshot3),
      ],
      todo: [
        [],
        [],
        [takeSnapshot(snapshot3)],
        [resumesAt(snapshot3), passOn(input1)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "only a page's first snapshot after Continue is where recording resumes: a click held before it is in gets its own 'before', and whichever comes first is the one (rule 13)",
      happened: [
        ...stopped,
        resume,
        reporting,
        holding,
        clickHeld(input1),
        taken(snapshot3),
        taken(snapshot2),
      ],
      todo: [
        [takeSnapshot(snapshot3)],
        [resumesAt(snapshot3), passOn(input1)],
        [keep(snapshot2)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "Stop pressed before the page is read after Continue: the last snapshot is where recording resumed, and nothing waits for the other (rule 13)",
      happened: [
        ...stopped,
        resume,
        reporting,
        holding,
        stop,
        gateOff,
        taken(snapshot3),
        reportingOff,
        taken(snapshot2),
      ],
      todo: [
        [readAfter(snapshot3)],
        [resumesAt(snapshot3), again(stopReporting)],
        [],
        [],
      ],
      state: { phase: "paused" },
    },

    // Input reaches the page in the order the person gave it (rule 11).
    // The page's part is in the compatibility suite: it goes
    // on holding a click while an input it held still waits. This is the
    // lifecycle's part.
    {
      name: "a click a page held back after it stopped holding inputs, behind a click and a key that still wait, is passed on after both (rule 11)",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        {
          kind: "inputHeld",
          input: input2,
          page: page1,
          held: { kind: "typing" },
        },
        stop,
        gateOff,
        clickHeld(input3),
        taken(snapshot1),
        passedOn(input1),
        taken(snapshot2),
        passedOn(input2),
        taken(snapshot3),
      ],
      todo: [
        [],
        [],
        [keep(snapshot1), passOn(input1)],
        [takeSnapshot(snapshot2)],
        [keep(snapshot2), passOn(input2)],
        // The key keeps the pages holding until its page settles (bug 7);
        // the click behind it does not wait for that.
        [waitForSettled(input2), takeSnapshot(snapshot3)],
        [keep(snapshot3), passOn(input3)],
      ],
      state: { phase: "wrappingUp" },
    },

    {
      name: "a key typed before Stop needs no read of its own once its page settles in the wrap-up: its report says what it changed",
      happened: [
        opened,
        ...started,
        {
          kind: "inputHeld",
          input: input1,
          page: page1,
          held: { kind: "typing" },
        },
        stop,
        gateOff,
        taken(snapshot1),
        passedOn(input1),
        settled(input1),
      ],
      todo: [
        [keep(snapshot1), passOn(input1)],
        [waitForSettled(input1)],
        // Settled with no read: the wrap-up goes on to its final read.
        [holdNoMore, readAfter(snapshot2)],
      ],
      state: { phase: "wrappingUp" },
    },

    {
      name: "a report of a kind the recorder does not record is ignored, while recording and while wrapping up",
      happened: [
        opened,
        ...started,
        reportedAs({ ...fill("x"), type: "navigate" }),
        stop,
        gateOff,
        reportedAs({ ...fill("x"), type: "openPage" }),
      ],
      todo: [[], [...wrapUp, reply("applied")], [readAfter(snapshot1)], []],
      state: { phase: "wrappingUp" },
    },
    {
      name: "an assertion reported before the report of a click made ahead of it is written after that click: entries keep the order of the inputs",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reportedAs(visible),
        taken(snapshot3),
        reported,
      ],
      todo: [
        [readAfter(snapshot3)],
        [keep(snapshot3)],
        [
          interaction(snapshot1, snapshot2),
          {
            kind: "timeline",
            add: {
              kind: "interaction",
              interaction: {
                page: page1,
                report: visible,
                before: snapshot3,
                after: snapshot3,
                at: 10,
              },
            },
          },
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "typing that waited to be revised is written when the last page closes: with no page left there is no last snapshot to wait for",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        { kind: "pageClosed", page: page1, pagesLeft: 0 },
        gateOff,
      ],
      todo: [wrapUp, [fromReport(fill("m"), snapshot2, snapshot3), stopTrace]],
      state: { phase: "saving" },
    },
  ])("$name", ({ happened, todo, state }) => {
    const result = run(happened);
    expect(writes(result).slice(-todo.length)).toEqual(todo);
    expect(result.state).toMatchObject(state);
  });
});

// An end from outside always finishes: stopping the trace is given a time,
// and that time is one stop's own.
describe("the lifecycle, for the time an answer is given", () => {
  /** Where the lifecycle stands after these things happened. */
  const after = (happened: readonly Happening[]) =>
    happened.reduce(
      (state, happening) => step(state, happening).state,
      initialState
    );
  const askOf = (todo: ToDo) => {
    if (todo.kind !== "browser") throw new Error("Not a request.");
    return todo.ask;
  };
  const saving = [...stopped, finish];
  const discarding = [...stopped, clear];

  it.each<{ name: string; happened: Happening[]; of: ToDo; awaited: boolean }>([
    {
      name: "a save waits for its trace to be stopped",
      happened: saving,
      of: stopTrace,
      awaited: true,
    },
    {
      name: "a save that has its trace waits for it no more",
      happened: [...saving, traceStopped],
      of: stopTrace,
      awaited: false,
    },
    {
      name: "a save does not wait for a trace to be thrown away",
      happened: saving,
      of: discardTrace,
      awaited: false,
    },
    {
      name: "a Clear waits for its trace to be gone",
      happened: discarding,
      of: discardTrace,
      awaited: true,
    },
    {
      name: "a Clear whose trace is gone waits for it no more, also once Record is pressed again",
      happened: [...discarding, { kind: "traceDiscarded" }, record],
      of: discardTrace,
      awaited: false,
    },
    {
      name: "a held click waits for the read before it",
      happened: [opened, ...started, clickHeld(input1)],
      of: takeSnapshot(snapshot1),
      awaited: true,
    },
    {
      name: "a held click whose read is in waits for it no more",
      happened: [opened, ...started, clickHeld(input1), taken(snapshot1)],
      of: takeSnapshot(snapshot1),
      awaited: false,
    },
    {
      name: "a held click whose read failed waits for it no more",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        failed(takeSnapshot(snapshot1)),
      ],
      of: takeSnapshot(snapshot1),
      awaited: false,
    },
    {
      name: "a wrap-up waits for its last read",
      happened: [opened, ...started, finish, gateOff],
      of: takeSnapshot(snapshot1),
      awaited: true,
    },
    {
      name: "a Continue waits for the read it resumes from",
      happened: [...stopped, resume, traceStarted, reporting, holding],
      of: takeSnapshot(snapshot2),
      awaited: true,
    },
    {
      name: "a Continue whose read failed waits for it no more",
      happened: [
        ...stopped,
        resume,
        traceStarted,
        reporting,
        holding,
        failed(readAfter(snapshot2)),
      ],
      of: takeSnapshot(snapshot2),
      awaited: false,
    },
    {
      name: "no other request's answer is given a time",
      happened: [opened, ...started, stop],
      of: wrapUp[0]!,
      awaited: false,
    },
    {
      name: "a Clear that waits for its trace waits for no other request's answer",
      happened: discarding,
      of: wrapUp[0]!,
      awaited: false,
    },
    {
      name: "a Clear does not wait for a trace to be kept",
      happened: discarding,
      of: stopTrace,
      awaited: false,
    },
  ])("$name", ({ happened, of, awaited }) => {
    expect(awaitsAnswer(after(happened), askOf(of))).toBe(awaited);
  });

  it("writes the package without its trace when the stop was not answered in time, as when it broke", () => {
    const { todo, state } = run([...saving, failed(stopTrace)]);

    expect(todo.at(-1)).toEqual([{ kind: "save" }]);
    expect(state).toEqual({ phase: "saving" });
  });

  it("is over with a cleared recording when its trace was not gone in time, as when it broke", () => {
    const { todo, state } = run([...discarding, failed(discardTrace)]);

    expect(todo.at(-1)).toEqual([{ kind: "clear" }]);
    expect(state).toEqual({ phase: "notRecording" });
  });
});

// The change analysis of the branch: what the highlight does when the
// recorder leaves recording and pausing.
describe("the lifecycle, for a highlight that the recorder leaves behind", () => {
  const highlight: Happening = {
    kind: "command",
    command: { type: "highlight", entry: interaction1 },
  };

  it("clears no highlight when the recorder ends at once: its browser is let go", () => {
    const { todo, state } = run([
      opened,
      ...started,
      highlight,
      { kind: "brokeDown", reason: "It broke." },
    ]);

    expect(todo.at(-1)).toEqual([
      { kind: "end", outcome: { kind: "failed", reason: "It broke." } },
    ]);
    expect(state.phase).toBe("ended");
  });

  it("numbers the next highlight after the one that cleared the last: an answer to an older one is not taken for it", () => {
    const { todo } = run([
      ...stopped.slice(0, 5),
      highlight,
      ...stopped.slice(5),
      highlight,
    ]);

    // The first highlight, the clearing as the recorder left recording, and
    // this one.
    expect(todo.at(-1)).toEqual([
      { kind: "keepReply", key: "highlight_3" },
      { kind: "locate", entry: interaction1, highlight: 3 },
    ]);
  });
});

// The change analysis of the branch: rows for more than one page, which no
// row had, and for what is told when nothing waits for it.
// Shared by the lifecycle's tests of pages, inputs and their snapshots.
/** Where each page is in the rows of more than one page: a read carries the
 * address its page was at. */
const addressOf = (page: PageId) =>
  page === page2 ? "http://shop.test/help" : url;
const takenOf = (id: SnapshotId, page: PageId): Happening => ({
  kind: "snapshotTaken",
  snapshot: { ...snapshot(id), page, url: addressOf(page) },
  endedAt: 10,
});
const snap = (
  id: SnapshotId,
  page: PageId,
  within: number = HELD_READ_LIMIT_MS
): ToDo => ({
  kind: "browser",
  ask: { kind: "takeSnapshot", snapshot: id, page },
  within,
});
/** A read of a page that no held input waits on. */
const snapAfter = (id: SnapshotId, page: PageId): ToDo =>
  snap(id, page, READ_LIMIT_MS);
const kept = (id: SnapshotId, page: PageId): ToDo => ({
  kind: "timeline",
  add: {
    kind: "snapshot",
    snapshot: { ...snapshot(id), page, url: addressOf(page) },
  },
});
const settledOn = (page: PageId, input: InputId): Happening => ({
  kind: "pageSettled",
  page,
  input,
});
const waitOn = (page: PageId, input: InputId): ToDo => ({
  kind: "browser",
  ask: { kind: "waitForSettled", page, input },
});
const through = (page: PageId, upTo: InputId | null): ToDo => ({
  kind: "browser",
  ask: { kind: "letInputsThrough", page, upTo },
});
const typed = (text: string): InteractionReport => ({
  type: "fill",
  selector: "internal:role=textbox",
  target: null,
  values: { text },
});

describe("the lifecycle, with more than one page", () => {
  const url2 = "http://shop.test/help";
  const BLANK = "about:blank";
  const opened2: Happening = {
    kind: "pageOpened",
    page: page2,
    url: url2,
  };
  const blank = (page: PageId): Happening => ({
    kind: "pageOpened",
    page,
    url: BLANK,
  });
  const closed2: Happening = {
    kind: "pageClosed",
    page: page2,
    pagesLeft: 1,
  };
  const heldOn = (
    page: PageId,
    input: InputId,
    held?: HeldInput
  ): Happening => ({
    kind: "inputHeld",
    input,
    page,
    ...(held ? { held } : {}),
  });
  const snapshotOf = (id: SnapshotId, page: PageId): PageSnapshot => ({
    ...snapshot(id),
    page,
  });
  const choice: InteractionReport = {
    type: "select",
    selector: "internal:role=combobox",
    target: null,
    values: { options: ["eggs"] },
  };

  it.each<{
    name: string;
    happened: Happening[];
    todo: ToDo[][];
    state: Partial<RecorderPhase>;
  }>([
    // Visits.
    {
      name: "Record starts a Visit for every page at an address: the first is 'initial', the others 'openPage'",
      happened: [opened, opened2, record],
      todo: [
        [
          visitAt(url, "initial"),
          visitAt(url2, "openPage", page2),
          startTrace,
          { kind: "deferReply" },
        ],
      ],
      state: { phase: "notRecording" },
    },
    {
      name: "a page that is blank at Record beside one at an address is not the first: its Visit is 'openPage' when it goes somewhere",
      happened: [blank(page1), opened2, ...started, navigated(url)],
      todo: [
        [visitAt(url2, "initial", page2), startTrace, { kind: "deferReply" }],
        [reportInteractions],
        [holdInputs],
        [recordApplied, arrivalWait(page2, 1)],
        [visitAt(url, "openPage"), arrivalWait(page1, 1)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "of two pages that are blank at Record, the first one's Visit is 'initial' whenever it comes, and the other's 'openPage'",
      happened: [
        blank(page1),
        blank(page2),
        ...started,
        navigated(url2, page2),
        navigated(url),
      ],
      todo: [
        [visitAt(url2, "openPage", page2), arrivalWait(page2, 1)],
        [visitAt(url, "initial"), arrivalWait(page1, 1)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "Continue starts no Visit for a page that opened while paused and is still blank",
      happened: [...stopped, blank(page2), resume],
      todo: [[again(reportInteractions), { kind: "deferReply" }]],
      state: { phase: "paused" },
    },
    {
      name: "a page the recorder does not know of that goes somewhere while recording starts no Visit",
      happened: [opened, ...started, navigated(url2, page9)],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "a page that goes blank while recording starts no Visit there, and one by navigation where it goes next",
      happened: [opened, ...started, navigated(BLANK), navigated(url2)],
      todo: [[], [visitAt(url2, "navigate"), arrivalWait(page1, 2)]],
      state: { phase: "recording" },
    },
    {
      name: "a page that goes elsewhere stays the page it is: the wrap-up reads each open page once",
      happened: [
        opened,
        opened2,
        ...started,
        navigated(`${url}cart`),
        finish,
        gateOff,
      ],
      todo: [[snapAfter(snapshot1, page1), snapAfter(snapshot2, page2)]],
      state: { phase: "wrappingUp" },
    },

    // A page that closes while another stays open.
    {
      name: "a click held on a page that stays open goes on when another page closes",
      happened: [
        opened,
        opened2,
        ...started,
        heldOn(page1, input1),
        closed2,
        takenOf(snapshot1, page1),
      ],
      todo: [
        [snap(snapshot1, page1)],
        [],
        [kept(snapshot1, page1), passOn(input1)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a page that closed is not read at the end: the wrap-up reads the pages that are left",
      happened: [opened, opened2, ...started, closed2, finish, gateOff],
      todo: [[snapAfter(snapshot1, page1)]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a page that closes while the wrap-up waits for its last snapshot is waited for no more",
      happened: [
        opened,
        opened2,
        ...started,
        finish,
        gateOff,
        closed2,
        takenOf(snapshot1, page1),
      ],
      todo: [
        [snapAfter(snapshot1, page1), snapAfter(snapshot2, page2)],
        [],
        [kept(snapshot1, page1), stopTrace],
      ],
      state: { phase: "saving" },
    },
    {
      name: "a page that closes after Continue is waited for no more: its snapshot is not kept, and the other page's is where recording resumes",
      happened: [
        opened,
        opened2,
        ...started,
        stop,
        gateOff,
        takenOf(snapshot1, page1),
        takenOf(snapshot2, page2),
        reportingOff,
        resume,
        reporting,
        holding,
        closed2,
        takenOf(snapshot4, page2),
        takenOf(snapshot3, page1),
      ],
      todo: [
        [
          recordApplied,
          snapAfter(snapshot3, page1),
          snapAfter(snapshot4, page2),
        ],
        [],
        [],
        [
          {
            kind: "timeline",
            add: {
              kind: "snapshot",
              snapshot: snapshotOf(snapshot3, page1),
              resumes: true,
            },
          },
          through(page1, null),
        ],
      ],
      state: { phase: "recording" },
    },

    // Each page has a gate of its own.
    {
      name: "a click on a page that opened while recording is recorded there, and that page is let through after it",
      happened: [
        opened,
        ...started,
        opened2,
        heldOn(page2, input1),
        takenOf(snapshot1, page2),
        passedOn(input1),
        settledOn(page2, input1),
        takenOf(snapshot2, page2),
      ],
      todo: [
        [visitAt(url2, "openPage", page2), arrivalWait(page2, 1)],
        [snap(snapshot1, page2)],
        [kept(snapshot1, page2), passOn(input1)],
        [waitOn(page2, input1)],
        [snapAfter(snapshot2, page2)],
        [kept(snapshot2, page2), through(page2, input1)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a choice reported on a page that opened while recording gets a snapshot to start from; that page held nothing, so nothing is let through",
      happened: [
        opened,
        ...started,
        opened2,
        { kind: "interactionReported", page: page2, report: choice },
        takenOf(snapshot1, page2),
      ],
      todo: [
        [snapAfter(snapshot1, page2)],
        [kept(snapshot1, page2), waitOn(page2, reported1)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "of two pages open at Record, only the one a click was made on is let through after it",
      happened: [
        opened,
        opened2,
        ...started,
        heldOn(page2, input1),
        takenOf(snapshot1, page2),
        passedOn(input1),
        settledOn(page2, input1),
        takenOf(snapshot2, page2),
      ],
      todo: [[kept(snapshot2, page2), through(page2, input1)]],
      state: { phase: "recording" },
    },
    {
      name: "typing held on a page that has no snapshot yet gets one of its own, whatever another page has",
      happened: [
        opened,
        opened2,
        ...started,
        ...oneClick,
        heldOn(page2, input2, { kind: "typing" }),
      ],
      todo: [[snap(snapshot3, page2)]],
      state: { phase: "recording" },
    },

    // What one page does is not another's.
    {
      name: "a click held on one page does not close an Interaction that settles on another",
      happened: [
        opened,
        opened2,
        ...started,
        heldOn(page1, input1),
        takenOf(snapshot1, page1),
        passedOn(input1),
        heldOn(page2, input2),
      ],
      todo: [[snap(snapshot2, page2)]],
      state: { phase: "recording" },
    },
    {
      name: "the wrap-up waits for the last snapshot of every page",
      happened: [
        opened,
        opened2,
        ...started,
        finish,
        gateOff,
        takenOf(snapshot1, page1),
      ],
      todo: [[kept(snapshot1, page1)]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "an input that reached its page is known by itself, whatever is on its way on another page",
      happened: [
        opened,
        opened2,
        ...started,
        heldOn(page1, input1),
        heldOn(page2, input2),
        takenOf(snapshot1, page1),
        takenOf(snapshot2, page2),
        passedOn(input2),
      ],
      todo: [[waitOn(page2, input2)]],
      state: { phase: "recording" },
    },
    {
      name: "an input that reached its page shares no snapshot with one that waits on another page",
      happened: [
        opened,
        opened2,
        ...started,
        heldOn(page1, input1),
        heldOn(page2, input2),
        heldOn(page2, input3),
        takenOf(snapshot1, page1),
        passedOn(input1),
      ],
      todo: [[waitOn(page1, input1)]],
      state: { phase: "recording" },
    },
    {
      name: "a report goes to the click of its own page, and gives up on no click of another",
      happened: [
        opened,
        opened2,
        ...started,
        heldOn(page1, input1),
        takenOf(snapshot1, page1),
        passedOn(input1),
        settledOn(page1, input1),
        takenOf(snapshot2, page1),
        heldOn(page2, input2),
        takenOf(snapshot3, page2),
        passedOn(input2, 22),
        settledOn(page2, input2),
        takenOf(snapshot4, page2),
        { kind: "interactionReported", page: page2, report: click },
        reported,
      ],
      todo: [
        [
          {
            kind: "timeline",
            add: {
              kind: "interaction",
              interaction: {
                page: page2,
                report: click,
                before: snapshot3,
                after: snapshot4,
                at: 22,
              },
            },
          },
        ],
        [interaction(snapshot1, snapshot2)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "Playwright's revision on one page does not revise what was typed on another",
      happened: [
        opened,
        opened2,
        ...started,
        {
          kind: "interactionReported",
          page: page1,
          report: typed("m"),
        },
        takenOf(snapshot1, page1),
        // Page 2 had a report of its own since Record: its revision is of
        // that one, not of a fill from before Record.
        {
          kind: "interactionReported",
          page: page2,
          report: {
            type: "click",
            selector: "internal:role=button",
            target: null,
            values: { button: "left" },
          },
        },
        {
          kind: "interactionRevised",
          page: page2,
          report: typed("x"),
        },
        settledOn(page1, reported1),
        takenOf(snapshot2, page1),
        finish,
        gateOff,
        takenOf(snapshot3, page1),
        takenOf(snapshot4, page2),
      ],
      todo: [
        [
          kept(snapshot4, page2),
          {
            kind: "timeline",
            add: {
              kind: "interaction",
              interaction: {
                page: page1,
                report: typed("m"),
                before: snapshot1,
                after: snapshot2,
                at: 10,
                beforeFromReport: true,
              },
            },
          },
          stopTrace,
        ],
      ],
      state: { phase: "saving" },
    },

    // Told when nothing waits for it.
    {
      name: "a save that is told done when none was under way changes nothing",
      happened: [opened, saved],
      todo: [[]],
      state: { phase: "notRecording" },
    },
    {
      name: "a click a page held back once the recorder has ended is asked of nobody: its browser is let go",
      happened: [outsideEnd, clickHeld(input1)],
      todo: [[]],
      state: { phase: "ended" },
    },
    {
      name: "a trace told stopped, or gone, when none was asked to stop changes nothing",
      happened: [opened, traceStopped, traceDiscarded],
      todo: [[], []],
      state: { phase: "notRecording" },
    },
    {
      name: "a trace told gone during a wrap-up that throws nothing away changes nothing",
      happened: [opened, ...started, stop, traceDiscarded, traceStopped],
      todo: [[], []],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a page that opened while recording and whose last read runs out is waited for no more: once the other page's last read is in, the recording is saved",
      happened: [
        opened,
        ...started,
        opened2,
        finish,
        gateOff,
        failed(snap(snapshot2, page2, READ_LIMIT_MS)),
        takenOf(snapshot1, page1),
      ],
      todo: [[], [kept(snapshot1, page1), stopTrace]],
      state: { phase: "saving" },
    },
  ])("$name", ({ happened, todo, state }) => {
    const result = run(happened);
    expect(writes(result).slice(-todo.length)).toEqual(todo);
    expect(result.state).toMatchObject(state);
  });

  /** Each Interaction told to the timeline, by its page and type. */
  const toldOf = (todo: readonly (readonly ToDo[])[]) =>
    todo
      .flat()
      .flatMap((item) =>
        item.kind === "timeline" && item.add.kind === "interaction"
          ? [`${item.add.interaction.page} ${item.add.interaction.report.type}`]
          : []
      );
  const choiceOn2: Happening = {
    kind: "interactionReported",
    page: page2,
    report: {
      type: "select",
      selector: "internal:role=combobox",
      target: null,
      values: { options: ["Large"] },
    },
  };

  it("writes an input of one page while another page's input is still under way: entries keep the order of each page's inputs only", () => {
    const { todo } = run([
      opened,
      opened2,
      ...started,
      clickHeld(input1),
      takenOf(snapshot1, page1),
      passedOn(input1),
      choiceOn2,
      takenOf(snapshot2, page2),
      settledOn(page2, reported1),
      takenOf(snapshot3, page2),
    ]);

    // Shown once reported, and written with its "after".
    expect(toldOf(todo)).toEqual(["page_2 select", "page_2 select"]);
  });

  it("sets the text of a fill made final while another page's click has its report: a report on another page is not newer than the fill", () => {
    const fillOn1 = (text: string) => ({
      type: "fill",
      selector: "internal:role=textbox",
      target: null,
      values: { text },
    });
    const { todo } = run([
      opened,
      opened2,
      ...started,
      { kind: "interactionReported", page: page1, report: fillOn1("m") },
      takenOf(snapshot1, page1),
      settledOn(page1, reported1),
      takenOf(snapshot2, page1),
      { kind: "inputHeld", input: input2, page: page2 },
      takenOf(snapshot3, page2),
      passedOn(input2),
      {
        kind: "interactionReported",
        page: page2,
        report: { ...click, values: { button: "left", clickCount: 1 } },
      },
      // The next input on the fill's page makes the fill final.
      clickHeld(input3),
      { kind: "interactionRevised", page: page1, report: fillOn1("mi") },
    ]);

    expect(todo.at(-1)).toEqual([
      {
        kind: "timeline",
        add: { kind: "text", key: expect.any(String), report: fillOn1("mi") },
      },
    ]);
  });

  it("takes typing more into a field after Continue as a fill of its own on one of two open pages", () => {
    const { todo } = run([
      opened,
      opened2,
      ...started,
      { kind: "interactionReported", page: page1, report: typed("ab") },
      takenOf(snapshot1, page1),
      settledOn(page1, reported1),
      takenOf(snapshot2, page1),
      stop,
      gateOff,
      takenOf(snapshot3, page1),
      takenOf(snapshot4, page2),
      reportingOff,
      resume,
      reporting,
      holding,
      takenOf(snapshot5, page1),
      { kind: "interactionRevised", page: page1, report: typed("abcd") },
    ]);

    expect(todo.at(-1)).toContainEqual(
      expect.objectContaining({
        kind: "timeline",
        add: expect.objectContaining({ kind: "interaction" }),
      })
    );
  });

  it("revises a fill still open on one page when another page went to another document", () => {
    const { todo } = run([
      opened,
      opened2,
      ...started,
      { kind: "interactionReported", page: page1, report: typed("m") },
      takenOf(snapshot1, page1),
      navigated("http://shop.test/faq", page2),
      { kind: "interactionRevised", page: page1, report: typed("mi") },
    ]);

    expect(todo.at(-1)).toContainEqual(
      expect.objectContaining({
        kind: "timeline",
        add: expect.objectContaining({
          kind: "interaction",
          interaction: expect.objectContaining({ report: typed("mi") }),
        }),
      })
    );
  });

  it("takes no revision Playwright reports for a page that closed", () => {
    const { todo } = run([
      opened,
      opened2,
      ...started,
      { kind: "pageClosed", page: page2, pagesLeft: 1 },
      { kind: "interactionRevised", page: page2, report: typed("x") },
    ]);

    expect(todo.at(-1)).toEqual([]);
  });

  it("writes an input of one page while another page's click waits for its report", () => {
    const { todo } = run([
      opened,
      opened2,
      ...started,
      clickHeld(input1),
      takenOf(snapshot1, page1),
      passedOn(input1),
      settledOn(page1, input1),
      takenOf(snapshot2, page1),
      choiceOn2,
      takenOf(snapshot3, page2),
      settledOn(page2, reported1),
      takenOf(snapshot4, page2),
    ]);

    // Shown once reported, and written with its "after".
    expect(toldOf(todo)).toEqual(["page_2 select", "page_2 select"]);
  });
});

describe("the lifecycle, for Assert visibility that is left or resumed", () => {
  const assert: Happening = {
    kind: "command",
    command: { type: "assertVisibility" },
  };
  const leave: Happening = {
    kind: "command",
    command: { type: "leaveAssertVisibility" },
  };
  const pick: ToDo = { kind: "browser", ask: { kind: "pick", on: true } };

  it.each<{ name: string; happened: Happening[]; todo: ToDo[][] }>([
    {
      name: "Leave Assert visibility is ignored while Assert visibility is off",
      happened: [opened, ...started, leave],
      todo: [[reply("ignored")]],
    },
    {
      name: "Assert visibility applies again once it was left",
      happened: [opened, ...started, assert, leave, assert],
      todo: [[pick, reply("applied")]],
    },
    {
      name: "Assert visibility applies after Continue: a pause leaves it off",
      happened: [...stopped, resume, reporting, holding, assert],
      todo: [[pick, reply("applied")]],
    },
  ])("$name", ({ happened, todo }) => {
    expect(writes(run(happened)).slice(-todo.length)).toEqual(todo);
  });
});

describe("the lifecycle, for what is told twice or out of turn", () => {
  const reportedAs = (report: InteractionReport): Happening => ({
    kind: "interactionReported",
    page: page1,
    report,
  });
  const revised = (report: InteractionReport): Happening => ({
    kind: "interactionRevised",
    page: page1,
    report,
  });
  const fromReport = (
    report: InteractionReport,
    before: SnapshotId,
    after: SnapshotId
  ): ToDo => ({
    kind: "timeline",
    add: {
      kind: "interaction",
      interaction: {
        page: page1,
        report,
        before,
        after,
        at: 10,
        beforeFromReport: true,
      },
    },
  });
  /** A click that reached its page and waits for its Settled Page. */
  const clickSettling = [clickHeld(input1), taken(snapshot1), passedOn(input1)];

  it.each<{
    name: string;
    happened: Happening[];
    todo: ToDo[][];
    state: Partial<RecorderPhase>;
  }>([
    // Starting.
    {
      name: "a trace told started a second time asks for nothing more",
      happened: [opened, ...started, traceStarted],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "Playwright told reporting again while recording asks for nothing more",
      happened: [opened, ...started, reporting],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "Playwright told not reporting while Record waits does not go on to the pages",
      happened: [opened, record, traceStarted, reportingOff],
      todo: [[]],
      state: { phase: "notRecording" },
    },
    {
      name: "pages that tell they hold nothing back while Record waits do not answer it",
      happened: [opened, record, traceStarted, reporting, gateOff],
      todo: [[]],
      state: { phase: "notRecording" },
    },
    {
      name: "pages that confirm again once recording answer nothing a second time",
      happened: [opened, ...started, holding],
      todo: [[]],
      state: { phase: "recording" },
    },

    // Wrapping up.
    {
      name: "pages that tell they hold inputs back during a wrap-up have confirmed nothing: no last snapshot is taken",
      happened: [opened, ...started, stop, holding],
      todo: [[]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "Playwright told reporting while it is being switched off has confirmed nothing: the recorder is not paused",
      happened: [
        opened,
        ...started,
        stop,
        gateOff,
        taken(snapshot1),
        reporting,
      ],
      todo: [[]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "when the time limit passes while one snapshot is taken for two clicks, the one that still waits is passed on (rule 1)",
      happened: [
        opened,
        ...started,
        ...clickSettling,
        clickHeld(input2),
        stop,
        { kind: "timeLimitPassed" },
      ],
      todo: [
        [takeSnapshot(snapshot2)],
        [startTimeLimit, reply("applied")],
        [
          gaveUpOnInput(20, snapshot1),
          // Never read for itself: at its page's latest read.
          gaveUpOnInput(10),
          holdNoMore,
          passOn(input2),
          stopReporting,
        ],
      ],
      state: { phase: "paused" },
    },

    // A held input.
    {
      name: "an input told passed on a second time is not waited for twice",
      happened: [opened, ...started, ...clickSettling, passedOn(input1)],
      todo: [[waitForSettled(input1)], []],
      state: { phase: "recording" },
    },
    {
      name: "an input the recorder does not know of that is told passed on changes nothing",
      happened: [opened, ...started, passedOn(input9)],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "a click told gone after it reached its page is recorded all the same",
      happened: [
        opened,
        ...started,
        ...clickSettling,
        { kind: "inputGone", input: input1 },
        settled(input1),
        taken(snapshot2),
        reported,
      ],
      todo: [[interaction(snapshot1, snapshot2)]],
      state: { phase: "recording" },
    },
    {
      name: "a second report of a click, while the click that has its report still settles, replaces nothing",
      happened: [
        opened,
        ...started,
        ...clickSettling,
        reported,
        reportedAs({ ...click, selector: "internal:role=link" }),
        settled(input1),
        taken(snapshot2),
      ],
      todo: [
        [
          keep(snapshot2),
          interaction(snapshot1, snapshot2),
          letThrough(input1),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "Playwright's revision of a held click's report replaces nothing: only what the gate never holds is revised",
      happened: [
        opened,
        ...started,
        ...clickSettling,
        reported,
        revised({ ...click, selector: "internal:role=link" }),
        settled(input1),
        taken(snapshot2),
      ],
      todo: [
        [
          keep(snapshot2),
          interaction(snapshot1, snapshot2),
          letThrough(input1),
        ],
      ],
      state: { phase: "recording" },
    },

    // Where an input that is not held back starts and ends.
    {
      name: "a choice reported while typing waits for its 'before' does not end at the typing's snapshot: typing is not where an Interaction ends",
      happened: [
        opened,
        ...started,
        {
          kind: "inputHeld",
          input: input1,
          page: page1,
          held: { kind: "typing" },
        },
        reportedAs({ ...typed("x"), type: "select" }),
        taken(snapshot2),
        taken(snapshot1),
        settled(reported1),
      ],
      todo: [
        [takeSnapshot(snapshot1)],
        [readAfter(snapshot2)],
        [keep(snapshot2), waitForSettled(reported1)],
        [keep(snapshot1), passOn(input1)],
        [readAfter(snapshot3)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "typing reported while a click's 'before' is being taken ends at that snapshot, and is written before the click",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        clickHeld(input2),
        reportedAs(typed("m")),
        taken(snapshot3),
      ],
      todo: [
        [takeSnapshot(snapshot3)],
        [],
        [
          keep(snapshot3),
          passOn(input2),
          fromReport(typed("m"), snapshot2, snapshot3),
        ],
      ],
      state: { phase: "recording" },
    },

    // What Playwright revises.
    {
      name: "a revision with nothing reported to revise since Record changes nothing",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        revised(typed("x")),
      ],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "a revision of another kind than what was reported last revises nothing",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(typed("m")),
        revised({ ...typed("x"), type: "select" }),
        settled(reported1),
        taken(snapshot3),
        finish,
        gateOff,
        taken(snapshot4),
      ],
      todo: [
        [
          keep(snapshot4),
          fromReport(typed("m"), snapshot2, snapshot3),
          stopTrace,
        ],
      ],
      state: { phase: "saving" },
    },
    {
      name: "typing revised while its 'after' is being taken is given time again: its 'after' is the later snapshot",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(typed("m")),
        settled(reported1),
        revised(typed("milk")),
        taken(snapshot3),
        settled(reported1),
        taken(snapshot4),
        finish,
        gateOff,
        taken(snapshot5),
      ],
      todo: [
        [],
        [keep(snapshot3), waitForSettled(reported1)],
        [readAfter(snapshot4)],
        [keep(snapshot4)],
        [...wrapUp, reply("applied")],
        [readAfter(snapshot5)],
        [
          keep(snapshot5),
          fromReport(typed("milk"), snapshot2, snapshot4),
          stopTrace,
        ],
      ],
      state: { phase: "saving" },
    },
  ])("$name", ({ happened, todo, state }) => {
    const result = run(happened);
    expect(writes(result).slice(-todo.length)).toEqual(todo);
    expect(result.state).toMatchObject(state);
  });
});

describe("the lifecycle, for an answer to an earlier stretch of recording", () => {
  // A wrap-up that gives up leaves these unanswered: the browser stalls, and
  // answers once Record or Continue has asked again (#2002).
  const late = (answer: Happening): Happening =>
    answer.kind === "requestFailed"
      ? {
          ...answer,
          request: { ...answer.request, stretch: 1 } as BrowserRequest,
        }
      : ({ ...answer, stretch: 1 } as Happening);
  const gaveUp: Happening = { kind: "timeLimitPassed" };
  const recordAgain = [clear, gaveUp, traceDiscarded, record];
  const continued = [stop, gaveUp, resume];

  it.each<{ name: string; happened: Happening[]; state: RecorderPhase }>([
    {
      name: "a trace started for a Record that was cleared does not start the next one's",
      happened: [opened, record, ...recordAgain, late(traceStarted)],
      state: { phase: "notRecording" },
    },
    {
      name: "Playwright reporting for a Record that was cleared does not report for the next one, whose trace is not started",
      happened: [opened, record, traceStarted, ...recordAgain, late(reporting)],
      state: { phase: "notRecording" },
    },
    {
      name: "the pages holding inputs for a Record that was cleared do not answer the next one",
      happened: [
        opened,
        record,
        traceStarted,
        reporting,
        ...recordAgain,
        late(holding),
      ],
      state: { phase: "notRecording" },
    },
    ...[
      { what: "the trace", ask: startTrace, before: [] },
      {
        what: "Playwright's recorder",
        ask: reportInteractions,
        before: [traceStarted],
      },
      {
        what: "the pages",
        ask: holdInputs,
        before: [traceStarted, reporting],
      },
    ].map(({ what, ask, before }) => ({
      name: `a Record that was cleared, and fails to start by ${what} only then, does not end the next one`,
      happened: [opened, record, ...before, ...recordAgain, late(failed(ask))],
      state: { phase: "notRecording" as const },
    })),
    {
      name: "Playwright reporting for a Record that was stopped does not report for Continue",
      happened: [opened, record, traceStarted, ...continued, late(reporting)],
      state: { phase: "paused" },
    },
    {
      name: "the pages holding inputs for a Record that was stopped do not answer Continue",
      happened: [
        opened,
        record,
        traceStarted,
        reporting,
        ...continued,
        late(holding),
      ],
      state: { phase: "paused" },
    },
    {
      name: "the pages holding nothing back since an earlier Stop do not say so for the next one: its last read waits",
      happened: [
        opened,
        ...started,
        ...continued,
        reporting,
        holding,
        stop,
        late(gateOff),
      ],
      state: { phase: "wrappingUp", then: "pause" },
    },
    {
      name: "Playwright's recorder switched off by an earlier Stop is not off for the next one, which waits for its last reports",
      happened: [
        opened,
        ...started,
        ...continued,
        reporting,
        holding,
        stop,
        gateOff,
        taken(snapshot2),
        late(reportingOff),
      ],
      state: { phase: "wrappingUp", then: "pause" },
    },
  ])("$name", ({ happened, state }) => {
    const result = run(happened);
    expect(result.todo.at(-1)).toEqual([]);
    expect(result.state).toEqual(state);
  });

  it("answers Record once its own trace is started, its own reports come and its own holding is confirmed", () => {
    const { todo } = run([
      opened,
      record,
      traceStarted,
      ...recordAgain,
      late(reporting),
      traceStarted,
      reporting,
      holding,
    ]);

    expect(todo.slice(-4)).toEqual([
      [],
      [again(reportInteractions)],
      [again(holdInputs)],
      [recordApplied, arrivalWait(page1, 1)],
    ]);
  });

  it("ends the recorder when the next Record's own trace cannot be started, whatever the cleared one's requests answered first", () => {
    const { todo } = run([
      opened,
      record,
      traceStarted,
      ...recordAgain,
      late(reporting),
      late(gateOff),
      failed(startTrace),
    ]);

    expect(todo.at(-1)).toEqual([
      { kind: "replyDeferred", result: "ignored" },
      cannotStart,
    ]);
  });

  it("answers Continue 'ignored' when the trace Record asked for fails only then: the recording has one trace, and Continue asks for none", () => {
    const { todo, state } = run([
      opened,
      record,
      ...continued,
      failed(startTrace),
    ]);

    expect(todo.at(-1)).toEqual([{ kind: "replyDeferred", result: "ignored" }]);
    expect(state).toEqual({ phase: "paused" });
  });
});

describe("the lifecycle, for the clicks one report covers", () => {
  const url2 = "http://shop.test/help";
  const held = (input: InputId, count: number, page = page1): Happening => ({
    kind: "inputHeld",
    input,
    page,
    held: { kind: "click", count },
  });
  const takenOf = (id: SnapshotId, page = page1): Happening => ({
    kind: "snapshotTaken",
    snapshot: { ...snapshot(id), page },
    endedAt: 10,
  });
  const settledOn = (input: InputId, page = page1): Happening => ({
    kind: "pageSettled",
    page,
    input,
  });
  const clickOf = (count: number): InteractionReport => ({
    ...click,
    values: { button: "left", clickCount: count },
  });
  const reportedOn = (report: InteractionReport, page = page1): Happening => ({
    kind: "interactionReported",
    page,
    report,
  });
  const written = (
    report: InteractionReport,
    before: SnapshotId,
    after: SnapshotId,
    at: number,
    page = page1
  ): ToDo => ({
    kind: "timeline",
    add: {
      kind: "interaction",
      interaction: { page, report, before, after, at },
    },
  });
  /** Three clicks held one behind the other, the last one settled: each
   * one's "after" is the next one's "before". */
  const three = (counts: readonly [number, number, number]) => [
    held(input1, counts[0]),
    held(input2, counts[1]),
    held(input3, counts[2]),
    takenOf(snapshot1),
    passedOn(input1, 21),
    takenOf(snapshot2),
    passedOn(input2, 22),
    takenOf(snapshot3),
    passedOn(input3, 23),
    settledOn(input3),
    takenOf(snapshot4),
  ];

  it.each<{ name: string; happened: Happening[]; todo: ToDo[] }>([
    {
      name: "a report without a count covers its own click only",
      happened: [opened, ...started, ...three([1, 2, 3]), reportedOn(click)],
      todo: [written(click, snapshot1, snapshot2, 21)],
    },
    {
      name: "a report of count two covers no click that starts a count of its own",
      happened: [
        opened,
        ...started,
        ...three([1, 1, 2]),
        reportedOn(clickOf(2)),
      ],
      todo: [written(clickOf(2), snapshot1, snapshot2, 21)],
    },
    {
      name: "a report of count two covers the second click and not a third: it ends where the second does",
      happened: [
        opened,
        ...started,
        ...three([1, 2, 3]),
        reportedOn(clickOf(2)),
      ],
      todo: [written(clickOf(2), snapshot1, snapshot3, 21)],
    },
    {
      name: "three clicks reported one by one are each written: a report gives up on no click behind its own",
      happened: [
        opened,
        ...started,
        ...three([1, 1, 1]),
        reportedOn(clickOf(1)),
        reportedOn(clickOf(1)),
        reportedOn(clickOf(1)),
      ],
      todo: [written(clickOf(1), snapshot3, snapshot4, 23)],
    },
    {
      name: "a report of count three covers all three clicks",
      happened: [
        opened,
        ...started,
        ...three([1, 2, 3]),
        reportedOn(clickOf(3)),
      ],
      todo: [written(clickOf(3), snapshot1, snapshot4, 21)],
    },
    {
      name: "a report covers the clicks of its own page, whatever was held on another page between them",
      happened: [
        opened,
        { kind: "pageOpened", page: page2, url: url2 },
        ...started,
        held(input1, 1),
        held(input2, 1, page2),
        held(input3, 2),
        takenOf(snapshot1),
        takenOf(snapshot2, page2),
        passedOn(input1, 21),
        takenOf(snapshot3),
        passedOn(input3, 23),
        settledOn(input3),
        takenOf(snapshot4),
        reportedOn(clickOf(2)),
      ],
      todo: [written(clickOf(2), snapshot1, snapshot4, 21)],
    },
    {
      name: "a report covers the clicks behind its own, also when a click of another page was held before them",
      happened: [
        opened,
        { kind: "pageOpened", page: page2, url: url2 },
        ...started,
        held(input1, 1, page2),
        held(input2, 1),
        held(input3, 2),
        takenOf(snapshot1, page2),
        takenOf(snapshot2),
        passedOn(input2, 22),
        takenOf(snapshot3),
        passedOn(input3, 23),
        settledOn(input3),
        takenOf(snapshot4),
        reportedOn(clickOf(2)),
      ],
      todo: [written(clickOf(2), snapshot2, snapshot4, 22)],
    },
  ])("$name", ({ happened, todo }) => {
    expect(writes(run(happened)).at(-1)).toEqual(todo);
  });
});

// The change analysis of the branch, second batch: rules of the lifecycle
// that no row reached, each named by what it keeps.
describe("the lifecycle, for rules no row reached", () => {
  const url2 = "http://shop.test/help";
  const opened2: Happening = {
    kind: "pageOpened",
    page: page2,
    url: url2,
  };
  const closed2: Happening = {
    kind: "pageClosed",
    page: page2,
    pagesLeft: 1,
  };
  const held = (input: InputId, what: HeldInput, page = page1): Happening => ({
    kind: "inputHeld",
    input,
    page,
    held: what,
  });
  const clickOn = (page: PageId, input: InputId) =>
    held(input, { kind: "click", count: 1 }, page);
  const choice: InteractionReport = {
    type: "select",
    selector: "internal:role=combobox",
    target: null,
    values: { options: ["eggs"] },
  };
  const visible: InteractionReport = {
    type: "assertVisible",
    selector: "internal:role=heading",
    target: null,
    values: {},
  };
  const clickOf = (count: number): InteractionReport => ({
    ...click,
    values: { button: "left", clickCount: count },
  });
  const reportedOn = (report: InteractionReport, page = page1): Happening => ({
    kind: "interactionReported",
    page,
    report,
  });
  const written = (
    report: InteractionReport,
    before: SnapshotId,
    after: SnapshotId | null,
    at = 20,
    more: { page?: PageId; beforeFromReport?: true } = {}
  ): ToDo => ({
    kind: "timeline",
    add: {
      kind: "interaction",
      interaction: {
        page: more.page ?? page1,
        report,
        before,
        after,
        at,
        ...(more.beforeFromReport ? { beforeFromReport: true } : {}),
      },
    },
  });
  const fromReport = (
    report: InteractionReport,
    before: SnapshotId,
    after: SnapshotId
  ) => written(report, before, after, 10, { beforeFromReport: true });
  const assert: Happening = {
    kind: "command",
    command: { type: "assertVisibility" },
  };
  const picking = (on: boolean): Happening => ({ kind: "picking", on });
  const pick = (on: boolean): ToDo => ({
    kind: "browser",
    ask: { kind: "pick", on },
  });
  const timeLimit: Happening = { kind: "timeLimitPassed" };
  /** A click that reached its page and waits for its Settled Page. */
  const clickSettling = [clickHeld(input1), taken(snapshot1), passedOn(input1)];
  /** The first click of a double click reported with its count while the
   * second is on its way. */
  const doubleReportedEarly = [
    held(input1, { kind: "click", count: 1 }),
    held(input2, { kind: "click", count: 2 }),
    taken(snapshot1),
    passedOn(input1, 21),
    reportedOn(clickOf(2)),
    taken(snapshot2),
  ];

  it.each<{
    name: string;
    happened: Happening[];
    todo: ToDo[][];
    state: Partial<RecorderPhase>;
  }>([
    // Pages.
    {
      name: "a page that opened while recording is read at the end like the others",
      happened: [opened, ...started, opened2, finish, gateOff],
      todo: [[snapAfter(snapshot1, page1), snapAfter(snapshot2, page2)]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a click held on a page that closes before it is passed on is waited for no more: the wrap-up ends",
      happened: [
        opened,
        opened2,
        ...started,
        clickOn(page2, input1),
        closed2,
        finish,
        gateOff,
        takenOf(snapshot2, page1),
      ],
      todo: [[kept(snapshot2, page1), stopTrace]],
      state: { phase: "saving" },
    },
    {
      name: "a page that closes during a wrap-up before the last snapshots are asked for changes nothing else",
      happened: [opened, opened2, ...started, finish, closed2],
      todo: [[]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a snapshot nobody asked for is not kept while a wrap-up waits for its last snapshots",
      happened: [opened, ...started, finish, gateOff, taken(snapshot9)],
      todo: [[]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a click reported while wrapping up is recorded on whichever open page it was made",
      happened: [
        opened,
        opened2,
        ...started,
        stop,
        gateOff,
        takenOf(snapshot1, page1),
        takenOf(snapshot2, page2),
        reportedOn(click, page2),
      ],
      todo: [[waitOn(page2, reported1)]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a click reported while wrapping up on a page that is not open is not recorded",
      happened: [
        opened,
        ...started,
        stop,
        gateOff,
        taken(snapshot1),
        reportedOn(click, page9),
      ],
      todo: [[]],
      state: { phase: "wrappingUp" },
    },

    // The trace.
    {
      name: "a trace told stopped a second time writes no second package",
      happened: [...stopped, finish, traceStopped, traceStopped],
      todo: [[save], []],
      state: { phase: "saving" },
    },
    {
      name: "a wrap-up that waits for its trace to start goes on without it when the trace cannot be started",
      happened: [opened, record, finish, gateOff, failed(startTrace)],
      todo: [[], [readAfter(snapshot1)]],
      state: { phase: "wrappingUp" },
    },

    // Whose report it is.
    {
      name: "a report that comes while a click's 'before' is still being taken is not that click's: it has not reached the page",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        reported,
        taken(snapshot1),
        passedOn(input1),
        settled(input1),
        taken(snapshot2),
      ],
      todo: [[keep(snapshot2), letThrough(input1)]],
      state: { phase: "recording" },
    },
    {
      name: "a report that comes while a click still waits behind another is not that click's",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        clickHeld(input2),
        reported,
        reported,
        passedOn(input1),
        taken(snapshot2),
        passedOn(input2, 22),
        settled(input2),
        taken(snapshot3),
      ],
      todo: [
        [keep(snapshot2), passOn(input2), interaction(snapshot1, snapshot2)],
        [waitForSettled(input2)],
        [readAfter(snapshot3)],
        [keep(snapshot3), letThrough(input2)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a key pressed on a focused element keeps the target Playwright names",
      happened: [
        opened,
        ...started,
        held(input1, { kind: "press" }),
        taken(snapshot1),
        passedOn(input1),
        settled(input1),
        taken(snapshot2),
        reportedOn({
          type: "press",
          selector: "internal:role=textbox",
          target: { ref: pictureRef("e1"), tree: "- textbox [ref=e1]" },
          values: { key: "Enter" },
        }),
      ],
      todo: [
        [
          written(
            {
              type: "press",
              selector: "internal:role=textbox",
              target: { ref: pictureRef("e1"), tree: "- textbox [ref=e1]" },
              values: { key: "Enter" },
            },
            snapshot1,
            snapshot2
          ),
        ],
      ],
      state: { phase: "recording" },
    },

    // Where an input that is not held back starts and ends.
    {
      name: "a choice reported on one page starts at once, whatever still settles on another",
      happened: [
        opened,
        opened2,
        ...started,
        clickOn(page1, input1),
        takenOf(snapshot1, page1),
        passedOn(input1),
        reportedOn(choice, page2),
      ],
      todo: [[snapAfter(snapshot2, page2)]],
      state: { phase: "recording" },
    },
    {
      name: "typing on one page is not ended by a click held on another",
      happened: [
        opened,
        opened2,
        ...started,
        reportedOn(typed("m"), page1),
        takenOf(snapshot1, page1),
        clickOn(page2, input1),
        takenOf(snapshot2, page2),
        settledOn(page1, reported1),
      ],
      todo: [
        [snap(snapshot2, page2)],
        [kept(snapshot2, page2), passOn(input1)],
        [snapAfter(snapshot3, page1)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "typing that has its 'after' is not written for a click held on another page: nothing newer happened on its own",
      happened: [
        opened,
        opened2,
        ...started,
        reportedOn(typed("m"), page1),
        takenOf(snapshot1, page1),
        settledOn(page1, reported1),
        takenOf(snapshot2, page1),
        clickOn(page2, input1),
      ],
      todo: [[snap(snapshot3, page2)]],
      state: { phase: "recording" },
    },
    {
      name: "typing that has its 'after' is not written for a key typed after it: that key may be its own next",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedOn(typed("m")),
        settled(reported1),
        taken(snapshot3),
        held(input2, { kind: "typing" }),
      ],
      todo: [[passOn(input2)]],
      state: { phase: "recording" },
    },
    {
      name: "a key that reached its page and is never reported does not keep the wrap-up waiting",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        held(input2, { kind: "typing" }),
        passedOn(input2),
        finish,
        gateOff,
        taken(snapshot3),
      ],
      todo: [[keep(snapshot3), stopTrace]],
      state: { phase: "saving" },
    },

    {
      name: "a choice reported while one snapshot is taken for two clicks starts at that snapshot and ends there: the second click starts where it does",
      happened: [
        opened,
        ...started,
        ...clickSettling,
        clickHeld(input2),
        reportedOn(choice),
        taken(snapshot2),
      ],
      todo: [
        [],
        [
          keep(snapshot2),
          passOn(input2),
          fromReport(choice, snapshot2, snapshot2),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a choice reported while the second click of a double click is on its way gives up on neither click: the double click ends where its second click does",
      happened: [
        opened,
        ...started,
        ...doubleReportedEarly,
        reportedOn(choice),
        passedOn(input2, 22),
        taken(snapshot3),
      ],
      todo: [
        [
          keep(snapshot3),
          waitForSettled(reported1),
          written(clickOf(2), snapshot1, snapshot3, 21),
          letThrough(input2),
        ],
      ],
      state: { phase: "recording" },
    },

    {
      name: "a choice reported while a click is on its way and another waits behind it goes between the two: it starts where the first ends, and ends where the second starts",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        clickHeld(input2),
        reportedOn(choice),
        passedOn(input1),
        taken(snapshot2),
      ],
      todo: [
        [takeSnapshot(snapshot2)],
        [keep(snapshot2), waitForSettled(reported1), takeSnapshot(snapshot3)],
      ],
      state: { phase: "recording" },
    },
    // Inputs are written in the order the person gave them (rule 11), and
    // each "after" is no later than the next "before" (rule 12), also for
    // two inputs that are not held back and are reported one after the
    // other.
    {
      name: "a choice and then typing, both reported while a click is on its way and another waits behind it, are written in that order between the two clicks (rules 11 and 12)",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        clickHeld(input2),
        reportedOn(choice),
        reportedOn(typed("m")),
        passedOn(input1),
        taken(snapshot2),
        taken(snapshot3),
      ],
      todo: [
        [takeSnapshot(snapshot2)],
        [keep(snapshot2), waitForSettled(reported1), takeSnapshot(snapshot3)],
        [
          keep(snapshot3),
          passOn(input2),
          fromReport(choice, snapshot2, snapshot3),
          fromReport(typed("m"), snapshot3, snapshot3),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a choice and then typing, both reported before their page has a snapshot, are written in that order: one snapshot is the choice's 'after' and the typing's 'before' (rules 11 and 12)",
      happened: [
        opened,
        ...started,
        reportedOn(choice),
        reportedOn(typed("m")),
        taken(snapshot1),
        taken(snapshot2),
        settled(reported2),
        taken(snapshot3),
        finish,
        gateOff,
        taken(snapshot4),
      ],
      todo: [
        [readAfter(snapshot1)],
        [],
        [
          keep(snapshot1),
          waitForSettled(reported1),
          readAfter(snapshot2),
          letThrough(null),
        ],
        [
          keep(snapshot2),
          waitForSettled(reported2),
          fromReport(choice, snapshot1, snapshot2),
        ],
        [readAfter(snapshot3)],
        [keep(snapshot3)],
        [...wrapUp, reply("applied")],
        [readAfter(snapshot4)],
        [
          keep(snapshot4),
          fromReport(typed("m"), snapshot2, snapshot3),
          stopTrace,
        ],
      ],
      state: { phase: "saving" },
    },
    {
      name: "typing whose wait for a Settled Page ends while a click's 'before' is being taken still ends at that snapshot, and takes none of its own",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedOn(typed("m")),
        clickHeld(input2),
        settled(reported1),
        taken(snapshot3),
      ],
      todo: [
        [takeSnapshot(snapshot3)],
        [],
        [
          keep(snapshot3),
          passOn(input2),
          fromReport(typed("m"), snapshot2, snapshot3),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a click whose report comes after the report of a later choice on its page is given up, whatever is held on another page",
      happened: [
        opened,
        opened2,
        ...started,
        clickOn(page1, input1),
        clickOn(page2, input2),
        takenOf(snapshot2, page2),
        passedOn(input2),
        settledOn(page2, input2),
        takenOf(snapshot3, page2),
        reportedOn(choice, page2),
        reportedOn(click, page2),
      ],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "a click that another one's report covers takes no report of its own: a second report of the double click is written nowhere",
      happened: [
        opened,
        ...started,
        ...doubleReportedEarly,
        reportedOn(clickOf(1)),
        passedOn(input2, 22),
        settled(input2),
        taken(snapshot3),
      ],
      todo: [
        [
          keep(snapshot3),
          written(clickOf(2), snapshot1, snapshot3, 21),
          letThrough(input2),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a request to start that fails when no recording is starting changes nothing",
      happened: [...stopped, failed(reportInteractions), failed(holdInputs)],
      todo: [[], []],
      state: { phase: "paused" },
    },

    // Each page has a gate of its own.
    {
      name: "a page is let through after its own click, whatever is still held on another page",
      happened: [
        opened,
        opened2,
        ...started,
        clickOn(page1, input1),
        clickOn(page2, input2),
        takenOf(snapshot2, page2),
        passedOn(input2),
        settledOn(page2, input2),
        takenOf(snapshot3, page2),
      ],
      todo: [[kept(snapshot3, page2), through(page2, input2)]],
      state: { phase: "recording" },
    },

    {
      name: "a double click reported before its second click has settled is written once that has, ending where it does",
      happened: [
        opened,
        ...started,
        ...doubleReportedEarly,
        passedOn(input2, 22),
        settled(input2),
        taken(snapshot3),
      ],
      todo: [
        [keep(snapshot2), passOn(input2)],
        [waitForSettled(input2)],
        [readAfter(snapshot3)],
        [
          keep(snapshot3),
          written(clickOf(2), snapshot1, snapshot3, 21),
          letThrough(input2),
        ],
      ],
      state: { phase: "recording" },
    },

    // The time limit of a wrap-up.
    {
      name: "when the time limit passes, a double click whose second click never settled is written with what its first click changed",
      happened: [opened, ...started, ...doubleReportedEarly, stop, timeLimit],
      todo: [
        [
          written(clickOf(2), snapshot1, snapshot2, 21),
          holdNoMore,
          stopReporting,
        ],
      ],
      state: { phase: "paused" },
    },
    {
      name: "when the time limit passes, an assertion behind a click whose report never came is written all the same",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reportedOn(visible),
        taken(snapshot3),
        stop,
        timeLimit,
      ],
      todo: [
        [
          gaveUpOnInput(20, snapshot1),
          written(visible, snapshot3, snapshot3, 10),
          stopReporting,
        ],
      ],
      state: { phase: "paused" },
    },

    // A request the browser could not carry out.
    {
      name: "a page that cannot be let through goes on holding: nothing else is asked",
      happened: [opened, ...started, failed(letThrough(null))],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "picking that cannot start is off again, and nothing is taken back: Assert visibility applies anew",
      happened: [opened, ...started, assert, failed(pick(true)), assert],
      todo: [[], [pick(true), reply("applied")]],
      state: { phase: "recording" },
    },
    {
      name: "picking that cannot be left counts as left",
      happened: [opened, ...started, failed(pick(false))],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "a click that cannot be passed on is dropped by itself: one on its way on another page goes on",
      happened: [
        opened,
        opened2,
        ...started,
        clickOn(page1, input1),
        clickOn(page2, input2),
        takenOf(snapshot1, page1),
        takenOf(snapshot2, page2),
        failed(passOn(input1)),
        passedOn(input2),
      ],
      // Its page has nothing under way any more, and is let through.
      todo: [[through(page1, input1)], [waitOn(page2, input2)]],
      state: { phase: "recording" },
    },
    {
      name: "a click told not passed on after it was told passed on is recorded all the same",
      happened: [
        opened,
        ...started,
        ...clickSettling,
        failed(passOn(input1)),
        settled(input1),
        taken(snapshot2),
        reported,
      ],
      todo: [[interaction(snapshot1, snapshot2)]],
      state: { phase: "recording" },
    },
    {
      name: "a 'before' that cannot be taken passes on its own click only",
      happened: [
        opened,
        opened2,
        ...started,
        clickOn(page1, input1),
        clickOn(page2, input2),
        failed(snap(snapshot1, page1)),
      ],
      todo: [[lostRead(snapshot3), passOn(input1)]],
      state: { phase: "recording" },
    },
    {
      name: "a 'before' that cannot be taken during a wrap-up, before its last snapshots are asked for, passes the click on",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        finish,
        failed(takeSnapshot(snapshot1)),
      ],
      todo: [[lostRead(snapshot2), passOn(input1)]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a last snapshot that cannot be taken leaves the other pages' to be waited for",
      happened: [
        opened,
        opened2,
        ...started,
        finish,
        gateOff,
        failed(snap(snapshot1, page1)),
      ],
      todo: [[]],
      state: { phase: "wrappingUp" },
    },

    // Assert visibility.
    {
      name: "Assert visibility waits while a key press is held back",
      happened: [opened, ...started, held(input1, { kind: "press" }), assert],
      todo: [[reply("applied")]],
      state: { phase: "recording" },
    },
    {
      name: "Assert visibility waits while a typed key is held back",
      happened: [opened, ...started, held(input1, { kind: "typing" }), assert],
      todo: [[reply("applied")]],
      state: { phase: "recording" },
    },
    {
      name: "Assert visibility does not wait for an input the pages never held",
      happened: [opened, ...started, reportedOn(choice), assert],
      todo: [[pick(true), reply("applied")]],
      state: { phase: "recording" },
    },
    {
      name: "Assert visibility that waited and was then asked of Playwright is taken back by a wrap-up",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        assert,
        taken(snapshot1),
        passedOn(input1),
        stop,
      ],
      todo: [
        [waitForSettled(input1), pick(true)],
        [pick(false), startTimeLimit, reply("applied")],
      ],
      state: { phase: "wrappingUp" },
    },
    {
      name: "Playwright told out of picking while paused is asked nothing",
      happened: [...stopped, picking(false)],
      todo: [[]],
      state: { phase: "paused" },
    },
    {
      name: "Playwright told out of picking while Assert visibility is off is asked nothing",
      happened: [opened, ...started, picking(false)],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "once Playwright has left picking, the pages hold inputs again and Assert visibility applies anew",
      happened: [
        opened,
        ...started,
        assert,
        picking(true),
        picking(false),
        assert,
      ],
      todo: [[pick(false)], [pick(true), reply("applied")]],
      state: { phase: "recording" },
    },

    {
      name: "an element found for a highlight once the recorder has ended is answered 'ignored'",
      happened: [
        opened,
        ...started,
        {
          kind: "command",
          command: { type: "highlight", entry: entryId("one") },
        },
        { kind: "brokeDown", reason: "It broke." },
        { kind: "located", highlight: 1, target: null },
      ],
      todo: [[{ kind: "replyKept", key: "highlight_1", result: "ignored" }]],
      state: { phase: "ended" },
    },
  ])("$name", ({ happened, todo, state }) => {
    const result = run(happened);
    expect(writes(result).slice(-todo.length)).toEqual(todo);
    expect(result.state).toMatchObject(state);
  });
});

// A snapshot that cannot be taken, as while a page goes elsewhere, for an
// input no page held: an assertion, or an input known from its report.
// Nothing is asked to be passed on that no page held, nothing behind it is
// kept waiting, and what cannot be written is a Recording Gap at its place.
describe("the lifecycle, for a snapshot that cannot be taken for an input no page held", () => {
  const reportedAs = (report: InteractionReport): Happening => ({
    kind: "interactionReported",
    page: page1,
    report,
  });
  const visible: InteractionReport = {
    type: "assertVisible",
    selector: 'internal:role=heading[name="Cart"i]',
    target: null,
    values: {},
  };
  const choice: InteractionReport = {
    type: "select",
    selector: "internal:role=combobox",
    target: null,
    values: { options: ["eggs"] },
  };
  const written = (
    report: InteractionReport,
    before: SnapshotId,
    after: SnapshotId | null,
    at: number,
    beforeFromReport = false
  ): ToDo => ({
    kind: "timeline",
    add: {
      kind: "interaction",
      interaction: {
        page: page1,
        report,
        before,
        after,
        at,
        ...(beforeFromReport ? { beforeFromReport: true } : {}),
      },
    },
  });
  /** Written from its "after" alone, as its page could not be read when it
   * was reported: the timeline lists its Change Tree as incomplete. */
  const writtenAfterOnly = (
    report: InteractionReport,
    snapshot: SnapshotId,
    at: number
  ): ToDo => ({
    kind: "timeline",
    add: {
      kind: "interaction",
      interaction: {
        page: page1,
        report,
        before: snapshot,
        after: snapshot,
        at,
        afterOnly: true,
      },
    },
  });
  /** Left out: a Recording Gap of what Playwright reported, at `at`, or
   * with no moment when none is known. */
  const leftOut = (report: InteractionReport, at?: number): ToDo => ({
    kind: "timeline",
    add: {
      kind: "gap",
      page: page1,
      ...(at === undefined ? {} : { at }),
      missed: { type: report.type, targetSelector: report.selector! },
    },
  });
  const timeLimit: Happening = { kind: "timeLimitPassed" };
  /** The first snapshot of a second page. */
  const snapshotOf2: ToDo = snapAfter(snapshot1, page2);

  it.each<{
    name: string;
    happened: Happening[];
    todo: ToDo[][];
    state: Partial<RecorderPhase>;
  }>([
    // An assertion.
    {
      name: "an assertion whose snapshot cannot be taken is written at its page's latest snapshot: nothing is passed on, and two clicks held afterwards are passed on and recorded as usual (rules 1 and 2)",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(visible),
        failed(readAfter(snapshot3)),
        clickHeld(input2),
        clickHeld(input3),
        taken(snapshot4),
        passedOn(input2, 22),
        taken(snapshot5),
        passedOn(input3, 23),
        settled(input3),
        taken(snapshot6),
        reported,
        reported,
      ],
      todo: [
        [readAfter(snapshot3)],
        [written(visible, snapshot2, snapshot2, 10)],
        [takeSnapshot(snapshot4)],
        [],
        [keep(snapshot4), passOn(input2)],
        [takeSnapshot(snapshot5)],
        [keep(snapshot5), passOn(input3)],
        [waitForSettled(input3)],
        [readAfter(snapshot6)],
        [keep(snapshot6), letThrough(input3)],
        [interaction(snapshot4, snapshot5, 22)],
        [interaction(snapshot5, snapshot6, 23)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a click held while an assertion's read is under way gives that read the time of a read a held click waits on",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(visible),
        clickHeld(input2),
      ],
      todo: [[readAfter(snapshot3)], [hurry(snapshot3)]],
      state: { phase: "recording" },
    },
    {
      name: "an assertion whose snapshot cannot be taken on a page that has none yet cannot be placed: it is left out, a person is told, and a click held afterwards goes on",
      happened: [
        opened,
        ...started,
        reportedAs(visible),
        failed(readAfter(snapshot1)),
        clickHeld(input1),
        taken(snapshot2),
      ],
      todo: [
        [readAfter(snapshot1)],
        [leftOut(visible)],
        [takeSnapshot(snapshot2)],
        [keep(snapshot2), passOn(input1)],
      ],
      state: { phase: "recording" },
    },

    // An input known from its report.
    {
      name: "a choice whose first snapshot cannot be taken is recorded with its 'after' only, and marked so; typing reported after it is still written, starting where the choice ends",
      happened: [
        opened,
        ...started,
        reportedAs(choice),
        failed(readAfter(snapshot1)),
        reportedAs(typed("m")),
        taken(snapshot2),
        settled(reported2),
        taken(snapshot3),
        finish,
        gateOff,
        taken(snapshot4),
      ],
      todo: [
        [readAfter(snapshot1)],
        [waitForSettled(reported1)],
        [readAfter(snapshot2)],
        [
          keep(snapshot2),
          waitForSettled(reported2),
          writtenAfterOnly(choice, snapshot2, 10),
          letThrough(null),
        ],
        [readAfter(snapshot3)],
        [keep(snapshot3)],
        [...wrapUp, reply("applied")],
        [readAfter(snapshot4)],
        [
          keep(snapshot4),
          written(typed("m"), snapshot2, snapshot3, 10, true),
          stopTrace,
        ],
      ],
      state: { phase: "saving" },
    },
    {
      name: "a choice whose first snapshot cannot be taken gets its one snapshot once the page is settled: it is its 'before' and its 'after'",
      happened: [
        opened,
        ...started,
        reportedAs(choice),
        failed(readAfter(snapshot1)),
        settled(reported1),
        taken(snapshot2),
        finish,
        gateOff,
        taken(snapshot3),
      ],
      todo: [
        [waitForSettled(reported1)],
        [readAfter(snapshot2)],
        [keep(snapshot2), letThrough(null)],
        [...wrapUp, reply("applied")],
        [readAfter(snapshot3)],
        [keep(snapshot3), writtenAfterOnly(choice, snapshot2, 10), stopTrace],
      ],
      state: { phase: "saving" },
    },
    {
      name: "a choice whose 'after' cannot be taken either is left out, and a person is told: nothing behind it waits for it",
      happened: [
        opened,
        ...started,
        reportedAs(choice),
        failed(takeSnapshot(snapshot1)),
        settled(reported1),
        failed(readAfter(snapshot2)),
        reportedAs(typed("m")),
      ],
      todo: [[readAfter(snapshot2)], [leftOut(choice)], [readAfter(snapshot3)]],
      state: { phase: "recording" },
    },
    {
      name: "typing that was to start at a snapshot shared with the choice before it starts at the lost read the choice ends at when that one cannot be taken: nothing is passed on",
      happened: [
        opened,
        ...started,
        ...oneClick,
        reported,
        reportedAs(choice),
        reportedAs(typed("m")),
        failed(readAfter(snapshot3)),
      ],
      todo: [
        [waitForSettled(reported1)],
        [readAfter(snapshot3)],
        [
          lostRead(snapshot4),
          waitForSettled(reported2),
          written(choice, snapshot2, snapshot4, 10, true),
        ],
      ],
      state: { phase: "recording" },
    },

    {
      name: "a choice that is left out takes nothing else with it: typing that was to start where it ends is recorded with its 'after' only",
      happened: [
        opened,
        ...started,
        reportedAs(choice),
        failed(takeSnapshot(snapshot1)),
        reportedAs(typed("m")),
        failed(readAfter(snapshot2)),
        settled(reported2),
        taken(snapshot3),
      ],
      todo: [
        [readAfter(snapshot2)],
        [waitForSettled(reported2), leftOut(choice)],
        [readAfter(snapshot3)],
        [keep(snapshot3), letThrough(null)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a choice whose first snapshot cannot be taken on a page that opened while recording, and held nothing, is recorded with its 'after' only",
      happened: [
        opened,
        ...started,
        {
          kind: "pageOpened",
          page: page2,
          url: "http://shop.test/help",
        },
        { kind: "interactionReported", page: page2, report: choice },
        failed(snapshotOf2),
      ],
      todo: [
        [snapshotOf2],
        [
          {
            kind: "browser",
            ask: {
              kind: "waitForSettled",
              page: page2,
              input: reported1,
            },
          },
        ],
      ],
      state: { phase: "recording" },
    },

    // The time limit of a wrap-up.
    {
      name: "when the time limit passes while a choice waits for its first snapshot, nothing is asked to be passed on: no page held it",
      happened: [opened, ...started, reportedAs(choice), stop, timeLimit],
      todo: [[leftOut(choice), holdNoMore, stopReporting]],
      state: { phase: "paused" },
    },
    {
      name: "when the time limit passes while an assertion waits for its snapshot, nothing is asked to be passed on",
      happened: [opened, ...started, reportedAs(visible), stop, timeLimit],
      todo: [[leftOut(visible), holdNoMore, stopReporting]],
      state: { phase: "paused" },
    },
  ])("$name", ({ happened, todo, state }) => {
    const result = run(happened);
    expect(writes(result).slice(-todo.length)).toEqual(todo);
    expect(result.state).toMatchObject(state);
  });
});

// The address of the page that is open, which the window's title names.
describe("the lifecycle, for the address of the page that is open", () => {
  const after = (happened: readonly Happening[]) =>
    openAddress(
      happened.reduce(
        (state, happening) => step(state, happening).state,
        initialState
      )
    );

  it("is none before a page opens, and the page's from when it opens, before anything is recorded", () => {
    expect(after([])).toBeNull();
    expect(after([opened])).toBe(url);
  });

  it("follows the page wherever it goes, a new hash too, recording or not", () => {
    expect(after([opened, navigated(`${url}#more`)])).toBe(`${url}#more`);
    expect(
      after([opened, ...started, navigated("http://shop.test/cart")])
    ).toBe("http://shop.test/cart");
    expect(
      after([opened, ...started, stop, gateOff, navigated(`${url}#paused`)])
    ).toBe(`${url}#paused`);
  });

  it("is the page that opened last of those still open", () => {
    const second: Happening = {
      kind: "pageOpened",
      page: page2,
      url: "http://shop.test/help",
    };
    expect(after([opened, second])).toBe("http://shop.test/help");
    expect(
      after([opened, second, { kind: "pageClosed", page: page2, pagesLeft: 1 }])
    ).toBe(url);
    expect(
      after([opened, { kind: "pageClosed", page: page1, pagesLeft: 0 }])
    ).toBeNull();
  });
});

// Typing shows while it is typed: a fill is in the window from its first
// report, its text follows every key, and the rows under it follow each
// read of its page, until the next action makes it final.
describe("the lifecycle, for a fill while it is typed", () => {
  const reportedAs = (report: InteractionReport): Happening => ({
    kind: "interactionReported",
    page: page1,
    report,
  });
  const revised = (report: InteractionReport): Happening => ({
    kind: "interactionRevised",
    page: page1,
    report,
  });
  const fill = (text: string): InteractionReport => ({
    type: "fill",
    selector: "internal:role=textbox",
    target: null,
    values: { text },
  });
  const choice: InteractionReport = {
    type: "select",
    selector: "internal:role=combobox",
    target: null,
    values: { options: ["Large"] },
  };
  /** A fill as the timeline is told it, under its key: the same while it
   * shows and when it is final. Which it is, the lifecycle's inputs say
   * (`showing`). */
  const shown = (
    report: InteractionReport,
    before: SnapshotId,
    after: SnapshotId | null,
    input = reported1
  ): ToDo => ({
    kind: "timeline",
    add: {
      kind: "interaction",
      key: `${before}:${input}`,
      interaction: {
        page: page1,
        report,
        before,
        after,
        at: 10,
        beforeFromReport: true,
      },
    },
  });
  /** A fill as the timeline is told it when it is final. */
  const final = shown;
  /** Only the text of a fill that is final. */
  const retext = (
    report: InteractionReport,
    before: SnapshotId,
    input = reported1
  ): ToDo => ({
    kind: "timeline",
    add: { kind: "text", key: `${before}:${input}`, report },
  });
  /** A click recorded: the page's latest snapshot is snapshot 2. */
  const clicked = [opened, ...started, ...oneClick, reported];
  const timeLimit: Happening = { kind: "timeLimitPassed" };

  it.each<{
    name: string;
    happened: Happening[];
    todo: ToDo[][];
    state: Partial<RecorderPhase>;
    /** The fills that show and can still change at the end, by key. */
    showing?: string[];
  }>([
    {
      name: "a fill shows as soon as Playwright reports it, before the page is read: its text, and no changes yet (rules 1 and 3)",
      happened: [...clicked, reportedAs(fill("m"))],
      todo: [[waitForSettled(reported1), shown(fill("m"), snapshot2, null)]],
      state: { phase: "recording" },
      showing: ["snapshot_2:reported_1"],
    },
    {
      name: "a fill waits to show for one read when the page was not read since Record (rule 3)",
      happened: [opened, ...started, reportedAs(fill("m")), taken(snapshot1)],
      todo: [
        [readAfter(snapshot1)],
        [
          keep(snapshot1),
          waitForSettled(reported1),
          shown(fill("m"), snapshot1, null),
          letThrough(null),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a fill never shows before the entry above it: one typed while the click before it still settles shows with that click's 'after' (rule 3)",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        passedOn(input1),
        reported,
        reportedAs(fill("m")),
        settled(input1),
        taken(snapshot2),
      ],
      todo: [
        [],
        [],
        [readAfter(snapshot2)],
        [
          keep(snapshot2),
          waitForSettled(reported1),
          interaction(snapshot1, snapshot2),
          shown(fill("m"), snapshot2, null),
          letThrough(input1),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a fill's text follows every key at once (rule 1)",
      happened: [...clicked, reportedAs(fill("m")), revised(fill("mi"))],
      todo: [[shown(fill("mi"), snapshot2, null)]],
      state: { phase: "recording" },
    },
    {
      name: "the rows under a fill follow each read of its page, and its text can be ahead of them (rule 2)",
      happened: [
        ...clicked,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        revised(fill("mi")),
        settled(reported1),
        taken(snapshot4),
      ],
      todo: [
        [readAfter(snapshot3)],
        [keep(snapshot3), shown(fill("m"), snapshot2, snapshot3)],
        [waitForSettled(reported1), shown(fill("mi"), snapshot2, snapshot3)],
        [readAfter(snapshot4)],
        [keep(snapshot4), shown(fill("mi"), snapshot2, snapshot4)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "the next action makes a fill final: its place and rows stay, and a revision after it sets only its text (rule 5)",
      happened: [
        ...clicked,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        clickHeld(input2),
        revised(fill("mi")),
        taken(snapshot4),
      ],
      todo: [
        [takeSnapshot(snapshot4), final(fill("m"), snapshot2, snapshot3)],
        [retext(fill("mi"), snapshot2)],
        [keep(snapshot4), passOn(input2)],
      ],
      state: { phase: "recording" },
      showing: [],
    },
    {
      name: "typing in a field while the page writes the text into its address at each key stays one fill, with its whole text: the page stays at its document",
      happened: [
        ...clicked,
        reportedAs(fill("m")),
        navigated(`${url}?q=m`),
        revised(fill("mi")),
        navigated(`${url}?q=mi`),
        revised(fill("mil")),
      ],
      todo: [[shown(fill("mil"), snapshot2, null)]],
      state: { phase: "recording" },
    },
    {
      name: "a late key still sets a final fill's text after the page changed only its address's query: it stays at its document (rule 5)",
      happened: [
        ...clicked,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        clickHeld(input2),
        navigated(`${url}?q=m`),
        revised(fill("mi")),
      ],
      todo: [[retext(fill("mi"), snapshot2)]],
      state: { phase: "recording" },
    },
    {
      name: "typing Playwright reports as a revision of a final fill once the page went to another address is a fill of its own there: it waits for a read of the new document",
      happened: [
        ...clicked,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        clickHeld(input2),
        navigated("http://shop.test/cart"),
        revised(fill("x")),
      ],
      todo: [[readAfter(snapshot5)]],
      state: { phase: "recording" },
    },
    {
      name: "typing Playwright reports as a revision of a fill still open once the page went to another address is a fill of its own there, not the open fill's",
      happened: [
        ...clicked,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        navigated("http://shop.test/cart"),
        revised(fill("x")),
        {
          kind: "snapshotTaken",
          snapshot: { ...snapshot(snapshot4), url: "http://shop.test/cart" },
          endedAt: 10,
        },
      ],
      todo: [
        // The open fill is final with its own text; the new one waits for a
        // read of the new document.
        [readAfter(snapshot4), final(fill("m"), snapshot2, snapshot3)],
        [
          {
            kind: "timeline",
            add: {
              kind: "snapshot",
              snapshot: {
                ...snapshot(snapshot4),
                url: "http://shop.test/cart",
              },
            },
          },
          waitForSettled(reported2),
          shown(fill("x"), snapshot4, null, reported2),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a revision of another kind after a fill is final sets no text of the fill's (rule 5)",
      happened: [
        ...clicked,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        clickHeld(input2),
        revised(choice),
      ],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "a revision after a newer report is dropped: it is not the fill's (rule 5)",
      happened: [
        ...clicked,
        reportedAs(fill("m")),
        settled(reported1),
        taken(snapshot3),
        clickHeld(input2),
        taken(snapshot4),
        passedOn(input2),
        reported,
        revised(fill("mi")),
      ],
      todo: [[]],
      state: { phase: "recording" },
    },
    {
      name: "Stop keeps a fill's last text: its rows catch up with it before Paused shows (rule 6)",
      happened: [
        ...clicked,
        reportedAs(fill("m")),
        revised(fill("mi")),
        stop,
        settled(reported1),
        taken(snapshot3),
        gateOff,
        taken(snapshot4),
        reportingOff,
      ],
      todo: [
        [startTimeLimit, reply("applied")],
        [readAfter(snapshot3)],
        [keep(snapshot3), holdNoMore, shown(fill("mi"), snapshot2, snapshot3)],
        [readAfter(snapshot4)],
        [keep(snapshot4), stopReporting],
        [final(fill("mi"), snapshot2, snapshot3)],
      ],
      state: { phase: "paused" },
    },
    {
      name: "a fill that showed ends at a lost read when the wrap-up's time limit passes before its read: it is kept, without its Change Tree (rule 7)",
      happened: [...clicked, reportedAs(fill("m")), stop, timeLimit],
      todo: [
        [
          lostRead(snapshot3),
          {
            kind: "timeline",
            add: {
              kind: "interaction",
              key: "snapshot_2:reported_1",
              interaction: {
                page: page1,
                report: fill("m"),
                before: snapshot2,
                after: snapshot3,
                at: 10,
                beforeFromReport: true,
              },
            },
          },
          holdNoMore,
          stopReporting,
        ],
      ],
      state: { phase: "paused" },
    },
    {
      name: "a choice shows once, when it is reported (rule 9)",
      happened: [...clicked, reportedAs(choice), settled(reported1)],
      todo: [
        [waitForSettled(reported1), shown(choice, snapshot2, null)],
        [readAfter(snapshot3)],
      ],
      state: { phase: "recording" },
    },
    {
      name: "bug 7: after Stop, a key the page held that reached it keeps the pages holding until its page settles, so its typing's report comes first and a click right after it is held with a 'before' of its own",
      happened: [
        opened,
        ...started,
        {
          kind: "inputHeld",
          input: input1,
          page: page1,
          held: { kind: "typing" },
        },
        stop,
        taken(snapshot1),
        passedOn(input1),
        reportedAs(fill("a")),
        clickHeld(input2),
        taken(snapshot2),
      ],
      todo: [
        [startTimeLimit, reply("applied")],
        [keep(snapshot1), passOn(input1)],
        // Not yet "hold no more": its typing is not reported yet.
        [waitForSettled(input1)],
        [waitForSettled(reported1), shown(fill("a"), snapshot1, null)],
        [takeSnapshot(snapshot2)],
        [
          keep(snapshot2),
          passOn(input2),
          final(fill("a"), snapshot1, snapshot2),
        ],
      ],
      state: { phase: "wrappingUp" },
    },
    {
      name: "bug 6: typing more into a field after Continue, which Playwright revises into the fill before the pause, is a fill of its own",
      happened: [
        ...clicked,
        reportedAs(fill("ab")),
        settled(reported1),
        taken(snapshot3),
        stop,
        gateOff,
        taken(snapshot4),
        reportingOff,
        resume,
        reporting,
        holding,
        taken(snapshot5),
        revised(fill("abcd")),
      ],
      todo: [[waitForSettled(reported1), shown(fill("abcd"), snapshot5, null)]],
      state: { phase: "recording" },
    },
  ])("$name", ({ happened, todo, state, showing }) => {
    const result = run(happened);
    expect(result.todo.slice(-todo.length)).toEqual(todo);
    expect(result.state).toMatchObject(state);
    if (showing) expect([...result.showing.at(-1)!]).toEqual(showing);
  });
});

// Middle clicks are held and recorded as clicks are; a report is the held
// click's only when it is of the same button.
describe("the lifecycle, for a middle click", () => {
  const middleHeld = (input: InputId): Happening => ({
    kind: "inputHeld",
    input,
    page: page1,
    held: { kind: "click", count: 1, button: "middle" },
  });
  const report = (button: string): Happening => ({
    kind: "interactionReported",
    page: page1,
    report: { ...click, values: { button, clickCount: 1 } },
  });
  /** The Interactions written, each with the button of its report. */
  const writtenButtons = (todo: readonly (readonly ToDo[])[]) =>
    todo.flat().flatMap((item) =>
      item.kind === "timeline" && item.add.kind === "interaction"
        ? [
            {
              button: item.add.interaction.report.values["button"],
              before: item.add.interaction.before,
              after: item.add.interaction.after,
            },
          ]
        : []
    );

  it("records a middle click held behind a click, in order, each with its own report (M2)", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      middleHeld(input2),
      taken(snapshot2),
      passedOn(input2),
      report("left"),
      report("middle"),
      settled(input2),
      taken(snapshot3),
    ]);

    expect(writtenButtons(todo)).toEqual([
      { button: "left", before: snapshot1, after: snapshot2 },
      { button: "middle", before: snapshot2, after: snapshot3 },
    ]);
  });

  it("never gives a middle click's report to a held click of another button that still waits for its own (M1)", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      // A middle click no page held, as on an element the gate leaves alone.
      report("middle"),
      report("left"),
      settled(input1),
      taken(snapshot2),
    ]);

    expect(writtenButtons(todo)).toEqual([
      { button: "left", before: snapshot1, after: snapshot2 },
    ]);
  });

  // Playwright reports a middle click on a checkbox or a radio as the
  // check or uncheck it did not make, with no button.
  const toggled = (type: "check" | "uncheck"): Happening => ({
    kind: "interactionReported",
    page: page1,
    report: {
      type,
      selector: "internal:role=checkbox",
      target: null,
      values: {},
    },
  });
  const steps = (todo: readonly (readonly ToDo[])[]) =>
    todo.flat().flatMap((item) =>
      item.kind === "timeline" && item.add.kind === "interaction"
        ? [
            {
              type: item.add.interaction.report.type,
              button: item.add.interaction.report.values["button"],
            },
          ]
        : []
    );

  it("records a middle click on a checkbox as a middle click, from the uncheck Playwright reports for it, and Stop waits for nothing more", () => {
    const { todo, state } = run([
      opened,
      ...started,
      middleHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      toggled("uncheck"),
      settled(input1),
      taken(snapshot2),
      stop,
      gateOff,
      taken(snapshot3),
      reportingOff,
    ]);

    expect(steps(todo)).toEqual([{ type: "click", button: "middle" }]);
    expect(state).toEqual({ phase: "paused" });
  });

  it("holds up no later click behind a middle click on a checkbox", () => {
    const { todo } = run([
      opened,
      ...started,
      middleHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      toggled("check"),
      clickHeld(input2),
      taken(snapshot2),
      passedOn(input2),
      report("left"),
      settled(input2),
      taken(snapshot3),
    ]);

    expect(steps(todo)).toEqual([
      { type: "click", button: "middle" },
      { type: "click", button: "left" },
    ]);
  });

  it("never gives the check a middle click on a checkbox is reported by to a later click", () => {
    // The page is read quickly after the middle click; Playwright's report
    // of it comes once the next click is on its way.
    const { todo } = run([
      opened,
      ...started,
      middleHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      clickHeld(input2),
      taken(snapshot2),
      passedOn(input2),
      toggled("check"),
      report("left"),
      settled(input2),
      taken(snapshot3),
    ]);

    expect(steps(todo)).toEqual([
      { type: "click", button: "middle" },
      { type: "click", button: "left" },
    ]);
  });

  it("never gives a check to a right click", () => {
    const { todo } = run([
      opened,
      ...started,
      {
        kind: "inputHeld",
        input: input1,
        page: page1,
        held: { kind: "click", count: 1, button: "right" },
      },
      taken(snapshot1),
      passedOn(input1),
      toggled("check"),
      report("right"),
      settled(input1),
      taken(snapshot2),
      middleHeld(input2),
    ]);

    expect(steps(todo)).toEqual([{ type: "click", button: "right" }]);
  });

  it("still records a left click on a checkbox as the check Playwright reports", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      toggled("check"),
      settled(input1),
      taken(snapshot2),
      middleHeld(input2),
    ]);

    expect(steps(todo)).toEqual([{ type: "check", button: undefined }]);
  });
});

// Issue #1525: a read a held input waits on runs out of its time. The page's
// last read is a start only while nothing reached the page or was reported
// on it since; otherwise the input starts at a lost read (rule 12).
// Shared by the tests of reads that run out.
const typingHeld = (input: InputId): Happening => ({
  kind: "inputHeld",
  input,
  page: page1,
  held: { kind: "typing" },
});
const typedIn = (report: InteractionReport): Happening => ({
  kind: "interactionReported",
  page: page1,
  report,
});
const fillReport: InteractionReport = {
  type: "fill",
  selector: "internal:role=textbox",
  target: null,
  values: { text: "a" },
};

describe("the lifecycle, for a read that runs out of its time", () => {
  it("starts a click at a lost read, not at the read before typing reported on its page, and ends the typing there (rule 12)", () => {
    const { todo } = run([
      opened,
      ...started,
      ...oneClick,
      reported,
      typedIn(fillReport),
      settled(reported1),
      clickHeld(input2),
      failed(takeSnapshot(snapshot4)),
    ]);

    expect(todo.at(-3)).toEqual([readAfter(snapshot3)]);
    expect(todo.at(-2)).toEqual([takeSnapshot(snapshot4)]);
    expect(todo.at(-1)).toContainEqual(passOn(input2));
    const last = writes(
      run([
        opened,
        ...started,
        ...oneClick,
        reported,
        typedIn(fillReport),
        settled(reported1),
        clickHeld(input2),
        failed(takeSnapshot(snapshot4)),
        passedOn(input2, 22),
        settled(input2),
        taken(snapshot6),
        reported,
        finish,
      ])
    ).flat();
    // The typing ends where the click starts: a read neither has.
    expect(last).toContainEqual(lostRead(snapshot5));
    expect(last).toContainEqual({
      kind: "timeline",
      add: {
        kind: "interaction",
        interaction: {
          page: page1,
          report: fillReport,
          before: snapshot2,
          after: snapshot5,
          at: 10,
          beforeFromReport: true,
        },
      },
    });
    expect(last).toContainEqual(interaction(snapshot5, snapshot6, 22));
  });

  it("starts a click whose read runs out at the lost 'after' of the click before, never at the read before that click", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      settled(input1),
      reported,
      failed(readAfter(snapshot2)),
      clickHeld(input2),
      failed(takeSnapshot(snapshot4)),
      passedOn(input2, 22),
      settled(input2),
      taken(snapshot5),
      reported,
    ]);

    expect(todo.at(-7)).toEqual([
      lostRead(snapshot3),
      interaction(snapshot1, snapshot3),
      letThrough(input1),
    ]);
    expect(todo.at(-1)).toEqual([
      fromLastRead(interaction(snapshot3, snapshot5, 22)),
    ]);
  });

  it("gives typing whose first key's read runs out a lost start: the fill starts there, not at a read after its first key (rule F7)", () => {
    const todo = writes(
      run([
        opened,
        ...started,
        typingHeld(input1),
        failed(takeSnapshot(snapshot1)),
        passedOn(input1),
        typedIn(fillReport),
      ])
    );

    expect(todo.at(-3)).toEqual([lostRead(snapshot2), passOn(input1)]);
    expect(todo.at(-2)).toEqual([letThrough(input1)]);
    expect(todo.at(-1)).toEqual([waitForSettled(reported1)]);
  });
});

// Review of #1540: what a read that runs out leaves, and in which order.
describe("the lifecycle, for a read that runs out, in either order", () => {
  const takenAt = (id: SnapshotId, at: number): Happening => ({
    kind: "snapshotTaken",
    snapshot: { ...snapshot(id), at },
    endedAt: at,
  });
  const cart = "http://shop.test/cart";

  it("tells the lost read of a click in the document the page was at when the read was given up, also when the click then leads elsewhere before its pass-on is told", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      failed(takeSnapshot(snapshot1)),
      navigated(cart),
      passedOn(input1),
    ]);

    expect(todo.at(-3)).toEqual([lostRead(snapshot2, url), passOn(input1)]);
    expect(todo.at(-1)).not.toContainEqual(
      expect.objectContaining({
        add: expect.objectContaining({ kind: "unread" }),
      })
    );
  });

  it("ends a click and the click after it, which shared the read that ran out, at one lost read", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      reported,
      clickHeld(input2),
      failed(takeSnapshot(snapshot2)),
      passedOn(input2, 22),
    ]);

    expect(todo.at(-2)).toEqual([
      lostRead(snapshot3),
      passOn(input2),
      interaction(snapshot1, snapshot3),
    ]);
    expect(todo.at(-1)).toEqual([waitForSettled(input2)]);
  });

  it("gives an older read that comes late to no later click as its start: the page's latest stays the newer one (rule 12)", () => {
    const writes2 = writes(
      run([
        ...stopped,
        resume,
        reporting,
        holding,
        clickHeld(input1),
        takenAt(snapshot3, 30),
        passedOn(input1, 31),
        settled(input1),
        reported,
        failed(readAfter(snapshot4)),
        takenAt(snapshot2, 25),
        clickHeld(input2),
        failed(takeSnapshot(snapshot6)),
        passedOn(input2, 40),
        settled(input2),
        takenAt(snapshot7, 41),
        reported,
      ])
    ).flat();

    expect(writes2).toContainEqual(
      fromLastRead(interaction(snapshot5, snapshot7, 40))
    );
  });

  it("keeps a fill reported before its held key reached the page waiting for that key's lost start (rule F7)", () => {
    const { todo } = run([
      opened,
      ...started,
      typingHeld(input1),
      failed(takeSnapshot(snapshot1)),
      typedIn(fillReport),
      passedOn(input1),
    ]);

    expect(todo.at(-3)).toEqual([lostRead(snapshot2), passOn(input1)]);
    expect(todo.at(-2)).toEqual([]);
    // It starts at the lost read, at the moment its first key reached the
    // page.
    expect(todo.at(-1)).toEqual(
      expect.arrayContaining([
        waitForSettled(reported1),
        {
          kind: "timeline",
          add: {
            kind: "interaction",
            key: "snapshot_2:reported_1",
            interaction: {
              page: page1,
              report: fillReport,
              before: snapshot2,
              after: null,
              at: 20,
              beforeFromReport: true,
            },
          },
        },
      ])
    );
  });

  it("waits no more for a read after Continue once it is in", () => {
    let state = initialState;
    for (const happening of [
      ...stopped,
      resume,
      traceStarted,
      reporting,
      holding,
      taken(snapshot2),
    ])
      state = step(state, happening).state;
    expect(
      awaitsAnswer(state, {
        kind: "takeSnapshot",
        snapshot: snapshot2,
        page: page1,
      })
    ).toBe(false);
  });
});

const resumesAtRead = (id: SnapshotId): ToDo => ({
  kind: "timeline",
  add: { kind: "snapshot", snapshot: snapshot(id), resumes: true },
});

// Review of #1540, change analysis: each rule of the reads that run out,
// on paths the rows above leave alone.
describe("the lifecycle, for what a read that runs out decides", () => {
  const url2 = "http://shop.test/help";
  const opened2: Happening = { kind: "pageOpened", page: page2, url: url2 };
  const heldOn = (
    page: PageId,
    input: InputId,
    held?: HeldInput
  ): Happening => ({
    kind: "inputHeld",
    input,
    page,
    ...(held ? { held } : {}),
  });
  const reportedAs = (report: InteractionReport): Happening => ({
    kind: "interactionReported",
    page: page1,
    report,
  });
  const revisedAs = (report: InteractionReport): Happening => ({
    kind: "interactionRevised",
    page: page1,
    report,
  });
  const fillOf = (text: string): InteractionReport => ({
    type: "fill",
    selector: "internal:role=textbox",
    target: null,
    values: { text },
  });
  const typing: HeldInput = { kind: "typing" };
  const after = (happened: readonly Happening[]) => {
    let state = initialState;
    for (const happening of happened) state = step(state, happening).state;
    return state;
  };
  const readAsk = (id: SnapshotId, page = page1) =>
    ({ kind: "takeSnapshot", snapshot: id, page }) as const;

  it("waits for no read while paused", () => {
    expect(awaitsAnswer(after(stopped), readAsk(snapshot1))).toBe(false);
  });

  it("waits for the read Continue asked of each page, not only of the first", () => {
    const state = after([
      opened,
      opened2,
      ...started,
      { kind: "command", command: { type: "stop" } },
      gateOff,
      takenOf(snapshot1, page1),
      takenOf(snapshot2, page2),
      { kind: "reportingInteractions", on: false },
      { kind: "command", command: { type: "continue" } },
      traceStarted,
      reporting,
      holding,
    ]);
    expect(awaitsAnswer(state, readAsk(snapshot3))).toBe(true);
    expect(awaitsAnswer(state, readAsk(snapshot4, page2))).toBe(true);
  });

  it("waits for the last read of each page in a wrap-up, not only of one", () => {
    const state = after([opened, opened2, ...started, finish, gateOff]);
    expect(awaitsAnswer(state, readAsk(snapshot1))).toBe(true);
    expect(awaitsAnswer(state, readAsk(snapshot2, page2))).toBe(true);
    expect(awaitsAnswer(state, readAsk(snapshot9))).toBe(false);
  });

  it("gives the read after a click the longer time while a click held on another page waits", () => {
    const { todo } = run([
      opened,
      opened2,
      ...started,
      heldOn(page2, input9),
      heldOn(page2, input3),
      heldOn(page1, input1),
      takenOf(snapshot2, page1),
      passedOn(input1),
      settled(input1),
    ]);
    expect(todo.at(-1)).toEqual([snap(snapshot3, page1, READ_LIMIT_MS)]);
  });

  it("gives no time to a read that is not asked yet: a click held while the one before is on its way", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      clickHeld(input2),
    ]);
    expect(todo.at(-1)).toEqual([]);
  });

  it("starts a click at a lost read when typing was revised on its page since its last read", () => {
    const { todo } = run([
      opened,
      ...started,
      ...oneClick,
      reported,
      reportedAs(fillOf("a")),
      settled(reported1),
      taken(snapshot3),
      clickHeld(input2),
      revisedAs(fillOf("ab")),
      failed(takeSnapshot(snapshot4)),
    ]);
    expect(todo.at(-1)).toEqual(
      expect.arrayContaining([lostRead(snapshot5), passOn(input2)])
    );
  });

  it("tells no lost read for a held key whose page has a read by the time its own read runs out", () => {
    const { todo } = run([
      opened,
      ...started,
      heldOn(page1, input1, typing),
      reportedAs({ ...fillOf("a"), type: "select" }),
      taken(snapshot2),
      revisedAs({ ...fillOf("a"), type: "select" }),
      failed(takeSnapshot(snapshot1)),
    ]);
    expect(todo.at(-1)).toEqual([passOn(input1)]);
  });

  it("ends nothing else at the read of a held key that runs out once its page has a read: what waits for its own read goes on waiting", () => {
    const { todo, state } = run([
      opened,
      ...started,
      heldOn(page1, input1, typing),
      reportedAs(fillOf("a")),
      taken(snapshot2),
      settled(reported1),
      failed(takeSnapshot(snapshot1)),
    ]);
    expect(todo.at(-2)).toEqual([readAfter(snapshot3)]);
    expect(todo.at(-1)).toEqual([passOn(input1)]);
    expect(state.phase).toBe("recording");
  });

  it("ends only the step under way at a lost read: a click held behind the one whose read ran out keeps waiting for its own", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      clickHeld(input2),
      failed(takeSnapshot(snapshot1)),
      passedOn(input1),
    ]);
    expect(todo.at(-2)).toEqual([lostRead(snapshot2), passOn(input1)]);
    expect(todo.at(-1)).toEqual([takeSnapshot(snapshot3)]);
  });

  const fillShown = (before: SnapshotId, at: number): ToDo => ({
    kind: "timeline",
    add: {
      kind: "interaction",
      key: `${before}:reported_1`,
      interaction: {
        page: page1,
        report: fillOf("a"),
        before,
        after: null,
        at,
        beforeFromReport: true,
      },
    },
  });

  it("times typing that starts at a click's lost 'after' by the moment that click reached the page, not by a later key's", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      failed(takeSnapshot(snapshot1)),
      passedOn(input1, 20),
      settled(input1),
      reported,
      failed(readAfter(snapshot3)),
      heldOn(page1, input2, typing),
      passedOn(input2, 30),
      reportedAs(fillOf("a")),
    ]);
    expect(todo.at(-1)).toContainEqual(fillShown(snapshot4, 20));
  });

  it("starts typing reported while a key is on its way at a lost 'after' at once, at the moment the click before reached the page", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1, 20),
      settled(input1),
      reported,
      failed(readAfter(snapshot2)),
      heldOn(page1, input2, typing),
      reportedAs(fillOf("a")),
    ]);
    expect(todo.at(-2)).toEqual([passOn(input2)]);
    expect(todo.at(-1)).toEqual([fillShown(snapshot3, 20)]);
  });

  it("starts a click at a lost read once a key reached its page after the page's last read", () => {
    const { todo } = run([
      opened,
      ...started,
      ...oneClick,
      reported,
      heldOn(page1, input2, typing),
      passedOn(input2),
      clickHeld(input3),
      failed(takeSnapshot(snapshot3)),
    ]);
    expect(todo.at(-1)).toEqual([lostRead(snapshot4), passOn(input3)]);
  });

  it("ends no step of another page at a lost read: a click there goes on waiting for its own 'after'", () => {
    const settledOn2: Happening = {
      kind: "pageSettled",
      page: page2,
      input: input2,
    };
    const { todo } = run([
      opened,
      opened2,
      ...started,
      heldOn(page2, input2),
      takenOf(snapshot1, page2),
      passedOn(input2),
      { kind: "interactionReported", page: page2, report: click },
      settledOn2,
      heldOn(page1, input1),
      failed(snap(snapshot3, page1, HELD_READ_LIMIT_MS)),
      takenOf(snapshot2, page2),
    ]);
    expect(todo.at(-1)).toContainEqual({
      kind: "timeline",
      add: {
        kind: "interaction",
        interaction: {
          page: page2,
          report: click,
          before: snapshot1,
          after: snapshot2,
          at: 20,
        },
      },
    });
  });

  it("tells the lost read of the page whose read ran out, in that page's document", () => {
    const { todo } = run([
      opened,
      opened2,
      ...started,
      heldOn(page2, input2),
      failed(snap(snapshot1, page2, HELD_READ_LIMIT_MS)),
    ]);
    expect(todo.at(-1)).toContainEqual({
      kind: "timeline",
      add: {
        kind: "unread",
        snapshot: { id: snapshot2, page: page2, url: url2 },
      },
    });
  });

  it("keeps the last read of a page that opened while recording, which had no gate yet", () => {
    const { todo } = run([
      opened,
      ...started,
      opened2,
      finish,
      gateOff,
      takenOf(snapshot2, page2),
    ]);
    expect(todo.at(-1)).toContainEqual({
      kind: "timeline",
      add: {
        kind: "snapshot",
        snapshot: { ...snapshot(snapshot2), page: page2, url: url2 },
      },
    });
  });

  it("keeps waiting for the read Continue asked for when a click's own read runs out", () => {
    const { todo } = run([
      ...stopped,
      resume,
      reporting,
      holding,
      clickHeld(input1),
      failed(takeSnapshot(snapshot3)),
      taken(snapshot2),
    ]);
    expect(todo.at(-1)).toContainEqual(resumesAtRead(snapshot2));
  });
});

// Issue #1533: a click the browser gave to another element than the one
// under the pointer is not held, since sent on again it would reach that
// one. The page tells of it like a held click, with the time it reached the
// page.
describe("the lifecycle, for a click that reached its page untouched", () => {
  /** Pressed at `pressedAt`, when the press was heard, and released at
   * `reachedAt`. */
  const untouched = (
    input: InputId,
    reachedAt = 15,
    pressedAt: number | null = reachedAt
  ): Happening => ({
    kind: "inputHeld",
    input,
    page: page1,
    held: {
      kind: "click",
      count: 1,
      reachedAt,
      ...(pressedAt === null ? {} : { pressedAt }),
    },
  });
  const reportOf = (selector: string, of?: InputId): Happening => ({
    kind: "interactionReported",
    page: page1,
    report: { ...click, selector },
    ...(of ? { of } : {}),
  });
  /** The Interactions written, each with its report's selector. */
  const written = (todo: readonly (readonly ToDo[])[]) =>
    todo.flat().flatMap((item) =>
      item.kind === "timeline" && item.add.kind === "interaction"
        ? [
            {
              selector: item.add.interaction.report.selector,
              before: item.add.interaction.before,
              after: item.add.interaction.after,
              at: item.add.interaction.at,
            },
          ]
        : []
    );
  /** A click recorded from start to end: the page has a snapshot. */
  const afterOneClick = [opened, ...started, ...oneClick, reported];

  it("starts from the page's latest snapshot, since one taken now would show what the click did, and is never passed on", () => {
    const { todo } = run([
      ...afterOneClick,
      untouched(input2),
      settled(input2),
      taken(snapshot3),
      reportOf("body"),
    ]);

    expect(todo.slice(-4)).toEqual([
      [waitForSettled(input2)],
      // No input waits for it: the click is at its page already.
      [readAfter(snapshot3)],
      [keep(snapshot3), letThrough(input2)],
      [
        {
          kind: "timeline",
          add: {
            kind: "interaction",
            interaction: {
              page: page1,
              report: { ...click, selector: "body" },
              before: snapshot2,
              after: snapshot3,
              at: 15,
              // That snapshot was read before its press.
              startsBeforeItsPress: true,
            },
          },
        },
      ],
    ]);
  });

  // Issue #1537: which read came before the press is told by when the read
  // ended and when the press was heard, not by the order of their messages.
  it("takes the latest snapshot for one read after its press when that read ended after the press was heard, as one that ends while the button is down", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      settled(input1),
      taken(snapshot2, 20),
      reported,
      untouched(input2, 15),
      settled(input2),
      taken(snapshot3, 30),
      reportOf("body"),
    ]);

    expect(lastWritten(todo)).toEqual({
      page: page1,
      report: { ...click, selector: "body" },
      before: snapshot2,
      after: snapshot3,
      at: 15,
    });
  });

  it("takes a snapshot heard after the click for one read before its press when it ended before the press was heard", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      settled(input1),
      untouched(input2, 15),
      taken(snapshot2, 12),
      reported,
      settled(input2),
      taken(snapshot3, 30),
      reportOf("body"),
    ]);

    expect(lastWritten(todo)).toEqual({
      page: page1,
      report: { ...click, selector: "body" },
      before: snapshot2,
      after: snapshot3,
      at: 15,
      startsBeforeItsPress: true,
    });
  });

  it("takes a read that ended at the very moment the press was heard for no read before the press: it may show what the press did", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      settled(input1),
      taken(snapshot2, 15),
      reported,
      untouched(input2, 15),
      settled(input2),
      taken(snapshot3, 30),
      reportOf("body"),
    ]);

    expect(lastWritten(todo)).toEqual({
      page: page1,
      report: { ...click, selector: "body" },
      before: snapshot2,
      after: snapshot3,
      at: 15,
    });
  });

  it("is ordered by when it reached the page, and its start by when it was pressed: a click held before it that reached the page in between gets no report", () => {
    const { todo, state } = run([
      ...afterOneClick,
      clickHeld(input2),
      taken(snapshot3),
      passedOn(input2, 20),
      settled(input2),
      // Ended after the press was heard: no read from before it.
      taken(snapshot4, 22),
      // Pressed at 15, in another document, as that click was held;
      // released at 25.
      untouched(input3, 25, 15),
      reportOf("body", input3),
      settled(input3),
      taken(snapshot5),
    ]);

    // That click reached the page before this one, at 20, and its report
    // would have come first: it has none, and holds nothing back.
    expect(written(todo).map(({ selector }) => selector)).toEqual([
      click.selector,
      "body",
    ]);
    expect(lastWritten(todo)).toEqual({
      page: page1,
      report: { ...click, selector: "body" },
      before: snapshot4,
      after: snapshot5,
      at: 25,
    });
    expect(state).toMatchObject({ phase: "recording" });
  });

  it("takes no read for one before its press when its press was not heard, though the read ended before the click came", () => {
    const { todo } = run([
      ...afterOneClick,
      untouched(input2, 15, null),
      settled(input2),
      taken(snapshot3),
      reportOf("body"),
    ]);

    expect(lastWritten(todo)).toEqual({
      page: page1,
      report: { ...click, selector: "body" },
      before: snapshot2,
      after: snapshot3,
      at: 15,
    });
  });

  it("takes a snapshot of its own while typing before it is still open: the typing ends there, with all it changed", () => {
    const fill: InteractionReport = {
      type: "fill",
      selector: "internal:role=textbox",
      target: null,
      values: { text: "a" },
    };
    const { todo } = run([
      ...afterOneClick,
      { kind: "interactionReported", page: page1, report: fill },
      untouched(input2),
      taken(snapshot3),
    ]);

    expect(todo.slice(-2)).toEqual([
      [readAfter(snapshot3)],
      expect.arrayContaining([keep(snapshot3), waitForSettled(input2)]),
    ]);
    expect(written(todo).at(-1)).toEqual({
      selector: fill.selector,
      before: snapshot2,
      after: snapshot3,
      at: 10,
    });
  });

  it("lets go of one whose page closed before its own snapshot was taken, once its report comes: it is not recorded, and Finish waits for nothing of it", () => {
    const help = "http://shop.test/help";
    const { todo, state } = run([
      opened,
      { kind: "pageOpened", page: page2, url: help },
      ...started,
      untouched(input1),
      reportOf("body"),
      { kind: "pageClosed", page: page1, pagesLeft: 1 },
      finish,
      gateOff,
      {
        kind: "snapshotTaken",
        snapshot: { ...snapshot(snapshot2), page: page2, url: help },
        endedAt: 30,
      },
      reportingOff,
    ]);

    expect(written(todo)).toEqual([]);
    expect(state).toEqual({ phase: "saving" });
  });

  it("takes a snapshot to start from when its page has none, and is not passed on then either", () => {
    const { todo } = run([
      opened,
      ...started,
      untouched(input1),
      taken(snapshot1),
    ]);

    expect(todo.slice(-2)).toEqual([
      [readAfter(snapshot1)],
      [keep(snapshot1), waitForSettled(input1)],
    ]);
  });

  it("takes the report that comes while it waits for its snapshot: the click is at its page already", () => {
    const { todo } = run([
      opened,
      ...started,
      untouched(input1),
      reportOf("body"),
      taken(snapshot1),
      settled(input1),
      taken(snapshot2),
    ]);

    expect(todo.at(-1)).toEqual([
      keep(snapshot2),
      // Its own snapshot was read after its press, as a held click's is.
      {
        kind: "timeline",
        add: {
          kind: "interaction",
          interaction: {
            page: page1,
            report: { ...click, selector: "body" },
            before: snapshot1,
            after: snapshot2,
            at: 15,
          },
        },
      },
      letThrough(input1),
    ]);
  });

  it("keeps its place before a click held after it: each gets its own report, and one snapshot is between them", () => {
    const { todo } = run([
      ...afterOneClick,
      untouched(input2),
      clickHeld(input3),
      taken(snapshot3),
      passedOn(input3, 30),
      reportOf("body"),
      reportOf("option"),
      settled(input3),
      taken(snapshot4),
    ]);

    expect(written(todo)).toEqual([
      { selector: click.selector, before: snapshot1, after: snapshot2, at: 20 },
      { selector: "body", before: snapshot2, after: snapshot3, at: 15 },
      { selector: "option", before: snapshot3, after: snapshot4, at: 30 },
    ]);
  });

  it("starts where the click before it ends when it came while that one's snapshot was being taken, which ended after its press: a snapshot read after its press, as a held click's is", () => {
    const { todo } = run([
      ...afterOneClick,
      clickHeld(input2),
      taken(snapshot3),
      passedOn(input2, 30),
      settled(input2),
      // The snapshot that follows is asked for; the click comes before it
      // is in, and the read ends after the click's press.
      untouched(input3, 35),
      taken(snapshot4, 40),
      reported,
      settled(input3),
      taken(snapshot5),
      reportOf("body"),
    ]);

    expect(todo.at(-1)).toEqual([
      {
        kind: "timeline",
        add: {
          kind: "interaction",
          interaction: {
            page: page1,
            report: { ...click, selector: "body" },
            before: snapshot4,
            after: snapshot5,
            at: 35,
          },
        },
      },
    ]);
  });

  it("goes on at a lost read when its snapshot cannot be taken, with nothing to pass on, and is recorded from there (#1525)", () => {
    const { todo } = run([
      opened,
      ...started,
      untouched(input1),
      failed(takeSnapshot(snapshot1)),
      settled(input1),
      taken(snapshot3),
      reportOf("body"),
    ]);

    expect(todo.slice(-4)).toEqual([
      [lostRead(snapshot2), waitForSettled(input1)],
      [readAfter(snapshot3)],
      [keep(snapshot3), letThrough(input1)],
      [
        {
          kind: "timeline",
          add: {
            kind: "interaction",
            interaction: {
              page: page1,
              report: { ...click, selector: "body" },
              before: snapshot2,
              after: snapshot3,
              at: 15,
            },
          },
        },
      ],
    ]);
  });

  it("is not passed on when the wrap-up's time limit passes while it waits for its snapshot", () => {
    const { todo } = run([
      opened,
      ...started,
      untouched(input1),
      stop,
      { kind: "timeLimitPassed" },
    ]);

    // At the moment it reached its page.
    expect(todo.at(-1)).toEqual([gaveUpOnInput(15), holdNoMore, stopReporting]);
  });

  // In another document of its page, as a frame, it can reach the page
  // ahead of a click held before it: its report comes first, and the
  // adapter names the click it is of.
  it("takes the report named as its own while a click held before it in another document still waits for its snapshot, and leaves that click its own", () => {
    const { todo } = run([
      ...afterOneClick,
      clickHeld(input2),
      untouched(input3, 25),
      reportOf("body", input3),
      taken(snapshot3),
      passedOn(input2, 30),
      reportOf("option"),
      settled(input2),
      taken(snapshot4),
      settled(input3),
      taken(snapshot5),
    ]);

    expect(written(todo)).toEqual([
      { selector: click.selector, before: snapshot1, after: snapshot2, at: 20 },
      { selector: "option", before: snapshot3, after: snapshot4, at: 30 },
      { selector: "body", before: snapshot4, after: snapshot5, at: 25 },
    ]);
  });

  it("takes the report named as its own while a click held before it in another document is passed on after it, and leaves that click its own", () => {
    const { todo } = run([
      ...afterOneClick,
      clickHeld(input2),
      untouched(input3, 25),
      taken(snapshot3),
      passedOn(input2, 30),
      reportOf("body", input3),
      reportOf("option"),
      settled(input2),
      taken(snapshot4),
      settled(input3),
      taken(snapshot5),
    ]);

    expect(written(todo)).toEqual([
      { selector: click.selector, before: snapshot1, after: snapshot2, at: 20 },
      { selector: "option", before: snapshot3, after: snapshot4, at: 30 },
      { selector: "body", before: snapshot4, after: snapshot5, at: 25 },
    ]);
  });

  // The adapter reads the page before it tells of a report, so a report
  // of typing, a choice or an upload can come after the gate told of the
  // click. Playwright reports in order: what it reports before the click's
  // own report came before the click.
  it("comes after typing whose report comes only once the click reached its page, and keeps its own report", () => {
    const fill: InteractionReport = {
      type: "fill",
      selector: "internal:role=textbox",
      target: null,
      values: { text: "a" },
    };
    const { todo } = run([
      ...afterOneClick,
      untouched(input2),
      { kind: "interactionReported", page: page1, report: fill },
      reportOf("body"),
      settled(input2),
      taken(snapshot3),
    ]);

    expect(written(todo)).toEqual([
      { selector: click.selector, before: snapshot1, after: snapshot2, at: 20 },
      { selector: fill.selector, before: snapshot2, after: snapshot2, at: 10 },
      { selector: "body", before: snapshot2, after: snapshot3, at: 15 },
    ]);
  });

  it("keeps Assert visibility from waiting: nothing is passed on that picking would swallow", () => {
    const { todo } = run([
      opened,
      ...started,
      untouched(input1),
      { kind: "command", command: { type: "assertVisibility" } },
    ]);

    expect(todo.at(-1)).toEqual([
      { kind: "browser", ask: { kind: "pick", on: true } },
      reply("applied"),
    ]);
  });
});

// Review of #1540, second round.
describe("the lifecycle, for what moves a page before its read runs out", () => {
  it("starts a held click at a lost read when a click reached the page untouched while it waited: the page moved", () => {
    const { todo } = run([
      opened,
      ...started,
      ...oneClick,
      reported,
      clickHeld(input2),
      {
        kind: "inputHeld",
        input: input3,
        page: page1,
        held: { kind: "click", count: 1, reachedAt: 25 },
      },
      failed(takeSnapshot(snapshot3)),
    ]);
    expect(todo.at(-1)).toEqual([lostRead(snapshot4), passOn(input2)]);
  });
});

describe("the lifecycle, for a read heard after what moved the page", () => {
  const typedIn = (text: string, revised = false): Happening => ({
    kind: revised ? "interactionRevised" : "interactionReported",
    page: page1,
    report: {
      type: "fill",
      selector: "internal:role=textbox",
      target: null,
      values: { text },
    },
  });

  it("is no start for a click when it was asked before the typing revised after it: the click starts at a lost read", () => {
    const { todo } = run([
      opened,
      ...started,
      ...oneClick,
      reported,
      typedIn("a"),
      settled(reported1),
      typedIn("ab", true),
      taken(snapshot3),
      clickHeld(input2),
      failed(takeSnapshot(snapshot4)),
    ]);
    expect(todo.at(-1)).toEqual(
      expect.arrayContaining([lostRead(snapshot5), passOn(input2)])
    );
  });

  it("keeps a newer good read as the page's latest when an older one runs out: the next click whose read runs out starts there", () => {
    const writes2 = writes(
      run([
        opened,
        ...started,
        ...oneClick,
        reported,
        typedIn("a"),
        settled(reported1),
        clickHeld(input2),
        taken(snapshot4),
        passedOn(input2, 22),
        settled(input2),
        taken(snapshot5),
        reported,
        failed(readAfter(snapshot3)),
        clickHeld(input3),
        failed(takeSnapshot(snapshot7)),
        passedOn(input3, 30),
        settled(input3),
        taken(snapshot8),
        reported,
      ])
    ).flat();
    expect(writes2).toContainEqual(
      fromLastRead(interaction(snapshot5, snapshot8, 30))
    );
  });
});

describe("the lifecycle, for the moment of a lost read", () => {
  it("keeps the later moment when a click that reached the page earlier starts at the lost read", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1, 30),
      settled(input1),
      {
        kind: "inputHeld",
        input: input2,
        page: page1,
        held: { kind: "click", count: 1, reachedAt: 15 },
      },
      reported,
      failed(readAfter(snapshot2)),
      typedIn(fillReport),
    ]);
    expect(todo.at(-1)).toContainEqual(
      expect.objectContaining({
        add: expect.objectContaining({
          interaction: expect.objectContaining({
            report: fillReport,
            at: 30,
          }),
        }),
      })
    );
  });
});

describe("the lifecycle, for a click that reached its page untouched and whose read runs out", () => {
  it("starts it at a lost read, not at a read heard after it reached the page, as Continue's read is", () => {
    const { todo } = run([
      ...stopped,
      resume,
      reporting,
      holding,
      {
        kind: "inputHeld",
        input: input1,
        page: page1,
        held: { kind: "click", count: 1, reachedAt: 25 },
      },
      taken(snapshot2),
      failed(readAfter(snapshot3)),
    ]);
    expect(todo.at(-1)).toEqual(expect.arrayContaining([lostRead(snapshot4)]));
  });
});

describe("the lifecycle, for reads asked across a Clear", () => {
  it("names a read asked after Clear and Record anew: the late answer of one that ran out before is no one's", () => {
    const { todo, state } = run([
      opened,
      ...started,
      clickHeld(input1),
      failed(takeSnapshot(snapshot1)),
      clear,
      { kind: "timeLimitPassed" },
      gateOff,
      reportingOff,
      { kind: "traceDiscarded" },
      ...started,
      clickHeld(input2),
      taken(snapshot1),
    ]);
    expect(todo.at(-2)).not.toContainEqual(takeSnapshot(snapshot1));
    expect(todo.at(-1)).toEqual([]);
    expect(state.phase).toBe("recording");
  });
});

// Review of #1540, second round.
// Review of #1540, the give-up as one rule: at the deadline, every input
// still under way with a "before" ends at a lost read and is written, in
// order; one with no "before" is left out as a Recording Gap at its place,
// and blocks nothing.
describe("the lifecycle, for every input under way when the wrap-up gives up", () => {
  const url2 = "http://shop.test/help";
  const choiceOn2: Happening = {
    kind: "interactionReported",
    page: page2,
    report: {
      type: "select",
      selector: "internal:role=combobox",
      target: null,
      values: { options: ["eggs"] },
    },
  };
  it("writes each one with a 'before', in order, on either page, and leaves out each one without as a Recording Gap at its place", () => {
    const ran = run([
      opened,
      { kind: "pageOpened", page: page2, url: url2 },
      ...started,
      clickHeld(input1),
      takenOf(snapshot1, page1),
      passedOn(input1, 20),
      reported,
      typedIn(fillReport),
      clickHeld(input2),
      choiceOn2,
      { kind: "inputHeld", input: input3, page: page2 },
      takenOf(snapshot4, page2),
      passedOn(input3, 30),
      { kind: "interactionReported", page: page2, report: click },
      finish,
      { kind: "timeLimitPassed" },
    ]);
    const last = ran.todo.at(-1)!;
    const steps = last.flatMap((item) =>
      item.kind === "timeline" && item.add.kind === "interaction"
        ? [item.add.interaction]
        : []
    );
    expect(steps).toEqual([
      expect.objectContaining({ page: page1, before: snapshot1 }),
      expect.objectContaining({ page: page2, before: snapshot4 }),
    ]);
    // Each ends at the lost read told for its own page.
    const lostOn = new Map(
      last.flatMap((item) =>
        item.kind === "timeline" && item.add.kind === "unread"
          ? [[item.add.snapshot.page, item.add.snapshot.id] as const]
          : []
      )
    );
    for (const step of steps) expect(step.after).toBe(lostOn.get(step.page));
    // Each page's in the order its inputs came: the typing and the held
    // click after the click written before them, the choice ahead of the
    // click after it.
    const entries = (page: PageId) =>
      last.flatMap((item) =>
        item.kind === "timeline" &&
        (item.add.kind === "interaction" || item.add.kind === "gap") &&
        (item.add.kind === "gap"
          ? item.add.page
          : item.add.interaction.page) === page
          ? [item.add.kind === "gap" ? item.add.missed : item.add.kind]
          : []
      );
    expect(entries(page1)).toEqual([
      "interaction",
      { type: "fill", targetSelector: "internal:role=textbox" },
      { type: "click" },
    ]);
    expect(entries(page2)).toEqual([
      { type: "select", targetSelector: "internal:role=combobox" },
      "interaction",
    ]);
    expect(ran.state.phase).toBe("saving");
  });

  it("leaves out a key press Playwright never reported as a Recording Gap that says it was a press", () => {
    const { todo } = run([
      opened,
      ...started,
      {
        kind: "inputHeld",
        input: input1,
        page: page1,
        held: { kind: "press" },
      },
      takenOf(snapshot1, page1),
      passedOn(input1, 20),
      finish,
      { kind: "timeLimitPassed" },
    ]);

    expect(todo.at(-1)).toContainEqual({
      kind: "timeline",
      add: {
        kind: "gap",
        page: page1,
        before: snapshot1,
        at: 20,
        missed: { type: "press" },
      },
    });
  });

  it("writes a click of one page and typing with a start on another, in the order they came, and leaves out a held key with no step of its own, with no Recording Gap", () => {
    const ran = run([
      opened,
      { kind: "pageOpened", page: page2, url: url2 },
      ...started,
      ...oneClick,
      reported,
      { kind: "inputHeld", input: input2, page: page2 },
      takenOf(snapshot3, page2),
      passedOn(input2, 25),
      { kind: "interactionReported", page: page2, report: click },
      typedIn(fillReport),
      {
        kind: "inputHeld",
        input: input3,
        page: page2,
        held: { kind: "typing" },
      },
      finish,
      { kind: "timeLimitPassed" },
    ]);
    const last = ran.todo.at(-1)!;
    const steps = last.flatMap((item) =>
      item.kind === "timeline" && item.add.kind === "interaction"
        ? [item.add.interaction]
        : []
    );
    expect(steps).toEqual([
      expect.objectContaining({ page: page2, before: snapshot3 }),
      expect.objectContaining({ page: page1, report: fillReport }),
    ]);
    // Each ends at the lost read told for its own page.
    const lostOn = new Map(
      last.flatMap((item) =>
        item.kind === "timeline" && item.add.kind === "unread"
          ? [[item.add.snapshot.page, item.add.snapshot.id] as const]
          : []
      )
    );
    for (const step of steps) expect(step.after).toBe(lostOn.get(step.page));
    expect(
      last.some((item) => item.kind === "timeline" && item.add.kind === "gap")
    ).toBe(false);
  });

  const revisedTo = (text: string): Happening => ({
    kind: "interactionRevised",
    page: page1,
    report: { ...fillReport, values: { text } },
  });
  const fillEnd = (last: readonly ToDo[]) =>
    last.flatMap((item) =>
      item.kind === "timeline" && item.add.kind === "interaction"
        ? [item.add.interaction.after]
        : []
    );

  it("ends typing revised while its 'after' was read at a lost read, not at that read from before the revision", () => {
    const { todo } = run([
      opened,
      ...started,
      ...oneClick,
      reported,
      typedIn(fillReport),
      settled(reported1),
      revisedTo("ab"),
      taken(snapshot3),
      finish,
      { kind: "timeLimitPassed" },
    ]);
    expect(todo.at(-1)).toContainEqual(lostRead(snapshot4));
    expect(fillEnd(todo.at(-1)!)).toEqual([snapshot4]);
  });

  it("ends typing revised after it settled at a lost read, not at its 'after' from before the revision", () => {
    const { todo } = run([
      opened,
      ...started,
      ...oneClick,
      reported,
      typedIn(fillReport),
      settled(reported1),
      taken(snapshot3),
      revisedTo("ab"),
      finish,
      { kind: "timeLimitPassed" },
    ]);
    expect(todo.at(-1)).toContainEqual(lostRead(snapshot4));
    expect(fillEnd(todo.at(-1)!)).toEqual([snapshot4]);
  });

  it("carries the reads it asked on: Continue after it names its read anew", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      reported,
      stop,
      { kind: "timeLimitPassed" },
      reportingOff,
      resume,
      reporting,
      holding,
    ]);
    // snapshot_2 is the lost read the click ends at.
    expect(todo.at(-1)).toContainEqual(readAfter(snapshot3));
  });
});

describe("the lifecycle, for a wrap-up that gives up on a read", () => {
  it("ends a click that reached its page at a lost read when the time limit passes before its 'after': it is recorded without its Change Tree, not dropped (point 4)", () => {
    const ran = run([
      opened,
      ...started,
      clickHeld(input1),
      finish,
      failed(takeSnapshot(snapshot1)),
      passedOn(input1),
      reported,
      { kind: "timeLimitPassed" },
    ]);
    expect(ran.todo.at(-1)).toEqual(
      expect.arrayContaining([
        lostRead(snapshot3),
        interaction(snapshot2, snapshot3),
      ])
    );
  });

  it("ends a click whose 'after' is being read when the time limit passes at a lost read", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      finish,
      settled(input1),
      reported,
      { kind: "timeLimitPassed" },
    ]);
    expect(todo.at(-1)).toEqual(
      expect.arrayContaining([
        lostRead(snapshot3),
        interaction(snapshot1, snapshot3),
      ])
    );
  });

  it("ends typing that had a start and still waits for its 'after' at a lost read, so the click behind it is written too", () => {
    const written = writes(
      run([
        opened,
        ...started,
        ...oneClick,
        reported,
        typedIn(fillReport),
        settled(reported1),
        clickHeld(input2),
        taken(snapshot4),
        passedOn(input2, 22),
        finish,
        reported,
        { kind: "timeLimitPassed" },
      ])
    ).at(-1)!;
    const steps = written.flatMap((item) =>
      item.kind === "timeline" && item.add.kind === "interaction"
        ? [item.add.interaction]
        : []
    );
    expect(written).toContainEqual(lostRead(snapshot5));
    // The fill first, then the click, each ending at the one lost read.
    expect(steps).toEqual([
      expect.objectContaining({
        report: fillReport,
        before: snapshot2,
        after: snapshot5,
      }),
      expect.objectContaining({
        report: click,
        before: snapshot4,
        after: snapshot5,
        at: 22,
      }),
    ]);
  });

  it("leaves out typing that never had a start: no lost read is told for it", () => {
    const { todo } = run([
      opened,
      ...started,
      typedIn(fillReport),
      finish,
      { kind: "timeLimitPassed" },
    ]);
    expect(todo.at(-1)).not.toContainEqual(
      expect.objectContaining({
        add: expect.objectContaining({ kind: "unread" }),
      })
    );
  });

  it("tells the lost read a click of another page ends at in that page's document", () => {
    const url2 = "http://shop.test/help";
    const { todo } = run([
      opened,
      { kind: "pageOpened", page: page2, url: url2 },
      ...started,
      { kind: "inputHeld", input: input2, page: page2 },
      takenOf(snapshot1, page2),
      passedOn(input2),
      finish,
      { kind: "interactionReported", page: page2, report: click },
      { kind: "timeLimitPassed" },
    ]);
    expect(todo.at(-1)).toContainEqual({
      kind: "timeline",
      add: {
        kind: "unread",
        snapshot: { id: snapshot2, page: page2, url: url2 },
      },
    });
  });
});

// Issue #1529: a page that acts on the press can take the pressed element
// away, or leave, before the release, so that no click follows and
// Playwright reports nothing. The page tells of such a press once its
// release came with no click, and names what was pressed: the lifecycle
// records it as a click from its own report.
describe("the lifecycle, for a press no click followed", () => {
  const paris = [
    { role: "option", name: "Paris" },
    { role: "listbox", name: "Cities" },
  ];
  const pressed = (input: InputId, reachedAt = 15): Happening => ({
    kind: "inputHeld",
    input,
    page: page1,
    held: {
      kind: "click",
      count: 1,
      reachedAt,
      pressedAt: reachedAt,
      pressed: { elements: paris, modifiers: 0 },
    },
  });
  /** The report it is recorded with: Playwright gives none. */
  const pressReport: InteractionReport = {
    type: "click",
    selector: null,
    target: null,
    pressed: paris,
    values: { button: "left", modifiers: 0, clickCount: 1 },
  };
  /** The Interactions written, each with its report and its reads. */
  const written = (todo: readonly (readonly ToDo[])[]) =>
    todo.flat().flatMap((item) =>
      item.kind === "timeline" && item.add.kind === "interaction"
        ? [
            {
              report: item.add.interaction.report,
              before: item.add.interaction.before,
              after: item.add.interaction.after,
            },
          ]
        : []
    );
  const afterOneClick = [opened, ...started, ...oneClick, reported];

  it("starts from the page's latest snapshot, read before the press, ends at the snapshot after it, and is written with a report of its own", () => {
    const { todo } = run([
      ...afterOneClick,
      pressed(input2),
      settled(input2),
      taken(snapshot3),
    ]);

    expect(todo.slice(-3)).toEqual([
      [waitForSettled(input2)],
      [readAfter(snapshot3)],
      [
        keep(snapshot3),
        {
          kind: "timeline",
          add: {
            kind: "interaction",
            interaction: {
              page: page1,
              report: pressReport,
              before: snapshot2,
              after: snapshot3,
              at: 15,
              startsBeforeItsPress: true,
            },
          },
        },
        letThrough(input2),
      ],
    ]);
  });

  it("starts from a snapshot that ended after the press was heard without taking it for one read before the press (#1537)", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      taken(snapshot1),
      passedOn(input1),
      settled(input1),
      taken(snapshot2, 20),
      reported,
      pressed(input2, 15),
      settled(input2),
      taken(snapshot3, 30),
    ]);

    expect(lastWritten(todo)).toEqual({
      page: page1,
      report: pressReport,
      before: snapshot2,
      after: snapshot3,
      at: 15,
    });
  });

  it("leaves the report of a click before it to that click, however late it comes: Playwright reported nothing of the press", () => {
    const { todo } = run([
      opened,
      ...started,
      ...oneClick,
      pressed(input2),
      settled(input2),
      taken(snapshot3),
      reported,
    ]);

    expect(written(todo)).toEqual([
      { report: click, before: snapshot1, after: snapshot2 },
      { report: pressReport, before: snapshot2, after: snapshot3 },
    ]);
  });

  it("takes no report of Playwright's for its own: a click reported after it is the next held click's", () => {
    const { todo } = run([
      ...afterOneClick,
      pressed(input2),
      clickHeld(input3),
      taken(snapshot3),
      passedOn(input3, 30),
      reported,
      settled(input3),
      taken(snapshot4),
    ]);

    expect(written(todo).slice(1)).toEqual([
      { report: pressReport, before: snapshot2, after: snapshot3 },
      { report: click, before: snapshot3, after: snapshot4 },
    ]);
  });

  it("is recorded on the page it was pressed on when that page leaves for another: it starts from that page's latest snapshot", () => {
    const url2 = "http://shop.test/arrival";
    const { todo } = run([
      ...afterOneClick,
      pressed(input2),
      navigated(url2),
      settled(input2),
      {
        kind: "snapshotTaken",
        snapshot: { ...snapshot(snapshot3), url: url2 },
        endedAt: 10,
      },
    ]);

    expect(written(todo).at(-1)).toEqual({
      report: pressReport,
      before: snapshot2,
      after: snapshot3,
    });
  });

  it("is waited for by a wrap-up that starts while it settles, and written before the wrap-up's last reads", () => {
    const { todo } = run([
      ...afterOneClick,
      pressed(input2),
      finish,
      settled(input2),
      taken(snapshot3),
    ]);

    expect(written(todo).at(-1)).toEqual({
      report: pressReport,
      before: snapshot2,
      after: snapshot3,
    });
  });
});

// Issue #1529: a press no click followed starts from a read taken before it,
// and the first input on a page has none of its own. So each page is read as
// it arrives, once settled: at Record, and at each document it goes to while
// recording. Only such a press starts from that read; every other input still
// takes its own.
describe("the lifecycle, for the read of a page as it arrives", () => {
  const arrival1 = arrivalId("arrival_1");
  const arrival2 = arrivalId("arrival_2");
  const arrivalSettled = (input: ArrivalId): Happening => ({
    kind: "pageSettled",
    page: page1,
    input,
  });
  const pressed = (input: InputId): Happening => ({
    kind: "inputHeld",
    input,
    page: page1,
    held: {
      kind: "click",
      count: 1,
      reachedAt: 15,
      pressedAt: 15,
      pressed: { elements: [{ role: "button", name: "Go" }], modifiers: 0 },
    },
  });
  /** The Interactions written, each with its reads. */
  const written = (todo: readonly (readonly ToDo[])[]) =>
    todo.flat().flatMap((item) =>
      item.kind === "timeline" && item.add.kind === "interaction"
        ? [
            {
              type: item.add.interaction.report.type,
              pressed: Boolean(item.add.interaction.report.pressed),
              before: item.add.interaction.before,
              after: item.add.interaction.after,
            },
          ]
        : []
    );
  const arrived = [
    opened,
    ...started,
    arrivalSettled(arrival1),
    taken(snapshot1),
  ];

  it("waits at Record for each page at an address to settle, then reads it and keeps the read, letting nothing through for it", () => {
    const { todo } = run(arrived);

    expect(todo.slice(-3)).toEqual([
      [{ kind: "replyDeferred", result: "applied" }, arrivalWait(page1, 1)],
      [readAfter(snapshot1)],
      [keep(snapshot1)],
    ]);
  });

  it("starts a press the page's first input from that read", () => {
    const { todo } = run([
      ...arrived,
      pressed(input1),
      settled(input1),
      taken(snapshot2),
    ]);

    expect(written(todo)).toEqual([
      { type: "click", pressed: true, before: snapshot1, after: snapshot2 },
    ]);
  });

  it("leaves that read to presses: a held click still starts from a read of its own", () => {
    const { todo } = run([
      ...arrived,
      clickHeld(input1),
      taken(snapshot2),
      passedOn(input1),
      settled(input1),
      taken(snapshot3),
      reported,
    ]);

    expect(written(todo)).toEqual([
      { type: "click", pressed: false, before: snapshot2, after: snapshot3 },
    ]);
  });

  it("keeps no read that comes once an input of the page has started: that input starts from a read of its own", () => {
    const { todo } = run([
      opened,
      ...started,
      arrivalSettled(arrival1),
      clickHeld(input2),
      taken(snapshot1),
    ]);

    expect(todo.at(-1)).not.toContainEqual(keep(snapshot1));
  });

  it("reads the page again at each document it goes to while recording, and a press there starts from that read", () => {
    const url2 = "http://shop.test/arrival";
    const arrivedThere: PageSnapshot = { ...snapshot(snapshot2), url: url2 };
    const { todo } = run([
      ...arrived,
      navigated(url2),
      arrivalSettled(arrival2),
      { kind: "snapshotTaken", snapshot: arrivedThere, endedAt: 10 },
      pressed(input1),
      settled(input1),
      {
        kind: "snapshotTaken",
        snapshot: { ...arrivedThere, id: snapshot3 },
        endedAt: 10,
      },
    ]);

    expect(todo[arrived.length]).toContainEqual(arrivalWait(page1, 2));
    expect(written(todo)).toEqual([
      { type: "click", pressed: true, before: snapshot2, after: snapshot3 },
    ]);
  });

  it("starts no press from a read of the document the page left: a press before the new read is taken starts from a read of its own", () => {
    const url2 = "http://shop.test/arrival";
    const { todo } = run([...arrived, navigated(url2), pressed(input1)]);

    expect(todo.at(-1)).toContainEqual({
      kind: "browser",
      ask: { kind: "takeSnapshot", snapshot: snapshot2, page: page1 },
      within: READ_LIMIT_MS,
    });
  });

  it("is not asked after a pause: Continue reads every page as it stands already", () => {
    const { todo } = run([
      opened,
      ...started,
      { kind: "command", command: { type: "stop" } },
      gateOff,
      { kind: "reportingInteractions", on: false },
      { kind: "command", command: { type: "continue" } },
      reporting,
      holding,
    ]);

    expect(todo.at(-1)).not.toContainEqual(
      expect.objectContaining({
        ask: expect.objectContaining({ kind: "waitForSettled" }),
      })
    );
  });

  const url2 = "http://shop.test/help";
  const openedThere: Happening = { kind: "pageOpened", page: page2, url: url2 };
  const closedThere: Happening = {
    kind: "pageClosed",
    page: page2,
    pagesLeft: 1,
  };
  const settledThere: Happening = {
    kind: "pageSettled",
    page: page2,
    input: arrival1,
  };
  const readOf = (id: SnapshotId, page = page1) =>
    ({ kind: "takeSnapshot", snapshot: id, page }) as const;
  const readFailed = (id: SnapshotId, page = page1): Happening => ({
    kind: "requestFailed",
    request: readOf(id, page),
    reason: "It broke.",
  });
  const after = (happened: readonly Happening[]) =>
    happened.reduce(
      (state, happening) => step(state, happening).state,
      initialState
    );
  const asking = [opened, ...started, arrivalSettled(arrival1)];

  it("waits for that read until it is taken or fails, also when another read of the page fails", () => {
    expect(awaitsAnswer(after(asking), readOf(snapshot1))).toBe(true);
    expect(
      awaitsAnswer(after([...asking, readFailed(snapshot1)]), readOf(snapshot1))
    ).toBe(false);
    expect(
      awaitsAnswer(
        after([...asking, clickHeld(input1), readFailed(snapshot2)]),
        readOf(snapshot1)
      )
    ).toBe(true);
  });

  it("is not asked of a page that opens while Record starts: it is asked once, as the pages hold inputs back", () => {
    const { todo } = run([
      opened,
      record,
      traceStarted,
      reporting,
      openedThere,
      holding,
    ]);

    expect(todo.at(-2)).toEqual([visitAt(url2, "openPage", page2)]);
    expect(todo.at(-1)).toEqual([
      recordApplied,
      arrivalWait(page1, 1),
      arrivalWait(page2, 1),
    ]);
  });

  it.each([
    {
      name: "goes to another document while Record starts",
      happened: [opened, record, traceStarted, reporting, navigated(url2)],
    },
    {
      name: "opens during a wrap-up",
      happened: [opened, ...started, clickHeld(input1), finish, openedThere],
    },
    {
      name: "goes to another document during a wrap-up",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        finish,
        navigated(url2),
      ],
    },
    {
      name: "moves within its document",
      happened: [opened, ...started, navigated(`${url}#reviews`)],
    },
  ])("is not asked of a page that $name", ({ happened }) => {
    const { todo } = run(happened);

    expect(todo.at(-1)).not.toContainEqual(
      expect.objectContaining({
        ask: expect.objectContaining({ kind: "waitForSettled" }),
      })
    );
  });

  it("is not taken of a page that settles as it arrives once a wrap-up started", () => {
    const { todo } = run([
      opened,
      ...started,
      clickHeld(input1),
      finish,
      arrivalSettled(arrival1),
    ]);

    expect(todo.at(-1)).toEqual([]);
  });

  it("is kept for a page while an input of another page is under way", () => {
    const arrivedThere: PageSnapshot = {
      ...snapshot(snapshot2),
      page: page2,
      url: url2,
    };
    const { todo } = run([
      opened,
      ...started,
      openedThere,
      clickHeld(input1),
      settledThere,
      { kind: "snapshotTaken", snapshot: arrivedThere, endedAt: 10 },
    ]);

    expect(todo.at(-1)).toEqual([
      { kind: "timeline", add: { kind: "snapshot", snapshot: arrivedThere } },
    ]);
  });

  it("is not kept when it was taken of another document than the page is at", () => {
    const { todo } = run([
      ...asking,
      {
        kind: "snapshotTaken",
        snapshot: { ...snapshot(snapshot1), url: "http://shop.test/cart" },
        endedAt: 10,
      },
    ]);

    expect(todo.at(-1)).toEqual([]);
  });

  it("is no one's once its page closed: neither the end of its wait nor its failure asks for anything", () => {
    expect(
      run([opened, ...started, openedThere, closedThere, settledThere]).todo.at(
        -1
      )
    ).toEqual([]);
    expect(
      run([
        opened,
        ...started,
        openedThere,
        settledThere,
        closedThere,
        readFailed(snapshot1, page2),
      ]).todo.at(-1)
    ).toEqual([]);
  });

  it("leaves that read to presses: a click that reached the page untouched still starts from a read of its own", () => {
    const { todo } = run([
      ...arrived,
      {
        kind: "inputHeld",
        input: input1,
        page: page1,
        held: { kind: "click", count: 1, reachedAt: 15 },
      },
    ]);

    expect(todo.at(-1)).toContainEqual(
      expect.objectContaining({ ask: readOf(snapshot2) })
    );
  });

  it("starts a press on a page that opened blank, which has no read as it arrived, from a read of its own", () => {
    const { todo } = run([
      opened,
      ...started,
      { kind: "pageOpened", page: page2, url: "about:blank" },
      {
        kind: "inputHeld",
        input: input1,
        page: page2,
        held: {
          kind: "click",
          count: 1,
          reachedAt: 15,
          pressed: { elements: [{ role: "button", name: "Go" }], modifiers: 0 },
        },
      },
    ]);

    expect(todo.at(-1)).toContainEqual(
      expect.objectContaining({ ask: readOf(snapshot1, page2) })
    );
  });
});

// Ticket #1765: the click that opened a dialog carries it, with the
// person's answer; an end while it is open waits for neither the answer nor
// a read of its page, and a page closed meanwhile keeps the click.
describe("the lifecycle, for a dialog a held input opened", () => {
  const confirmOpened: Happening = {
    kind: "dialogOpened",
    input: input1,
    at: 15,
    dialog: { type: "confirm", message: "Delete Milk?" },
  };
  /** The second dialog the click opens, told with the first one. */
  const alertOpened = {
    ...confirmOpened,
    at: 18,
  } as const;
  /** The click is passed on, and the person answered its dialog so. */
  const passedWith = (answer: DialogAnswer): Happening => ({
    kind: "inputPassedOn",
    input: input1,
    at: 20,
    answer,
  });
  /** The click on its way to the page, which opened the dialog. */
  const clickOpensDialog = [
    opened,
    ...started,
    clickHeld(input1),
    taken(snapshot1),
    confirmOpened,
    reported,
  ];
  const withDialog = (
    written: ToDo,
    dialog: NonNullable<
      Extract<
        Extract<ToDo, { kind: "timeline" }>["add"],
        { kind: "interaction" }
      >["interaction"]["dialog"]
    >
  ): ToDo => {
    if (written.kind !== "timeline" || written.add.kind !== "interaction")
      throw new Error("Not an Interaction.");
    return {
      ...written,
      add: {
        ...written.add,
        interaction: { ...written.add.interaction, dialog },
      },
    };
  };
  const unanswered = {
    type: "confirm",
    message: "Delete Milk?",
    answer: "unanswered",
  } as const;

  it.each<{
    name: string;
    happened: Happening[];
    todo: ToDo[][];
    state: Partial<RecorderPhase>;
  }>([
    {
      name: "the click carries the dialog and the person's OK, and is passed on once they gave it",
      happened: [
        ...clickOpensDialog,
        passedWith({ answer: "accept" }),
        settled(input1),
        taken(snapshot2),
      ],
      todo: [
        [waitForSettled(input1)],
        [readAfter(snapshot2)],
        [
          keep(snapshot2),
          withDialog(interaction(snapshot1, snapshot2), {
            type: "confirm",
            message: "Delete Milk?",
            answer: "accept",
          }),
          letThrough(input1),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a prompt carries the text it was accepted with",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        {
          kind: "dialogOpened",
          input: input1,
          at: 15,
          dialog: { type: "prompt", message: "Name?" },
        },
        reported,
        passedWith({ answer: "accept", promptText: "Ada" }),
        settled(input1),
        taken(snapshot2),
      ],
      todo: [
        [
          keep(snapshot2),
          withDialog(interaction(snapshot1, snapshot2), {
            type: "prompt",
            message: "Name?",
            answer: "accept",
            promptText: "Ada",
          }),
          letThrough(input1),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "Finish while the dialog is open writes the click at once, with no 'after' and its dialog unanswered, and saves without a read of its page",
      happened: [
        ...clickOpensDialog,
        finish,
        gateOff,
        failed(readAfter(snapshot2)),
      ],
      todo: [
        [
          startTimeLimit,
          holdNoMore,
          withDialog(interaction(snapshot1, null, 15), unanswered),
          reply("applied"),
        ],
        [readAfter(snapshot2)],
        [stopTrace],
      ],
      state: { phase: "saving" },
    },
    {
      name: "Finish after the person answered the dialog waits for the click to be passed on, with their answer",
      happened: [
        ...clickOpensDialog,
        { kind: "dialogClosed", input: input1 },
        finish,
        passedWith({ answer: "dismiss" }),
        settled(input1),
        taken(snapshot2),
      ],
      todo: [
        [startTimeLimit, reply("applied")],
        [waitForSettled(input1)],
        [readAfter(snapshot2)],
        [
          keep(snapshot2),
          holdNoMore,
          withDialog(interaction(snapshot1, snapshot2), {
            type: "confirm",
            message: "Delete Milk?",
            answer: "dismiss",
          }),
        ],
      ],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a click whose page closed with its dialog open is kept unanswered, though the closing closed the dialog first",
      happened: [
        ...clickOpensDialog,
        { kind: "dialogClosed", input: input1 },
        failed(passOn(input1)),
      ],
      todo: [
        [
          withDialog(interaction(snapshot1, null, 15), unanswered),
          letThrough(input1),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "Finish while a second dialog of the click is open writes the click at once, with the person's answer to the first",
      happened: [
        ...clickOpensDialog,
        { kind: "dialogClosed", input: input1 },
        { ...alertOpened, answer: { answer: "accept" } },
        finish,
        gateOff,
        failed(readAfter(snapshot2)),
      ],
      todo: [
        [
          startTimeLimit,
          holdNoMore,
          withDialog(interaction(snapshot1, null, 15), {
            ...unanswered,
            answer: "accept",
          }),
          reply("applied"),
        ],
        [readAfter(snapshot2)],
        [stopTrace],
      ],
      state: { phase: "saving" },
    },
    {
      name: "a click whose page closed with its second dialog open keeps the person's answer to the first",
      happened: [
        ...clickOpensDialog,
        { kind: "dialogClosed", input: input1 },
        { ...alertOpened, answer: { answer: "accept" } },
        { kind: "dialogClosed", input: input1 },
        failed(passOn(input1)),
      ],
      todo: [
        [
          withDialog(interaction(snapshot1, null, 15), {
            ...unanswered,
            answer: "accept",
          }),
          letThrough(input1),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "a dialog that opens while the recording wraps up is waited for no more",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        finish,
        taken(snapshot1),
        confirmOpened,
      ],
      todo: [[holdNoMore]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a click whose page closed with its dialog open is kept, with no 'after' and its dialog unanswered",
      happened: [...clickOpensDialog, failed(passOn(input1))],
      todo: [
        [
          withDialog(interaction(snapshot1, null, 15), unanswered),
          letThrough(input1),
        ],
      ],
      state: { phase: "recording" },
    },
    {
      name: "closing the last page with a dialog open saves the click that opened it",
      happened: [
        ...clickOpensDialog,
        { kind: "pageClosed", page: page1, pagesLeft: 0 },
        gateOff,
      ],
      todo: [
        [
          holdNoMore,
          startTimeLimit,
          withDialog(interaction(snapshot1, null, 15), unanswered),
        ],
        [stopTrace],
      ],
      state: { phase: "saving" },
    },
    {
      name: "a key whose dialog is left open as the recording wraps up waits for its page to settle, and lets the click held after it start at once",
      happened: [
        opened,
        ...started,
        {
          kind: "inputHeld",
          input: input1,
          page: page1,
          held: { kind: "typing" },
        },
        taken(snapshot1),
        clickHeld(input2),
        finish,
        {
          kind: "dialogOpened",
          input: input1,
          at: 15,
          dialog: { type: "alert", message: "Saved" },
        },
      ],
      todo: [[waitForSettled(input1), takeSnapshot(snapshot2)]],
      state: { phase: "wrappingUp" },
    },
    {
      name: "a click that opened no dialog and cannot be passed on is still dropped",
      happened: [
        opened,
        ...started,
        clickHeld(input1),
        taken(snapshot1),
        reported,
        failed(passOn(input1)),
      ],
      todo: [[letThrough(input1)]],
      state: { phase: "recording" },
    },
  ])("$name", ({ happened, todo, state }) => {
    const result = run(happened);
    expect(writes(result).slice(-todo.length)).toEqual(todo);
    expect(result.state).toMatchObject(state);
  });
});
