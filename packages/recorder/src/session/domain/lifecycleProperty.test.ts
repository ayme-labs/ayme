import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { RecorderCommand, RecorderCommandType } from "../../contract";
import type { InteractionReport, PageId } from "../../timeline/domain";
import { entryId, inputId, pageId } from "../../../testing/ids";
import {
  awaitsAnswer,
  initialState,
  offered,
  step,
  WRAP_UP_LIMIT_MS,
  type BrowserRequest,
  type BrowserSignal,
  type Happening,
  type HeldInput,
  type InputId,
  type LifecycleState,
  type ToDo,
} from "./lifecycle";

// What must hold of the lifecycle whatever happens, on random runs: a person,
// a browser that answers, breaks or hangs, and the worker, each played by
// hand. A new command, request, thing to do or thing that happens does not
// compile here until it is listed, and one that no run plays fails the first
// test, so these rules reach it too.

/** Every command, as a person gives it. */
const commands: {
  readonly [Type in RecorderCommandType]: Extract<
    RecorderCommand,
    { type: Type }
  >;
} = {
  record: { type: "record" },
  finish: { type: "finish" },
  stop: { type: "stop" },
  continue: { type: "continue" },
  clear: { type: "clear" },
  discard: { type: "discard", entry: entryId("interaction_1") },
  restore: { type: "restore", entry: entryId("interaction_1") },
  assertVisibility: { type: "assertVisibility" },
  leaveAssertVisibility: { type: "leaveAssertVisibility" },
  highlight: { type: "highlight", entry: entryId("interaction_1") },
  clearHighlight: { type: "clearHighlight" },
};
const commandTypes = Object.keys(commands) as RecorderCommandType[];

/** Every request a browser can be asked to carry out. */
const requestKinds = Object.keys({
  reportInteractions: true,
  holdInputs: true,
  takeSnapshot: true,
  passOn: true,
  waitForSettled: true,
  letInputsThrough: true,
  startTrace: true,
  stopTrace: true,
  saveStorage: true,
  pick: true,
  highlight: true,
} satisfies Record<BrowserRequest["kind"], true>);

/** Every kind of thing that can happen to a recorder. */
const happeningKinds = Object.keys({
  command: true,
  outsideEnd: true,
  timeLimitPassed: true,
  saved: true,
  saveFailed: true,
  brokeDown: true,
  workBroke: true,
  located: true,
  pageOpened: true,
  pageNavigated: true,
  pageClosed: true,
  browserGone: true,
  reportingInteractions: true,
  inputsHeld: true,
  inputHeld: true,
  snapshotTaken: true,
  inputPassedOn: true,
  dialogOpened: true,
  dialogClosed: true,
  pageSettled: true,
  interactionReported: true,
  interactionRevised: true,
  requestFailed: true,
  traceStopped: true,
  inputGone: true,
  reportLost: true,
  revisionLost: true,
  inputsNotRecorded: true,
  picking: true,
  highlighted: true,
  traceStarted: true,
  traceDiscarded: true,
  storageSaved: true,
} satisfies Record<Happening["kind"], true>);

/** Every kind of thing the worker is given to do. */
const toDoKinds = Object.keys({
  reply: true,
  deferReply: true,
  replyDeferred: true,
  keepReply: true,
  replyKept: true,
  browser: true,
  limitAnswer: true,
  timeline: true,
  startTimeLimit: true,
  save: true,
  end: true,
  clear: true,
  locate: true,
} satisfies Record<ToDo["kind"], true>);

/** What a person does to a page, by the report Playwright gives of it: a key
 * typed while its page holds inputs is typing, reported as a fill. */
type Done = "click" | "press" | "fill";
const heldAs = {
  click: { kind: "click", count: 1 },
  press: { kind: "press" },
  fill: { kind: "typing" },
} as const satisfies Record<Done, HeldInput>;

