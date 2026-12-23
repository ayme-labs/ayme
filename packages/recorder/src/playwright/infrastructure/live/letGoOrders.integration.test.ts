import { Effect, ManagedRuntime, Queue } from "effect";
import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  settle,
  SteppedChromium,
  type PersonInput,
  type Step,
} from "../../../../testing/playwright/steppedChromium";
import { RecordedBrowser } from "../../../session/application";
import type { BrowserRequest, InputId } from "../../../session/domain";
import { stockBrowser } from "./stockBrowser";

// Once the recorder lets a running browser go, nothing is left to pass on
// what a page still holds. Whether a page keeps an input then is a matter of
// order: the gate's timers, what it tells, the calls that put a page back and
// the person's own clicks. A real browser gives most orders only now and
// then, so these tests go through them on a browser that does one step at a
// time (steppedChromium.ts), with the real gate and the real adapter.

const attached = vi.hoisted(() => ({ to: undefined as unknown }));
vi.mock("@ayme-dev/browser", async (actual) => ({
  ...(await actual<typeof import("@ayme-dev/browser")>()),
  projectPlaywright: () => Effect.succeed({ version: "1.66.0" }),
  browser: () => Effect.sync(() => ({ playwrightBrowser: attached.to })),
}));

const LET_GO = "let go";
const LIMIT = "5 seconds pass";
const HOLD_NO_MORE = "ask to hold no more";
const HOLD = "ask to hold";
const ELSEWHERE = "goes elsewhere";
const TAB_ELSEWHERE = "tab goes elsewhere";

type Situation = {
  /** What the person does, in this order. */
  person: PersonInput[];
  frame?: "same process" | "own process";
  /** The frame's process carries out nothing until the recorder is gone. */
  frameHangs?: true;
  /** The tab has a frame, which loads after it. */
  tabFrame?: true;
  /** What else happens, each once, at any moment. */
  also?: (
    | typeof LIMIT
    | typeof HOLD_NO_MORE
    | typeof HOLD
    | typeof ELSEWHERE
    | typeof TAB_ELSEWHERE
  )[];
  /** A Stop: the recorder stays on the page. */
  stays?: true;
};

const click = (id: string, count = 1): PersonInput[] => [
  { press: id, count },
  { release: true, count },
];

/** Says which of the steps open now comes next, by its place among them. */
type Choose = (open: string[]) => number;

beforeEach(() => {
  // The limits, and no more: the page's timers are the browser's.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
});

/** Takes the steps of one order until nothing is left to do, then clicks as
 * the person does once the recorder is gone. `from`: the step at which it
 * lets go, and the first at which what else happens may, both sooner when
 * nothing else is left; without them, `choose` says. */
