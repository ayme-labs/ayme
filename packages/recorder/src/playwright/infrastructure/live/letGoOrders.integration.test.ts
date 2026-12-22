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
const ELSEWHERE = "goes elsewhere";

type Situation = {
  /** What the person does, in this order. */
  person: PersonInput[];
  frame?: "same process" | "own process";
  /** The frame's process carries out nothing until the recorder is gone. */
  frameHangs?: true;
  /** What else happens, each once, at any moment. */
  also?: (typeof LIMIT | typeof HOLD_NO_MORE | typeof ELSEWHERE)[];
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
 * the person does once the recorder is gone. */
async function playOut(situation: Situation, choose: Choose) {
  const { also = [], stays = false } = situation;
  const chromium = new SteppedChromium(situation.frame);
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
  const steps = (): Step[] => [
    ...chromium.steps(),
    ...(inputs[0]
      ? chromium.person(inputs[0]).map(({ name, run }) => ({
          name,
          run: () => void (inputs.shift(), run()),
        }))
      : []),
    ...once(ELSEWHERE, () => chromium.navigate()),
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
          ...(stays ? [] : [{ name: LET_GO, run: letGo }]),
        ]
      : []),
    ...(recording === "ending"
      ? once(LIMIT, () => vi.advanceTimersByTime(5_000))
      : []),
  ];
  const order = await takeAll(steps, choose);
  const wrong = [
    ...(recording === (stays ? "on" : "over") ? [] : [`it is ${recording}`]),
    ...clicksWrong(situation, chromium, order.includes(LIMIT)),
  ];

  for (const document of chromium.documents.filter(({ gone }) => !gone))
    for (const id of ["after", "a", "b", "after", "a", "b"]) {
      const seen = document.seen.length;
      const at = chromium.idIn(document, id);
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

/** The person's clicks the page got more often than they were made, or
 * never. One may stay away, and its press come alone or in the next
 * document, where something cut in on it: a dialog, a document that loaded,
 * the 5 seconds, or a press of the person's while one passed on was down. */
function clicksWrong(
  { person }: Situation,
  chromium: SteppedChromium,
  limited: boolean
): string[] {
  const got = chromium.documents.flatMap((document) =>
    document.seen.map((event) => {
      const [type, id] = event.split(" ") as [string, string];
      return `${type} ${chromium.idIn(document, id)}`;
    })
  );
  const count = (list: string[], what: string) =>
    list.filter((one) => one === what).length;
  const cutIn =
    limited ||
    chromium.dialogsOpened > 0 ||
    chromium.navigations > 0 ||
    chromium.pressesOverlapped;
  const pressed = person.flatMap((input) =>
    "press" in input ? [input.press] : []
  );
  return [...new Set(pressed)].flatMap((id) => {
    const asked = count(pressed, id);
    const made = count(chromium.clicksMade, id);
    const clicks = count(got, `click ${id}`);
    const presses = count(got, `mousedown ${id}`);
    const wrong =
      clicks > asked || (!cutIn && (clicks < made || presses > asked));
    return wrong
      ? [
          `${id}: ${made} clicks made, ${presses} presses and ${clicks} clicks came`,
        ]
      : [];
  });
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
    person: [...click("frame.a"), ...click("a"), ...click("b")],
    frame: "own process",
    frameHangs: true,
    also: [LIMIT],
  },
  "a frame that hangs with a press no click follows": {
    person: [...click("frame.leaves"), ...click("a")],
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
const PUTS_BACK = [LET_GO, "new documents' start", "putBack main"];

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
  "a document that loads right after the last one was put back": {
    situation: { person: [], also: [ELSEWHERE] },
    order: [...PUTS_BACK, ELSEWHERE],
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
    fc.array(fc.nat({ max: 5_039 }), { minLength: 80, maxLength: 80 })
  );

  it.each(Object.entries(situations))(
    "gives the page every click once and holds none after: %s",
    (_, situation) =>
      fc.assert(
        fc.asyncProperty(choices, async (chosen) => {
          const next = chosen.values();
          const { wrong, order } = await playOut(
            situation,
            (open) => (next.next().value ?? 0) % open.length
          );
          expect(wrong, order.join(" | ")).toEqual([]);
        }),
        settings
      )
  );
});