/** One step of a run. */
type Taken = {
  readonly before: LifecycleState;
  readonly happening: Happening;
  readonly after: LifecycleState;
  readonly todo: readonly ToDo[];
};

type Move =
  | { readonly kind: "command"; readonly type: RecorderCommandType }
  /** The browser answers a request, or could not carry it out. */
  | {
      readonly kind: "answer";
      readonly which: number;
      readonly breaks: boolean;
    }
  /** The worker's own answer to a "locate" or a "save". */
  | { readonly kind: "work"; readonly ends: WorkEnd }
  /** Playwright reports the input that reached its page first. */
  | { readonly kind: "report" }
  /** An input its page holds back. */
  | { readonly kind: "input"; readonly done: Done }
  /** A click its page did not hold back. */
  | { readonly kind: "untouchedClick" }
  /** Typing no page held, known from its report only. */
  | { readonly kind: "type" }
  | { readonly kind: "typeMore" }
  /** A report, or the revision of one, that could not be read. */
  | { readonly kind: "loseReport" }
  | { readonly kind: "loseRevision" }
  | { readonly kind: "breakReports" }
  /** The page opens a dialog as a held input reaches it. */
  | { readonly kind: "openDialog" }
  | { readonly kind: "answerDialog" }
  | { readonly kind: "openPage" }
  | { readonly kind: "closePage" }
  | { readonly kind: "navigate" }
  | { readonly kind: "outsideEnd" }
  | { readonly kind: "loseBrowser" }
  /** The timeline could not take what the worker added. */
  | { readonly kind: "breakWork" }
  | { readonly kind: "breakDown" }
  /** One of the times that run passes. */
  | { readonly kind: "timePasses"; readonly wrapUpFirst: boolean };

/** A package or an element found, none, or an error. */
type WorkEnd = "something" | "nothing" | "breaks";

const move: fc.Arbitrary<Move> = fc.oneof(
  {
    weight: 8,
    arbitrary: fc.record({
      kind: fc.constant("command" as const),
      type: fc.constantFrom(...commandTypes),
    }),
  },
  {
    weight: 14,
    arbitrary: fc.record({
      kind: fc.constant("answer" as const),
      which: fc.nat(3),
      breaks: fc.nat(9).map((n) => n === 9),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant("work" as const),
      ends: fc.constantFrom<WorkEnd>("something", "nothing", "breaks"),
    }),
  },
  { weight: 3, arbitrary: fc.constant({ kind: "report" as const }) },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant("input" as const),
      done: fc.constantFrom<Done>("click", "press", "fill"),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("timePasses" as const),
      wrapUpFirst: fc.boolean(),
    }),
  },
  { weight: 2, arbitrary: fc.constant({ kind: "openDialog" as const }) },
  ...(
    [
      "untouchedClick",
      "type",
      "typeMore",
      "loseReport",
      "loseRevision",
      "breakReports",
      "answerDialog",
      "openPage",
      "closePage",
      "navigate",
      "outsideEnd",
      "breakWork",
    ] as const
  ).map((kind) => ({ weight: 1, arbitrary: fc.constant({ kind }) })),
  // Either ends every run it comes in, so few have one.
  {
    weight: 1,
    arbitrary: fc
      .nat(9)
      .map((n): Move =>
        n === 0
          ? { kind: "breakDown" }
          : n === 1
            ? { kind: "loseBrowser" }
            : { kind: "report" }
      ),
  }
);

const answered = (times: number) =>
  Array.from({ length: times }, () => ({
    kind: "answer" as const,
    which: 0,
    breaks: false,
  }));

const recording: readonly Move[] = [
  { kind: "command", type: "record" },
  ...answered(3),
];
const paused: readonly Move[] = [
  ...recording,
  { kind: "command", type: "stop" },
  ...answered(8),
];

const continued: readonly Move[] = [
  ...paused,
  { kind: "command", type: "continue" },
];