async function playOut(
  situation: Situation,
  choose: Choose,
  from?: { letGo: number; also: number }
) {
  const { also = [], stays = false } = situation;
  const chromium = new SteppedChromium(situation.frame, situation.tabFrame);
  attached.to = chromium.browser;
  const recorder = ManagedRuntime.make(
    stockBrowser({ projectDir: "", cdpEndpoint: "http://127.0.0.1:1" })
  );
  let browser: RecordedBrowser["Service"] | undefined;
  void recorder.runPromise(RecordedBrowser).then((is) => (browser = is));
  await settle();
  await takeAll(() => chromium.steps());
  const { ask, signals } = browser!;
  /** The inputs told of that the recorder has not asked for yet. */
  const toAsk: InputId[] = [];
  recorder.runFork(
    Queue.take(signals).pipe(
      Effect.tap((signal) =>
        Effect.sync(() => {
          if (signal.kind !== "inputHeld") return;
          const { held } = signal;
          if (held?.kind === "click" && held.reachedAt !== undefined) return;
          toAsk.push(signal.input);
        })
      ),
      Effect.forever
    )
  );
  const request = (what: BrowserRequest) =>
    void recorder.runPromise(ask(what)).catch(() => {});
  request({ kind: "holdInputs", on: true });
  await settle();
  await takeAll(() => chromium.steps());
  chromium.attached();
  chromium.frameHangs = situation.frameHangs === true;

  const inputs = [...situation.person];
  const left = new Set<string>(also);
  let recording: "on" | "ending" | "over" = "on";
  const letGo = () => {
    recording = "ending";
    chromium.letGo();
    void recorder.dispose().then(() => {
      recording = "over";
      chromium.disconnect();
      chromium.frameHangs = false;
    });
  };
  const once = (name: string, run: () => void): Step[] =>
    left.has(name)
      ? [{ name, run: () => void (left.delete(name), run()) }]
      : [];
  let taken = 0;
  const steps = (): Step[] => {
    const open = openSteps();
    if (!from) return open;
    const at = taken++;
    const now = open.filter(
      ({ name }) => name !== LET_GO && (at >= from.also || !left.has(name))
    );
    const letsGo = open.filter(({ name }) => name === LET_GO);
    if (letsGo.length > 0 && (at >= from.letGo || now.length === 0))
      return letsGo;
    return now.length > 0 ? now : open;
  };
  const openSteps = (): Step[] => [
    ...chromium.steps(),
    ...(inputs[0]
      ? chromium.person(inputs[0]).map(({ name, run }) => ({
          name,
          run: () => void (inputs.shift(), run()),
        }))
      : []),
    ...once(ELSEWHERE, () => chromium.page.navigate()),
    ...(chromium.tab?.main
      ? once(TAB_ELSEWHERE, () => chromium.tab!.navigate())
      : []),
    ...(recording === "on"
      ? [
          ...(toAsk.length
            ? [
                {
                  name: "ask to pass on",
                  run: () => request({ kind: "passOn", input: toAsk.shift()! }),
                },
              ]
            : []),
          ...once(HOLD_NO_MORE, () =>
            request({ kind: "holdInputs", on: false })
          ),
          ...once(HOLD, () => request({ kind: "holdInputs", on: true })),
          ...(stays ? [] : [{ name: LET_GO, run: letGo }]),
        ]
      : []),
    ...(recording === "ending"
      ? once(LIMIT, () => vi.advanceTimersByTime(5_000))
      : []),
  ];
  const order = await takeAll(steps, choose);
  // A known limit: a tab that loads in the last moment before the connection
  // closes, which a browser gives about a millisecond for.
  const reached = chromium.documents.filter(({ page }) => !page.neverTold);
  const wrong = [
    ...(recording === (stays ? "on" : "over") ? [] : [`it is ${recording}`]),
    ...reached.flatMap((document) =>
      clicksWrong(chromium, document, order.includes(LIMIT))
    ),
    ...pressesWrong(situation, chromium, order.includes(LIMIT)),
    ...landedElsewhere(chromium),
  ];

  for (const document of reached.filter(({ gone }) => !gone))
    for (const id of ["after", "a", "b", "after", "a", "b"]) {
      const seen = document.seen.length;
      const at = chromium.nameOf(document, id);
      for (const input of click(at)) {
        for (const { run } of chromium.person(input)) run();
        await settle();
        await takeAll(steps);
      }
      const got = document.seen.slice(seen).join(", ");
      const all = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];
      if (got !== all.map((type) => `${type} ${id}`).join(", "))
        wrong.push(`a later click on ${at} gave ${got || "nothing"}`);
    }
  if (stays) {
    letGo();
    await takeAll(steps);
  }
  return { wrong, order };
}

/** Takes steps until none is left, and says which. */
async function takeAll(steps: () => Step[], choose: Choose = () => 0) {
  const taken: string[] = [];
  for (let open = steps(); open.length > 0; open = steps()) {
    if (taken.length > 300) throw new Error(`No end: ${taken.join(" | ")}`);
    const next = open[choose(open.map(({ name }) => name))]!;
    taken.push(next.name);
    await next.run();
    await settle();
  }
  return taken;
}

const count = (list: readonly string[], what: string) =>
  list.filter((one) => one === what).length;
/** Without those on the body: the browser makes one of a press and a release
 * on two buttons, so of two clicks that met, and the person gave none there. */
const clicksOn = ({ seen }: SteppedChromium["documents"][number]) =>
  seen.flatMap((event) =>
    event.startsWith("click ") && event !== "click body" ? [event.slice(6)] : []
  );

