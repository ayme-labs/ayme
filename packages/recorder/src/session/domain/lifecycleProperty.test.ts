import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { RecorderCommand, RecorderCommandType } from "../../contract";
import type { PageId } from "../../timeline/domain";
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
  type InputId,
  type LifecycleState,
  type ToDo,
} from "./lifecycle";

// What must hold of the lifecycle whatever happens, on random runs: a person,
// a browser that answers, breaks or hangs, and the worker, each played by
// hand. A new command, request or thing to do does not compile here until the
// run knows how to play it, so these rules reach it too.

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
  | { readonly kind: "work"; readonly nothing: boolean }
  /** Playwright reports the click that reached its page first. */
  | { readonly kind: "report" }
  | { readonly kind: "click" }
  | { readonly kind: "type" }
  | { readonly kind: "openPage" }
  | { readonly kind: "closePage" }
  | { readonly kind: "navigate" }
  | { readonly kind: "outsideEnd" }
  | { readonly kind: "timePasses" };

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
      nothing: fc.boolean(),
    }),
  },
  { weight: 3, arbitrary: fc.constant({ kind: "report" as const }) },
  { weight: 3, arbitrary: fc.constant({ kind: "click" as const }) },
  ...(
    [
      "type",
      "openPage",
      "closePage",
      "navigate",
      "outsideEnd",
      "timePasses",
    ] as const
  ).map((kind) => ({ weight: 1, arbitrary: fc.constant({ kind }) }))
);

const answered = (times: number) =>
  Array.from({ length: times }, () => ({
    kind: "answer" as const,
    which: 0,
    breaks: false,
  }));

/** How a run starts: from nothing, on a recording, or paused, since few
 * random runs get as far as a Continue by themselves. */
const starts: readonly (readonly Move[])[] = [
  [],
  [{ kind: "command", type: "record" }, ...answered(3)],
  [
    { kind: "command", type: "record" },
    ...answered(3),
    { kind: "command", type: "stop" },
    ...answered(8),
  ],
];

const moves = fc
  .tuple(
    fc.constantFrom(...starts),
    fc.array(move, { maxLength: 40, size: "max" })
  )
  .map(([start, rest]): Move[] => [...start, ...rest]);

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
  /** The clicks that reached a page and are not reported. */
  unreported: PageId[] = [];
  pages: PageId[] = [];
  /** The held clicks, with their page. */
  readonly held = new Map<InputId, PageId>();
  /** A page closed so that only the wrap-up's time limit ends the wait: with
   * a click Playwright had not reported (the lifecycle model's README, Known
   * limits), or as the last page while the wrap-up read it. */
  endsLate = false;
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
    // As the worker ends them.
    if (state.phase !== "wrappingUp") this.limited = false;
    this.timed = this.timed.filter((request) => awaitsAnswer(state, request));
  }

  private carryOut(item: ToDo): void {
    switch (item.kind) {
      case "browser":
        this.asked.push(item.ask);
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
        const page = this.held.get(request.input);
        this.held.delete(request.input);
        if (page === undefined || !this.pages.includes(page))
          return { kind: "inputGone", input: request.input };
        this.unreported.push(page);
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

  /** The answers that can come next: each kind's in the order asked. */
  private get next() {
    return this.asked.filter(
      (request, index) =>
        this.asked.findIndex(({ kind }) => kind === request.kind) === index
    );
  }

  private answer(which: number, breaks: boolean) {
    const request = this.next[which % Math.max(this.next.length, 1)];
    if (!request) return;
    this.asked = this.asked.filter((one) => one !== request);
    if (breaks)
      return this.happens({ kind: "requestFailed", request, reason: "Broke." });
    const told = this.answerTo(request);
    if (told) this.happens(told);
  }

  private work(nothing: boolean) {
    const item = this.working.shift();
    if (!item) return;
    if (item.kind === "save")
      return this.happens(
        nothing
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
      target: nothing
        ? null
        : {
            page: pageId("page_1"),
            find: { by: "selector", selector: "internal:role=button" },
          },
    });
  }

  private report(page: PageId | undefined, type: "click" | "fill") {
    if (page === undefined || !this.pages.includes(page)) return;
    this.happens({
      kind: "interactionReported",
      page,
      report: {
        type,
        selector: "internal:role=button",
        target: null,
        values: {},
      },
    });
  }

  play(move: Move): void {
    const page = this.pages.at(-1);
    switch (move.kind) {
      case "command":
        return this.happens({ kind: "command", command: commands[move.type] });
      case "answer":
        return this.answer(move.which, move.breaks);
      case "work":
        return this.work(move.nothing);
      case "report":
        return this.report(this.unreported.shift(), "click");
      case "type":
        return this.report(page, "fill");
      case "click": {
        if (!page) return;
        const input = inputId(`input_${++this.clock}`);
        this.held.set(input, page);
        return this.happens({ kind: "inputHeld", input, page });
      }
      case "openPage": {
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
        this.pages = this.pages.filter((open) => open !== page);
        this.endsLate ||=
          this.unreported.includes(page) ||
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
      case "timePasses":
        this.timePasses();
    }
  }

  /** The next time that runs passes; false when none does. */
  timePasses(): boolean {
    const request = this.timed.shift();
    if (request)
      this.happens({ kind: "requestFailed", request, reason: "Too late." });
    else if (this.limited) {
      this.limited = false;
      this.happens({ kind: "timeLimitPassed" });
    } else return false;
    return true;
  }

  /** Has the browser and the worker end all they were asked, each request
   * answered or broken as `breaks` says, and Playwright report every click. */
  settle(breaks: readonly boolean[]) {
    for (
      let turn = 0;
      this.asked.length + this.working.length + this.unreported.length > 0;
      turn += 1
    ) {
      if (turn > 1_000) throw new Error("The recorder asks without end.");
      this.answer(turn, breaks[turn % breaks.length]!);
      this.work(false);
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
  it("tries runs that reach every phase, apply every command and break every request", () => {
    const reached = new Set<string>();
    const applied = new Set<string>();
    const broken = new Set<string>();
    for (const one of fc.sample(run, settings))
      for (const { after, happening, todo } of played(one).taken) {
        reached.add(after.phase);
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
        world.play({ kind: "work", nothing: false });
        if (!worked && !world.timePasses())
          throw new Error(
            `Nothing ends the wait while "${world.state.phase}".`
          );
      }
    }));

  it("leaves a stretch of recording through the one wrap-up, with its time limit", () =>
    holds((one) => {
      for (const { before, after, todo } of played(one).taken) {
        if (before.phase !== "recording" || before.starting) continue;
        if (after.phase === "recording") continue;
        expect(after.phase).toBe("wrappingUp");
        expect(todo).toContainEqual({
          kind: "startTimeLimit",
          ms: WRAP_UP_LIMIT_MS,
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