/** How a run starts: from nothing, or just before what few random runs get to
 * by themselves, so that the first test below does not hang on a rare run. */
const starts: readonly (readonly Move[])[] = [
  [],
  [{ kind: "command", type: "record" }],
  recording,
  [...recording, { kind: "command", type: "assertVisibility" }],
  [
    ...recording,
    { kind: "command", type: "highlight" },
    { kind: "work", ends: "something" },
  ],
  paused,
  continued,
  [...continued, ...answered(1)],
];

const moves = fc
  .tuple(
    fc.constantFrom(...starts),
    fc.array(move, { maxLength: 40, size: "max" })
  )
  .map(([start, rest]): Move[] => [...start, ...rest]);

const reportOf = (type: Done): InteractionReport => ({
  type,
  selector: "internal:role=button",
  target: null,
  values: {},
});

/** A recorder's lifecycle with the world around it. */
class World {
  state: LifecycleState;
  readonly taken: Taken[] = [];
  /** What the browser was asked and has not answered. */
  asked: BrowserRequest[] = [];
  /** The requests whose answer was given a time, which still runs. */
  timed: BrowserRequest[] = [];
  /** The time limit of a wrap-up runs. */
  limited = false;
  /** A "locate" or a "save" the worker has yet to tell the end of. */
  working: Extract<ToDo, { kind: "locate" | "save" }>[] = [];
  /** The inputs that reached a page and are not reported. */
  unreported: { page: PageId; done: Done; of?: InputId }[] = [];
  pages: PageId[] = [];
  /** The held inputs, with their page. */
  readonly held = new Map<
    InputId,
    { page: PageId; done: Done; dialog?: "open" | "answered" }
  >();
  /** The browser is gone: whatever it is asked breaks. */
  gone = false;
  /** A page closed so that only the wrap-up's time limit ends the wait: with
   * a click Playwright had not reported (the lifecycle model's README, Known
   * limits), or as the last page while the wrap-up read it. Or an answer
   * from before a Clear came after the next Record, which takes it for its
   * own (`reporting`) and then misses that its trace could not start. */
  endsLate = false;
  /** What the pages were asked before the last Record and had not answered. */
  private askedBefore: readonly BrowserRequest[] = [];
  private clock = 0;
  private opened = 0;

  constructor(savesStorage: boolean) {
    this.state = { ...initialState, savesStorage };
    this.play({ kind: "openPage" });
  }

  happens(happening: Happening) {
    const before = this.state;
    const { state, todo } = step(before, happening);
    this.state = state;
    this.taken.push({ before, happening, after: state, todo });
    for (const item of todo) this.carryOut(item);
    if (state.phase !== "recording" && state.phase !== "wrappingUp")
      this.endsLate = false;
    // As the worker ends them.
    if (state.phase !== "wrappingUp") this.limited = false;
    this.timed = this.timed.filter((request) => awaitsAnswer(state, request));
  }

  private carryOut(item: ToDo): void {
    switch (item.kind) {
      case "browser":
        if (item.ask.kind === "startTrace") this.askedBefore = this.asked;
        this.asked = [...this.asked, item.ask];
        if (item.within !== undefined) this.timed.push(item.ask);
        return;
      case "limitAnswer":
        this.timed.push(item.ask);
        return;
      case "startTimeLimit":
        this.limited = true;
        return;
      case "locate":
      case "save":
        this.working.push(item);
        return;
      // What becomes of these is read off the run.
      case "reply":
      case "deferReply":
      case "replyDeferred":
      case "keepReply":
      case "replyKept":
      case "timeline":
      case "clear":
      case "end":
        return;
      default:
        return item satisfies never;
    }
  }