/** The person's clicks on a document that never came, or came in another
 * order than they were given. One may stay away for what cut in on it: its
 * document is gone, the 5 seconds were over, a dialog of its page was open as
 * it let go, or a press of the person's met one passed on, one click each. */
function clicksWrong(
  { nameOf }: SteppedChromium,
  document: SteppedChromium["documents"][number],
  limited: boolean
): string[] {
  const { made, page } = document;
  const came = clicksOn(document);
  const ids = made.map(({ id }) => id);
  const missing = [...new Set(ids)].flatMap((id) =>
    Array<string>(Math.max(0, count(ids, id) - count(came, id))).fill(id)
  );
  const mayMiss =
    document.gone || limited || page.dialogCutIn ? Infinity : page.overlaps;
  // One the gate let through may come before those it held.
  const held = made.flatMap(({ id, taken }) => (taken ? [id] : []));
  const places = came.map((id) => held.indexOf(id)).filter((at) => at >= 0);
  const inOrder = places.every(
    (at, nth) => nth === 0 || places[nth - 1]! <= at
  );
  return [
    ...(missing.length > mayMiss
      ? [`never came: ${missing.map((id) => nameOf(document, id)).join(", ")}`]
      : []),
    ...(inOrder || page.overlaps > 0
      ? []
      : [`held as ${held.join(", ")}, came as ${came.join(", ")}`]),
  ];
}

/** The elements pressed or clicked more often than the person did. A press
 * can come alone, or in the next document, where a dialog, a document that
 * loaded, the 5 seconds or a press of the person's cut in on its click. */
function pressesWrong(
  { person }: Situation,
  { documents, dialogsOpened, navigations, nameOf }: SteppedChromium,
  limited: boolean
): string[] {
  const got = documents.flatMap((document) =>
    document.seen.map((event) => {
      const [type, id] = event.split(" ") as [string, string];
      return `${type} ${nameOf(document, id)}`;
    })
  );
  const cutIn =
    limited ||
    dialogsOpened > 0 ||
    navigations > 0 ||
    documents.some(({ page }) => page.overlaps > 0);
  const given = person.flatMap((input) =>
    "press" in input ? [input.press] : []
  );
  return [...new Set(given)].flatMap((id) => {
    const clicks = count(got, `click ${id}`);
    const presses = count(got, `mousedown ${id}`);
    const most = count(given, id);
    return clicks > most || (!cutIn && presses > most)
      ? [
          `${id}: given ${most} times, ${presses} presses and ${clicks} clicks came`,
        ]
      : [];
  });
}

/** The clicks a document got that the person gave another: only one whose
 * document went just before its press came may (`clicksOvertaken`). */
function landedElsewhere({
  documents,
  clicksOvertaken,
}: SteppedChromium): string[] {
  const strays = documents.flatMap((document) => {
    const made = document.made.map(({ id }) => id);
    const came = clicksOn(document);
    return [...new Set(came)].flatMap((id) =>
      count(came, id) > count(made, id) ? [`${id} in ${document.name}`] : []
    );
  });
  return strays.length > clicksOvertaken
    ? [`came to a document it was not given to: ${strays.join(", ")}`]
    : [];
}