  /** What the browser tells once it has carried a request out: nothing for
   * one that needs no answer, or whose page is gone. */
  private answerTo(request: BrowserRequest): BrowserSignal | null {
    const at = ++this.clock;
    switch (request.kind) {
      case "reportInteractions":
        return { kind: "reportingInteractions", on: request.on };
      case "holdInputs":
        return { kind: "inputsHeld", on: request.on };
      case "takeSnapshot":
        return this.pages.includes(request.page)
          ? {
              kind: "snapshotTaken",
              snapshot: {
                id: request.snapshot,
                page: request.page,
                url: "http://shop.test/",
                at,
                tree: "- generic [ref=e1]",
              },
              endedAt: at,
            }
          : null;
      case "passOn": {
        const held = this.held.get(request.input);
        this.held.delete(request.input);
        if (!held || !this.pages.includes(held.page))
          return { kind: "inputGone", input: request.input };
        if (held.dialog)
          return {
            kind: "inputPassedOn",
            input: request.input,
            at,
            answer: { answer: "accept" },
          };
        this.unreported.push(held);
        return { kind: "inputPassedOn", input: request.input, at };
      }
      case "waitForSettled":
        return {
          kind: "pageSettled",
          page: request.page,
          input: request.input,
        };
      case "letInputsThrough":
        return null;
      case "startTrace":
        return { kind: "traceStarted" };
      case "stopTrace":
        return request.keep
          ? {
              kind: "traceStopped",
              trace: { file: "/tmp/trace.zip", callIds: {} },
            }
          : { kind: "traceDiscarded" };
      case "saveStorage":
        return { kind: "storageSaved" };
      case "pick":
        return { kind: "picking", on: request.on };
      case "highlight":
        return request.target
          ? {
              kind: "highlighted",
              highlight: request.highlight,
              found: true,
            }
          : null;
      default:
        return request satisfies never;
    }
  }

  /** What the browser can answer: not an input whose dialog is open, which
   * waits for the person. */
  private get answerable() {
    return this.asked.filter(
      (request) =>
        request.kind !== "passOn" ||
        this.held.get(request.input)?.dialog !== "open"
    );
  }

  /** The answers that can come next: each kind's in the order asked. */
  private get next() {
    const { answerable } = this;
    return answerable.filter(
      (request, index) =>
        answerable.findIndex(({ kind }) => kind === request.kind) === index
    );
  }

  /** Whether the browser cannot carry a request out: it is gone, the page to
   * read has a dialog open, or the page of an input's dialog closed. */
  private breaksOn(request: BrowserRequest) {
    if (this.gone) return true;
    if (request.kind === "takeSnapshot")
      return [...this.held.values()].some(
        ({ page, dialog }) => page === request.page && dialog === "open"
      );
    const held = request.kind === "passOn" && this.held.get(request.input);
    return held && held.dialog && !this.pages.includes(held.page);
  }

  private answer(which: number, breaks: boolean) {
    const request = this.next[which % Math.max(this.next.length, 1)];
    if (!request) return;
    this.asked = this.asked.filter((one) => one !== request);
    this.endsLate ||=
      (request.kind === "reportInteractions" ||
        request.kind === "holdInputs") &&
      request.on &&
      this.askedBefore.includes(request);
    if (breaks || this.breaksOn(request))
      return this.happens({ kind: "requestFailed", request, reason: "Broke." });
    const told = this.answerTo(request);
    if (told) this.happens(told);
  }

  private work(ends: WorkEnd) {
    const item = this.working.shift();
    if (!item) return;
    if (item.kind === "save")
      return this.happens(
        ends === "breaks"
          ? { kind: "saveFailed", reason: "No space left." }
          : ends === "nothing"
            ? { kind: "saved", folder: null }
            : {
                kind: "saved",
                folder: "/project/rec_1",
                steps: 1,
                recordedWithLess: 0,
                gaps: 0,
              }
      );
    this.happens({
      kind: "located",
      highlight: item.highlight,
      // As the worker tells one that broke.
      target:
        ends === "something"
          ? {
              page: pageId("page_1"),
              find: { by: "selector", selector: "internal:role=button" },
            }
          : null,
    });
  }

  private report(page: PageId | undefined, done: Done, of?: InputId) {
    if (page === undefined || !this.pages.includes(page)) return;
    this.happens({
      kind: "interactionReported",
      page,
      report: reportOf(done),
      ...(of ? { of } : {}),
    });
  }

  /** The page opens a dialog as the input it was asked to let through
   * reaches it: Playwright may report the input before it is answered. */
  private openDialog() {
    for (const request of this.asked) {
      if (request.kind !== "passOn") continue;
      const held = this.held.get(request.input);
      if (!held || held.dialog || !this.pages.includes(held.page)) continue;
      held.dialog = "open";
      this.unreported.push(held);
      return this.happens({
        kind: "dialogOpened",
        input: request.input,
        at: ++this.clock,
        dialog: { type: "confirm", message: "Sure?" },
      });
    }
  }

  /** The dialogs open, on one page when it is given, are closed. */
  private closeDialogs(page?: PageId) {
    for (const [input, held] of this.held)
      if (held.dialog === "open" && (!page || held.page === page)) {
        held.dialog = "answered";
        this.happens({ kind: "dialogClosed", input });
      }
  }

  play(move: Move): void {
    // A browser that is gone tells nothing more of its pages.
    const page = this.gone ? undefined : this.pages.at(-1);
    switch (move.kind) {
      case "command":
        return this.happens({ kind: "command", command: commands[move.type] });
      case "answer":
        return this.answer(move.which, move.breaks);
      case "work":
        return this.work(move.ends);
      case "report": {
        const next = this.gone ? undefined : this.unreported.shift();
        return next && this.report(next.page, next.done, next.of);
      }
      case "type":
        return this.report(page, "fill");
      case "typeMore":
        if (!page) return;
        return this.happens({
          kind: "interactionRevised",
          page,
          report: reportOf("fill"),
        });
      case "loseReport":
        if (!page) return;
        return this.happens({ kind: "reportLost", page, detail: "Broke." });
      case "loseRevision":
        if (!page) return;
        return this.happens({
          kind: "revisionLost",
          page,
          type: "fill",
          detail: "Broke.",
        });
      case "breakReports":
        if (!page) return;
        return this.happens({ kind: "inputsNotRecorded", page });
      case "input": {
        if (!page) return;
        const input = inputId(`input_${++this.clock}`);
        this.held.set(input, { page, done: move.done });
        return this.happens({
          kind: "inputHeld",
          input,
          page,
          held: heldAs[move.done],
        });
      }
      case "untouchedClick": {
        if (!page) return;
        const at = ++this.clock;
        const input = inputId(`input_${at}`);
        this.unreported.push({ page, done: "click", of: input });
        return this.happens({
          kind: "inputHeld",
          input,
          page,
          held: { kind: "click", count: 1, reachedAt: at, pressedAt: at },
        });
      }
      case "openDialog":
        return this.gone ? undefined : this.openDialog();
      case "answerDialog":
        return this.gone ? undefined : this.closeDialogs();
      case "openPage": {
        if (this.gone) return;
        const opened = pageId(`page_${++this.opened}`);
        this.pages.push(opened);
        return this.happens({
          kind: "pageOpened",
          page: opened,
          url: "http://shop.test/",
        });
      }
      case "closePage":
        if (!page) return;
        this.closeDialogs(page);
        this.pages = this.pages.filter((open) => open !== page);
        this.endsLate ||=
          this.unreported.some((input) => input.page === page) ||
          (this.pages.length === 0 && this.state.phase === "wrappingUp");
        return this.happens({
          kind: "pageClosed",
          page,
          pagesLeft: this.pages.length,
        });
      case "navigate":
        if (!page) return;
        return this.happens({
          kind: "pageNavigated",
          page,
          url: `http://shop.test/${++this.clock}`,
        });
      case "outsideEnd":
        return this.happens({ kind: "outsideEnd" });
      case "loseBrowser":
        if (this.gone) return;
        this.gone = true;
        this.endsLate ||= this.unreported.length > 0;
        return this.happens({ kind: "browserGone" });
      case "breakWork":
        return this.happens({ kind: "workBroke", detail: "Broke." });
      case "breakDown":
        return this.happens({ kind: "brokeDown", reason: "Broke." });
      case "timePasses":
        this.timePasses(move.wrapUpFirst);
    }
  }