const situations: Record<string, Situation> = {
  "one click": { person: click("a") },
  "two clicks": { person: [...click("a"), ...click("b")] },
  "a double click": { person: [...click("a"), ...click("a", 2)] },
  "a key between two clicks": {
    person: [...click("a"), { key: "Escape" }, ...click("b")],
  },
  "a press no click follows": { person: click("leaves") },
  "a click, then a press no click follows": {
    person: [...click("a"), ...click("leaves")],
  },
  "a press no click follows, then a click": {
    person: [...click("leaves"), ...click("a")],
  },
  "clicks after the pages were asked to hold no more": {
    person: [...click("a"), ...click("leaves"), ...click("b")],
    also: [HOLD_NO_MORE],
  },
  "a click in the page and one in its frame": {
    person: [...click("a"), ...click("frame.b")],
    frame: "same process",
  },
  "a press in a frame no click follows": {
    person: [...click("frame.leaves"), ...click("a")],
    frame: "same process",
  },
  "clicks on a frame with a process of its own": {
    person: [...click("a"), ...click("frame.b"), ...click("frame.leaves")],
    frame: "own process",
  },
  "a click that opens a dialog": {
    person: [...click("asks"), ...click("a")],
  },
  "a double click that opens a dialog": {
    person: [...click("asks"), ...click("asks", 2)],
  },
  "a dialog, then a press no click follows": {
    person: [...click("asks"), ...click("leaves")],
  },
  "a dialog opened from a frame": {
    person: [...click("frame.asks"), ...click("a")],
    frame: "own process",
  },
  "a click on a link": { person: [...click("link"), ...click("a")] },
  "a document that loads meanwhile": {
    person: click("a"),
    also: [ELSEWHERE],
  },
  "a document that loads once the pages were asked to hold no more": {
    person: [...click("a"), ...click("b")],
    also: [ELSEWHERE, HOLD_NO_MORE],
  },
  "a dialog on a page with a frame": {
    person: [...click("asks"), ...click("frame.a")],
    frame: "same process",
  },
  "a tab that opens": { person: click("opens") },
  "a tab that opens with clicks still held": {
    person: [...click("opens"), ...click("a"), ...click("b")],
  },
  "a tab that opens, and clicks on it": {
    person: [...click("opens"), ...click("tab.a"), ...click("tab.b")],
  },
  "a tab that opens, and a press on it no click follows": {
    person: [...click("opens"), ...click("tab.leaves"), ...click("a")],
  },
  "a tab that opens once the pages were asked to hold no more": {
    person: [...click("opens"), ...click("a")],
    also: [HOLD_NO_MORE],
  },
  "a tab that goes elsewhere": {
    person: [...click("opens"), ...click("a"), ...click("b")],
    also: [TAB_ELSEWHERE],
  },
  "a tab with a frame": {
    person: [...click("opens"), ...click("a"), ...click("tabframe.a")],
    tabFrame: true,
  },
  "a dialog on a tab": {
    person: [...click("opens"), ...click("tab.asks"), ...click("a")],
  },
  "a tab too slow for the limit": {
    person: [...click("opens"), ...click("a"), ...click("tab.a")],
    also: [LIMIT],
  },
  "a page too slow for the limit": {
    person: [...click("a"), ...click("b")],
    also: [LIMIT],
  },
  "a page too slow for the limit, and a press no click follows": {
    person: [...click("a"), ...click("leaves")],
    also: [LIMIT],
  },
  "a dialog at the limit": {
    person: [...click("asks"), ...click("a")],
    also: [LIMIT],
  },
  "a frame that hangs": {
    person: [...click("a"), ...click("b"), ...click("frame.a")],
    frame: "own process",
    frameHangs: true,
    also: [LIMIT],
  },
  "a frame that hangs with a press no click follows": {
    person: [...click("a"), ...click("frame.leaves")],
    frame: "own process",
    frameHangs: true,
    also: [LIMIT],
  },
  "a Stop": {
    person: [...click("a"), ...click("leaves"), ...click("b")],
    also: [HOLD_NO_MORE],
    stays: true,
  },
};

const HOLDS_A = ["press a", "told press", "release", "told click"];
const HOLDS_B = ["press b", "told press", "release", "told click"];
const PASSES_ON = ["ask to pass on", "openGate main", "answer openGate main"];
const OPENS_TAB = [
  "press opens",
  "told press",
  "release",
  "told click",
  ...PASSES_ON,
  "pressGate main",
  "answer pressGate main",
  "sent press",
  "answer sent press",
  "sent release",
  "answer sent release",
  "closeGate main",
  "answer closeGate main",
];
const PUTS_BACK = [LET_GO, "new documents' start main", "putBack main"];

/** Orders that once left a click behind or a page holding, step by step: past
 * the last one named, the first step open is taken. */