  /** The next time that runs passes; false when none does. */
  timePasses(wrapUpFirst = false): boolean {
    const request =
      this.limited && wrapUpFirst ? undefined : this.timed.shift();
    if (request)
      this.happens({ kind: "requestFailed", request, reason: "Too late." });
    else if (this.limited) {
      this.limited = false;
      this.happens({ kind: "timeLimitPassed" });
    } else return false;
    return true;
  }

  /** Has the browser and the worker end all they were asked, each request
   * answered or broken as `breaks` says, and Playwright report every input.
   * A dialog that is open stays so. */
  settle(breaks: readonly boolean[]) {
    for (
      let turn = 0;
      this.answerable.length +
        this.working.length +
        (this.gone ? 0 : this.unreported.length) >
      0;
      turn += 1
    ) {
      if (turn > 1_000) throw new Error("The recorder asks without end.");
      this.answer(turn, breaks[turn % breaks.length]!);
      this.work("something");
      this.play({ kind: "report" });
    }
  }
}

const run = fc.record({
  savesStorage: fc.boolean(),
  moves,
  breaks: fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }),
});
type Run = typeof run extends fc.Arbitrary<infer Value> ? Value : never;

const played = ({ savesStorage, moves }: Run) => {
  const world = new World(savesStorage);
  for (const move of moves) world.play(move);
  return world;
};

// Fixed, so CI and every local run try the same runs and a failure is the
// same failure everywhere.
const settings = { seed: 1, numRuns: 2_000 };
const holds = (rule: (run: Run) => void) =>
  fc.assert(fc.property(run, rule), settings);

describe("the lifecycle, whatever happens", { timeout: 60_000 }, () => {
  it("tries runs that reach every phase, apply every command, break every request, and play all that can happen and all there is to do", () => {
    const reached = new Set<string>();
    const applied = new Set<string>();
    const broken = new Set<string>();
    const happened = new Set<string>();
    const given = new Set<string>();
    for (const one of fc.sample(run, settings))
      for (const { after, happening, todo } of played(one).taken) {
        reached.add(after.phase);
        happened.add(happening.kind);
        for (const { kind } of todo) given.add(kind);
        if (happening.kind === "requestFailed")
          broken.add(`${happening.request.kind} while ${after.phase}`);
        if (
          happening.kind === "command" &&
          !todo.some(
            (item) => item.kind === "reply" && item.result === "ignored"
          )
        )
          applied.add(happening.command.type);
      }
    expect([...reached].sort()).toEqual([
      "ended",
      "ending",
      "notRecording",
      "paused",
      "recording",
      "saving",
      "wrappingUp",
    ]);
    expect([...applied].sort()).toEqual([...commandTypes].sort());
    expect([...happened].sort()).toEqual([...happeningKinds].sort());
    expect([...given].sort()).toEqual([...toDoKinds].sort());
    // A Continue the browser cannot carry out goes back to the pause.
    expect([...broken]).toContain("reportInteractions while paused");
    expect([...broken]).toContain("holdInputs while paused");
    expect(new Set([...broken].map((what) => what.split(" ")[0])).size).toBe(
      requestKinds.length
    );
  });

  it("offers exactly the commands it would not answer 'ignored'", () =>
    holds((one) => {
      const world = played(one);
      const states = [initialState, ...world.taken.map(({ after }) => after)];
      for (const state of states)
        expect([...offered(state)].sort()).toEqual(
          commandTypes
            .filter(
              (type) =>
                !step(state, {
                  kind: "command",
                  command: commands[type],
                }).todo.some(
                  (item) => item.kind === "reply" && item.result === "ignored"
                )
            )
            .sort()
        );
    }));

  it("answers a command in the step that handles it, or keeps its answer and gives it once, by the time all it asked for is answered or broke", () =>
    holds((one) => {
      const world = played(one);
      world.settle(one.breaks);
      const waiting: string[] = [];
      for (const { happening, todo } of world.taken) {
        const answers = todo.filter(({ kind }) =>
          ["reply", "deferReply", "keepReply"].includes(kind)
        );
        expect(answers).toHaveLength(happening.kind === "command" ? 1 : 0);
        for (const item of todo) {
          if (item.kind === "deferReply" || item.kind === "keepReply") {
            const key = item.kind === "keepReply" ? item.key : "deferred";
            expect(waiting).not.toContain(key);
            waiting.push(key);
          }
          if (item.kind === "replyDeferred" || item.kind === "replyKept") {
            const key = item.kind === "replyKept" ? item.key : "deferred";
            expect(waiting).toContain(key);
            waiting.splice(waiting.indexOf(key), 1);
          }
        }
      }
      expect(waiting).toEqual([]);
    }));

  it("waits for no answer that cannot come: once all it asked for is answered or broke, an end needs no time limit", () =>
    holds((one) => {
      const world = played(one);
      world.settle(one.breaks);
      world.play({ kind: "outsideEnd" });
      world.settle(one.breaks);
      if (!world.endsLate) expect(world.state.phase).toBe("ended");
    }));

  it("ends when it is ended from outside, though the browser answers nothing any more", () =>
    holds((one) => {
      const world = played(one);
      world.play({ kind: "outsideEnd" });
      for (let turn = 0; world.state.phase !== "ended"; turn += 1) {
        if (turn > 1_000) throw new Error("The recorder does not end.");
        const worked = world.working.length > 0;
        world.play({ kind: "work", ends: "something" });
        if (!worked && !world.timePasses())
          throw new Error(
            `Nothing ends the wait while "${world.state.phase}".`
          );
      }
    }));

  it("leaves a stretch of recording through the one wrap-up, with its time limit", () =>
    holds((one) => {
      for (const { before, happening, after, todo } of played(one).taken) {
        if (before.phase !== "recording" || after.phase === "recording")
          continue;
        // A start that failed recorded nothing, and a recorder that broke
        // down can carry nothing out.
        if (before.starting && happening.kind === "requestFailed") continue;
        if (happening.kind === "brokeDown") continue;
        expect(after.phase).toBe("wrappingUp");
        expect(todo).toContainEqual({
          kind: "startTimeLimit",
          ms: WRAP_UP_LIMIT_MS,
        });
        // The same wrap-up whatever it leads to, so none loses the inputs
        // under way. A page that closes takes its own with it.
        if (happening.kind === "pageClosed") continue;
        const finish = step(before, {
          kind: "command",
          command: commands.finish,
        });
        expect({ ...after, then: null }).toEqual({
          ...finish.state,
          then: null,
        });
      }
    }));

  it("ends a recording 'empty' only when the save found nothing to write, never by itself", () =>
    holds((one) => {
      const world = played(one);
      world.play({ kind: "outsideEnd" });
      world.settle(one.breaks);
      let recording = false;
      for (const { before, after, happening, todo } of world.taken) {
        if (after.phase === "recording") recording = true;
        if (todo.some(({ kind }) => kind === "clear")) recording = false;
        if (before.phase === "saving" && happening.kind === "saved")
          recording = happening.folder !== null;
        for (const item of todo)
          if (item.kind === "end" && item.outcome.kind !== "failed")
            expect(item.outcome.kind).toBe(recording ? "saved" : "empty");
      }
    }));
});