const known: Record<string, { situation: Situation; order: string[] }> = {
  "two clicks held as it lets go": {
    situation: { person: [...click("a"), ...click("b")] },
    order: [...HOLDS_A, ...HOLDS_B, LET_GO],
  },
  "a click made as it lets go, with one held before": {
    situation: { person: [...click("a"), ...click("b")] },
    order: [...HOLDS_A, LET_GO, ...HOLDS_B],
  },
  "a click passed on past the limit, with one more held": {
    situation: { person: [...click("a"), ...click("b")], also: [LIMIT] },
    order: [
      ...HOLDS_A,
      ...HOLDS_B,
      ...PASSES_ON,
      "pressGate main",
      "answer pressGate main",
      "sent press",
      ...PUTS_BACK,
      LIMIT,
    ],
  },
  "a press with no click, noticed once the page was put back": {
    situation: { person: click("leaves") },
    order: ["press leaves", "release", ...PUTS_BACK, "timer main"],
  },
  "a click told of once the page was put back": {
    situation: { person: click("a") },
    order: ["press a", "release", ...PUTS_BACK, "told press", "told click"],
  },
  "a tab that loads after the pages were put back": {
    situation: { person: [...click("opens"), ...click("a")] },
    order: [...OPENS_TAB, ...HOLDS_A, ...PUTS_BACK, "tab loads"],
  },
  "a tab that goes elsewhere just before the connection closes": {
    situation: { person: click("opens"), also: [TAB_ELSEWHERE] },
    order: [
      ...OPENS_TAB,
      LET_GO,
      "tab loads",
      "tab opens",
      "new documents' start main",
      "putBack main",
      "new documents' start tab",
      "putBack tab",
      "answer Page.enable",
      "answer new documents' start main",
      "answer putBack main",
      "answer new documents' start tab",
      "answer putBack tab",
      "putBack main",
      TAB_ELSEWHERE,
    ],
  },
  "a tab that goes elsewhere while the page hangs, until the limit": {
    situation: { person: click("opens"), also: [TAB_ELSEWHERE, LIMIT] },
    order: [
      ...OPENS_TAB,
      "tab loads",
      "tab opens",
      "answer Page.enable",
      LET_GO,
      "putBack tab",
      "answer putBack tab",
      TAB_ELSEWHERE,
      "navigated",
      LIMIT,
    ],
  },
  "a document that loads right after the last one was put back": {
    situation: { person: [], also: [ELSEWHERE] },
    order: [...PUTS_BACK, ELSEWHERE],
  },
  "pages asked to hold right before it lets go": {
    situation: { person: [], also: [HOLD] },
    order: [HOLD, LET_GO],
  },
  "a click passed on that the limit cuts short": {
    situation: { person: click("a"), also: [LIMIT] },
    order: [...HOLDS_A, ...PASSES_ON, LET_GO, LIMIT],
  },
};

describe("letting go, in an order that once failed", () => {
  it.each(Object.entries(known))(
    "gives the page every click once and holds none after: %s",
    async (_, { situation, order }) => {
      const left = [...order];
      const played = await playOut(situation, (open) => {
        const next = left.shift();
        if (next === undefined) return 0;
        const at = open.indexOf(next);
        if (at < 0) throw new Error(`No "${next}" among: ${open.join(", ")}`);
        return at;
      });
      expect(left).toEqual([]);
      expect(played.wrong, played.order.join(" | ")).toEqual([]);
    }
  );
});

// 150 orders of one situation take half a second alone, but many times that
// on a CI machine that runs every package's tests at once.
describe("letting go, in any order", { timeout: 60_000 }, () => {
  // Fixed, so CI and every local run try the same orders.
  const settings = { seed: 1, numRuns: 150 };
  /** Which step comes next, for as many as an order takes: past the last,
   * the first one open does. */
  const choices = fc.noBias(
    fc.array(fc.nat({ max: 5_039 }), { minLength: 100, maxLength: 100 })
  );
  /** Late enough for a click to be on its way in many of the orders. */
  const step = fc.noBias(fc.nat({ max: 30 }));

  it.each(Object.entries(situations))(
    "gives the page every click once and holds none after: %s",
    (_, situation) =>
      fc.assert(
        fc.asyncProperty(choices, step, step, async (chosen, letGo, also) => {
          const next = chosen.values();
          const { wrong, order } = await playOut(
            situation,
            (open) => (next.next().value ?? 0) % open.length,
            { letGo, also }
          );
          expect(wrong, order.join(" | ")).toEqual([]);
        }),
        settings
      )
  );
});
