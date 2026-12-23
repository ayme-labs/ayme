import { describe, expect, it } from "vitest";

import {
  actedOnIndex,
  ancestorChain,
  arrivingEvent,
  clickHeld,
  clickOnPressed,
  clickSelectsText,
  clickUntouched,
  elementName,
  heldButton,
  gateStartsOn,
  impliedRole,
  innermost,
  keyHeld,
  keyRoute,
  letThroughUpTo,
  mouseRoute,
  keyTarget,
  leftAlone,
  modifierMask,
  modifiersOf,
  namedByContent,
  ownRefOf,
  pressedElements,
  reachesPlaywright,
  recordedAsPress,
  recordersOwn,
  replayed,
  replayedEffect,
  sameJson,
  strayClickUntouched,
  withRules,
  type ElementFacts,
  type KeyFacts,
} from "./pageRules";

// The rules the gate decides by, in Node. The page runs the same functions:
// `withRules` sends them with the gate. The compatibility suite checks, per
// Playwright version, that the key rule is Playwright's.

const key = (facts: Partial<KeyFacts>): KeyFacts => ({
  key: "a",
  code: "KeyA",
  ctrl: false,
  alt: false,
  meta: false,
  shift: false,
  target: "input",
  mac: false,
  ...facts,
});

describe("which key Playwright records as a press, not as typing", () => {
  it.each<[string, Partial<KeyFacts>, boolean]>([
    ["a letter in a field is typing", {}, false],
    ["a letter in a text area is typing", { target: "textarea" }, false],
    ["a letter on the page is a press", { target: "other" }, true],
    ["a letter with Control is a press", { ctrl: true }, true],
    ["a letter with Alt is a press", { alt: true }, true],
    ["a letter with Meta is a press", { meta: true }, true],
    [
      "a capital letter typed with Shift is typing",
      { key: "A", shift: true },
      false,
    ],
    ["Enter in a field is a press", { key: "Enter", code: "Enter" }, true],
    [
      "Enter on the page is a press",
      { key: "Enter", code: "Enter", target: "other" },
      true,
    ],
    [
      "Enter in a text area is typing",
      { key: "Enter", code: "Enter", target: "textarea" },
      false,
    ],
    [
      "Enter in an editable element is typing",
      { key: "Enter", code: "Enter", target: "contentEditable" },
      false,
    ],
    ["Tab is a press", { key: "Tab", code: "Tab" }, true],
    ["an arrow key is a press", { key: "ArrowDown", code: "ArrowDown" }, true],
    ["Backspace is typing", { key: "Backspace", code: "Backspace" }, false],
    ["Delete is typing", { key: "Delete", code: "Delete" }, false],
    ["AltGraph is typing", { key: "AltGraph", code: "AltRight" }, false],
    [
      "@ typed as Alt+L is typing",
      { key: "@", code: "KeyL", alt: true },
      false,
    ],
    [
      "@ typed elsewhere on the page is a press",
      { key: "@", code: "Digit2", target: "other" },
      true,
    ],
    [
      "pasting with Control+V off a Mac is typing",
      { key: "v", ctrl: true },
      false,
    ],
    [
      "Control+V on a Mac is a press",
      { key: "v", ctrl: true, mac: true },
      true,
    ],
    [
      "pasting with Meta+V on a Mac is typing",
      { key: "v", meta: true, mac: true },
      false,
    ],
    ["Meta+V off a Mac is a press", { key: "v", meta: true }, true],
    [
      "pasting with Shift+Insert off a Mac is typing",
      { key: "Insert", code: "Insert", shift: true },
      false,
    ],
    [
      "Shift+Insert on a Mac is a press",
      { key: "Insert", code: "Insert", shift: true, mac: true },
      true,
    ],
    ["Insert alone is a press", { key: "Insert", code: "Insert" }, true],
    [
      "an L on the page is a press",
      { key: "l", code: "KeyL", target: "other" },
      true,
    ],
    [
      "an arrow key with Shift is a press",
      { key: "ArrowDown", code: "ArrowDown", shift: true },
      true,
    ],
  ])("%s", (_, facts, press) => {
    expect(recordedAsPress(key(facts))).toBe(press);
  });
});

describe("what kind of target a key goes to", () => {
  it.each<[string, Parameters<typeof keyTarget>[0], KeyFacts["target"]]>([
    ["nothing", null, "other"],
    ["a field", { nodeName: "INPUT", isContentEditable: false }, "input"],
    [
      "a text area",
      { nodeName: "TEXTAREA", isContentEditable: false },
      "textarea",
    ],
    [
      "an editable element",
      { nodeName: "DIV", isContentEditable: true },
      "contentEditable",
    ],
    ["a button", { nodeName: "BUTTON", isContentEditable: false }, "other"],
  ])("%s", (_, target, kind) => {
    expect(keyTarget(target)).toBe(kind);
  });
});

describe("which click the gate holds back", () => {
  const button = { nodeName: "BUTTON", inputType: "" };

  it("holds the left button's click on an element", () => {
    expect(
      clickHeld({ type: "click", button: 0, detail: 1, target: button })
    ).toBe(true);
    expect(
      clickHeld({ type: "click", button: 0, detail: 2, target: button })
    ).toBe(true);
  });

  it("leaves other buttons, a click with no count, and targets Playwright leaves alone to the page", () => {
    expect(
      clickHeld({ type: "click", button: 2, detail: 1, target: button })
    ).toBe(false);
    expect(
      clickHeld({ type: "click", button: 1, detail: 1, target: button })
    ).toBe(false);
    // A key's or a label's click.
    expect(
      clickHeld({ type: "click", button: 0, detail: 0, target: button })
    ).toBe(false);
    expect(
      clickHeld({
        type: "click",
        button: 0,
        detail: 1,
        target: { nodeName: "SELECT", inputType: "" },
      })
    ).toBe(false);
    expect(
      clickHeld({ type: "click", button: 0, detail: 1, target: null })
    ).toBe(false);
  });
});

describe("which click the gate lets reach the page untouched, and only tells of", () => {
  it("lets a click that went to another element than the one under the pointer through, since sent on again it would reach that one", () => {
    expect(clickUntouched({ underPointer: false, waiting: 0 })).toBe(true);
  });

  it("holds a click that went to the element under the pointer", () => {
    expect(clickUntouched({ underPointer: true, waiting: 0 })).toBe(false);
  });

  it("holds any click while an input it held still waits to be passed on, so that none reaches the page before it", () => {
    expect(clickUntouched({ underPointer: false, waiting: 1 })).toBe(false);
  });
});

describe("the element under a point, through open shadow roots", () => {
  // Each element names the one at the point inside its shadow root.
  const inside =
    (within: Record<string, string | null>) =>
    (element: string): string | null =>
      within[element] ?? null;

  it("is the document's own when that has no shadow root", () => {
    expect(innermost("button", inside({}))).toBe("button");
  });

  it("is the one inside a shadow root, and inside that one's", () => {
    expect(
      innermost("host", inside({ host: "inner-host", "inner-host": "button" }))
    ).toBe("button");
  });

  it("is the host when its shadow root gives the host itself at the point", () => {
    expect(innermost("host", inside({ host: "host" }))).toBe("host");
  });

  it("is none where the document has none", () => {
    expect(innermost<string>(null, inside({}))).toBeNull();
  });
});

describe("whether a page's calls reach Playwright", () => {
  const stringify = (value: unknown) => JSON.stringify(value);
  /** The function Playwright gives the page to call. */
  const binding = () => {};
  const reaches = (write: (value: unknown) => string) =>
    reachesPlaywright(write, JSON.parse, binding);
  /** Runs `check` while `proto` has this `toJSON`. */
  const withToJSON = (
    proto: object,
    toJSON: (this: unknown) => unknown,
    check: () => void
  ) => {
    const before = Object.getOwnPropertyDescriptor(proto, "toJSON");
    Object.defineProperty(proto, "toJSON", {
      configurable: true,
      value: toJSON,
    });
    try {
      check();
    } finally {
      // Dates have a toJSON of their own, which later tests still need.
      if (before) Object.defineProperty(proto, "toJSON", before);
      else delete (proto as { toJSON?: unknown }).toJSON;
    }
  };

  it("holds while the page's JSON.stringify writes what Playwright reads back, however it lays the text out", () => {
    expect(reaches(stringify)).toBe(true);
    expect(reaches((value) => JSON.stringify(value, null, 2))).toBe(true);
  });

  it("holds while the page's JSON.stringify adds to the call what Playwright does not read", () => {
    expect(
      reaches((value) => JSON.stringify({ ...(value as object), extra: 1 }))
    ).toBe(true);
  });

  it("holds, as it cannot tell, when the parser it reads back with was replaced too", () => {
    const throwing = () => {
      throw new Error("tampered JSON.parse");
    };
    expect(reachesPlaywright(stringify, throwing, binding)).toBe(true);
    expect(
      reachesPlaywright(
        (value) => JSON.stringify(value, null, 2),
        throwing,
        binding
      )
    ).toBe(true);
    expect(reachesPlaywright(stringify, () => ({}), binding)).toBe(true);
  });

  it("fails where the page has no function to call, as when it took the global Playwright keeps its bindings in", () => {
    for (const none of [undefined, {}])
      expect(reachesPlaywright(stringify, JSON.parse, none)).toBe(false);
  });

  it("fails for a JSON.stringify the page replaced, or one that writes no JSON", () => {
    expect(reaches(() => '{"tampered":true}')).toBe(false);
    expect(reaches(() => "tampered")).toBe(false);
  });

  it("fails for a JSON.stringify that empties the call it is given before it writes it", () => {
    expect(
      reaches((value) => {
        (value as { serializedArgs: unknown[] }).serializedArgs = [];
        return JSON.stringify(value);
      })
    ).toBe(false);
  });

  it("fails for a JSON.stringify that throws, whatever the parser: the call cannot be made", () => {
    const throwing = () => {
      throw new RangeError("Maximum call stack size exceeded");
    };
    expect(reaches(throwing)).toBe(false);
    expect(reachesPlaywright(throwing, () => null, binding)).toBe(false);
  });

  it("fails while arrays have a toJSON that writes them as a string, as Prototype.js 1.6 gives them", () => {
    withToJSON(
      Array.prototype,
      function (this: unknown) {
        return `[${(this as unknown[]).map((item) => JSON.stringify(item)).join(", ")}]`;
      },
      () => expect(reaches(stringify)).toBe(false)
    );
  });

  it("fails for an object toJSON that empties only the call itself, which it tells by its arguments", () => {
    withToJSON(
      Object.prototype,
      function (this: unknown) {
        return this && typeof this === "object" && "serializedArgs" in this
          ? {}
          : this;
      },
      () => expect(reaches(stringify)).toBe(false)
    );
  });

  it("holds while strings, numbers and dates have a toJSON: a call holds none of them as an object", () => {
    for (const proto of [String.prototype, Number.prototype, Date.prototype])
      withToJSON(
        proto,
        () => "tampered",
        () => expect(reaches(stringify)).toBe(true)
      );
  });
});

describe("whether two plain JSON values are the same", () => {
  it("holds for equal values, nested ones included, whatever the order of keys", () => {
    expect(sameJson(1, 1)).toBe(true);
    expect(sameJson(null, null)).toBe(true);
    expect(
      sameJson({ a: [1, { b: "c" }], d: 2 }, { d: 2, a: [1, { b: "c" }] })
    ).toBe(true);
  });

  it("fails for values of another kind, or with a key or an item more or less", () => {
    expect(sameJson(null, {})).toBe(false);
    expect(sameJson({}, null)).toBe(false);
    expect(sameJson("a", {})).toBe(false);
    expect(sameJson({}, "a")).toBe(false);
    expect(sameJson(1, "1")).toBe(false);
    expect(sameJson([1], { 0: 1 })).toBe(false);
    expect(sameJson({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameJson({ a: 1, b: 2 }, { a: 1 })).toBe(false);
    expect(sameJson([1, 2], [1])).toBe(false);
    expect(sameJson({ a: { b: 1 } }, { a: { b: 2 } })).toBe(false);
    expect(sameJson(1, {})).toBe(false);
    expect(sameJson({}, 1)).toBe(false);
    expect(sameJson({ a: 1, b: 2 }, { a: 1, b: 3 })).toBe(false);
  });
});

describe("which right-click the gate holds back", () => {
  const button = { nodeName: "BUTTON", inputType: "" };

  it("holds the right button's context menu event, which Playwright records a right-click by, whatever its count", () => {
    expect(
      clickHeld({ type: "contextmenu", button: 2, detail: 0, target: button })
    ).toBe(true);
    expect(
      clickHeld({ type: "contextmenu", button: 2, detail: 1, target: button })
    ).toBe(true);
  });

  it("leaves a context menu a key opened, and one on a target Playwright leaves alone, to the page", () => {
    expect(
      clickHeld({ type: "contextmenu", button: 0, detail: 0, target: button })
    ).toBe(false);
    expect(
      clickHeld({
        type: "contextmenu",
        button: 2,
        detail: 0,
        target: { nodeName: "SELECT", inputType: "" },
      })
    ).toBe(false);
  });
});

describe("which middle click the gate holds back", () => {
  const button = { nodeName: "BUTTON", inputType: "" };

  it("holds the middle button's auxclick, which Playwright records a middle click by", () => {
    expect(
      clickHeld({ type: "auxclick", button: 1, detail: 1, target: button })
    ).toBe(true);
  });

  it("leaves a right-click's auxclick, which Playwright does not record, and a target it leaves alone, to the page", () => {
    expect(
      clickHeld({ type: "auxclick", button: 2, detail: 1, target: button })
    ).toBe(false);
    expect(
      clickHeld({
        type: "auxclick",
        button: 1,
        detail: 1,
        target: { nodeName: "SELECT", inputType: "" },
      })
    ).toBe(false);
  });

  it("names the button of a held click by the event it is held by", () => {
    expect(heldButton("auxclick")).toBe("middle");
    expect(heldButton("contextmenu")).toBe("right");
    expect(heldButton("click")).toBeUndefined();
  });

  it("sends a middle click on so that its auxclick reaches the page", () => {
    expect(arrivingEvent("middle")).toBe("auxclick");
    expect(arrivingEvent("right")).toBe("contextmenu");
    expect(arrivingEvent(undefined)).toBe("click");
    expect(
      mouseRoute(
        { trusted: true, type: "auxclick", button: 1 },
        { picking: false, replayed: false, on: true, holding: true }
      )
    ).toBe("click");
  });
});

describe("which targets the gate leaves alone", () => {
  it.each<[string, Parameters<typeof leftAlone>[0], boolean]>([
    ["no element", null, true],
    [
      "the recorder's toolbar",
      { nodeName: "AYME-RECORDER-TOOLBAR", inputType: "" },
      true,
    ],
    ["a native list", { nodeName: "SELECT", inputType: "" }, true],
    ["one of its options", { nodeName: "OPTION", inputType: "" }, true],
    ["a file input", { nodeName: "INPUT", inputType: "file" }, true],
    ["a colour picker", { nodeName: "INPUT", inputType: "color" }, true],
    ["a date picker", { nodeName: "INPUT", inputType: "date" }, true],
    [
      "a local date and time picker",
      { nodeName: "INPUT", inputType: "datetime-local" },
      true,
    ],
    ["a month picker", { nodeName: "INPUT", inputType: "month" }, true],
    ["a range", { nodeName: "INPUT", inputType: "range" }, true],
    ["a time picker", { nodeName: "INPUT", inputType: "time" }, true],
    ["a week picker", { nodeName: "INPUT", inputType: "week" }, true],
    ["a checkbox", { nodeName: "INPUT", inputType: "checkbox" }, false],
    ["a text field", { nodeName: "INPUT", inputType: "text" }, false],
    ["a button", { nodeName: "BUTTON", inputType: "" }, false],
  ])("%s", (_, target, alone) => {
    expect(leftAlone(target)).toBe(alone);
  });
});

describe("the modifiers held with an input", () => {
  it("lists them in a fixed order", () => {
    expect(
      modifiersOf({
        altKey: true,
        ctrlKey: true,
        metaKey: true,
        shiftKey: true,
      })
    ).toEqual(["Alt", "Control", "Meta", "Shift"]);
    expect(
      modifiersOf({
        altKey: false,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
      })
    ).toEqual(["Control"]);
    expect(
      modifiersOf({
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
      })
    ).toEqual([]);
  });
});

describe("which event is the click the gate sends on", () => {
  const passing = {
    x: 100,
    y: 50,
    detail: 2,
    sent: true,
    seen: [] as string[],
  };

  it("knows it by its place, within a pixel, and its count", () => {
    expect(
      replayed({ type: "click", x: 100.5, y: 49.5, detail: 2 }, passing)
    ).toBe(true);
    expect(replayed({ type: "click", x: 101, y: 50, detail: 2 }, passing)).toBe(
      false
    );
    expect(replayed({ type: "click", x: 100, y: 49, detail: 2 }, passing)).toBe(
      false
    );
    // The second press of a double click at the same place is the person's.
    expect(
      replayed({ type: "mousedown", x: 100, y: 50, detail: 1 }, passing)
    ).toBe(false);
  });

  it("takes a pointer event, which has no count, by its place", () => {
    expect(
      replayed({ type: "pointerdown", x: 100, y: 50, detail: 0 }, passing)
    ).toBe(true);
  });

  it("takes nothing before the click's press is sent: a press at its place then is the person's", () => {
    expect(
      replayed(
        { type: "pointerdown", x: 100, y: 50, detail: 0 },
        { ...passing, sent: false }
      )
    ).toBe(false);
  });

  it("takes one event of each type, and none when nothing is sent on", () => {
    expect(
      replayed(
        { type: "mouseup", x: 100, y: 50, detail: 2 },
        { ...passing, seen: ["mouseup"] }
      )
    ).toBe(false);
    expect(
      replayed({ type: "click", x: 100, y: 50, detail: 2 }, undefined)
    ).toBe(false);
  });

  it("lets only its click reach the page: its press and its release did already", () => {
    expect(replayedEffect("mousedown")).toBe("swallow");
    expect(replayedEffect("click")).toBe("arrive");
    expect(replayedEffect("mouseup")).toBe("stop");
    expect(replayedEffect("pointerdown")).toBe("stop");
  });

  it("lets only the context menu event of a right-click it sends on reach the page", () => {
    expect(replayedEffect("mousedown", "contextmenu")).toBe("swallow");
    expect(replayedEffect("contextmenu", "contextmenu")).toBe("arrive");
    expect(replayedEffect("mouseup", "contextmenu")).toBe("stop");
    expect(replayedEffect("auxclick", "contextmenu")).toBe("stop");
  });

  it("takes a context menu event, whose count browsers give apart, by its place", () => {
    expect(
      replayed({ type: "contextmenu", x: 100, y: 50, detail: 0 }, passing)
    ).toBe(true);
  });
});

describe("a page function sent with the rules it uses", () => {
  const double = (value: number) => value * 2;
  const quadruple = (value: number) => double(double(value));
  const main = (
    value: number,
    rules: { quadruple: (value: number) => number }
  ) => rules.quadruple(value);

  it("runs here with its rules", () => {
    expect(withRules(main, { quadruple }, [double])(3)).toBe(12);
  });

  it("is sent as text that holds its rules, and what they use, and needs nothing of this module", () => {
    const sent = withRules(main, { quadruple }, [double]);
    // As Playwright sends it: its text, called with the argument.
    const inPage = new Function(`return (${String(sent)})(5);`) as () => number;

    expect(inPage()).toBe(20);
  });

  it("is sent with each of several rules, and with none it does not need", () => {
    const add = (value: number) => value + 1;
    const both = (
      value: number,
      rules: {
        quadruple: (value: number) => number;
        add: (value: number) => number;
      }
    ) => rules.add(rules.quadruple(value));
    const sent = withRules(both, { quadruple, add }, [double]);
    const alone = withRules(
      (value: number, rules: { add: typeof add }) => rules.add(value),
      { add }
    );
    const run = (fn: (value: number) => number) =>
      (new Function(`return (${String(fn)})(2);`) as () => number)();

    expect(run(sent)).toBe(9);
    expect(run(alone)).toBe(3);
  });
});

describe("how the gate of a new document starts", () => {
  it("as the latest start said, and off when none did", () => {
    expect(gateStartsOn({ on: true })).toBe(true);
    expect(gateStartsOn({ on: false })).toBe(false);
    expect(gateStartsOn(undefined)).toBe(false);
  });
});

describe("what the gate does with a mouse event", () => {
  const trusted = { trusted: true, type: "click", button: 0 };
  const gate = { picking: false, replayed: false, on: true, holding: true };

  it("leaves an event no person gave alone", () => {
    expect(mouseRoute({ ...trusted, trusted: false }, gate)).toBe("ignore");
  });

  it("while Playwright picks, leaves events to it, and ends the pick on the left button's click", () => {
    const picking = { ...gate, picking: true };
    expect(mouseRoute(trusted, picking)).toBe("endPicking");
    expect(mouseRoute({ ...trusted, button: 2 }, picking)).toBe("ignore");
    expect(mouseRoute({ ...trusted, type: "mousedown" }, picking)).toBe(
      "ignore"
    );
  });

  it("lets an event of the click it sends on through", () => {
    expect(mouseRoute(trusted, { ...gate, replayed: true })).toBe("passOn");
  });

  it("only notes the button when it is off and holds nothing", () => {
    expect(mouseRoute(trusted, { ...gate, on: false, holding: false })).toBe(
      "noteOnly"
    );
  });

  it("handles a right-click's context menu event as a click", () => {
    expect(
      mouseRoute({ ...trusted, type: "contextmenu", button: 2 }, gate)
    ).toBe("click");
    expect(
      mouseRoute(
        { ...trusted, type: "contextmenu", button: 2 },
        { ...gate, on: false, holding: false }
      )
    ).toBe("noteOnly");
  });

  it("handles a click and a double click while it is on or still holds", () => {
    expect(mouseRoute(trusted, { ...gate, on: false })).toBe("click");
    expect(mouseRoute({ ...trusted, type: "dblclick" }, gate)).toBe(
      "doubleClick"
    );
  });

  // Issue #1529: a page can act on the press and take its element away, so
  // that no click follows. The gate notes each press of the left button, and
  // looks at the release for whether a click came of it.
  it("notes a press of the left button, and the release or cancel that ends it, while it is on or still holds", () => {
    expect(mouseRoute({ ...trusted, type: "pointerdown" }, gate)).toBe("press");
    expect(
      mouseRoute({ ...trusted, type: "pointerdown" }, { ...gate, on: false })
    ).toBe("press");
    expect(mouseRoute({ ...trusted, type: "mouseup" }, gate)).toBe("release");
    expect(
      mouseRoute({ ...trusted, type: "pointercancel", button: -1 }, gate)
    ).toBe("release");
  });

  // A page that cancels the pointerdown gets no mouseup: its pointerup is
  // the release. Another button's pointerup does not end the left press.
  it("takes the left button's pointerup for a release too", () => {
    expect(mouseRoute({ ...trusted, type: "pointerup" }, gate)).toBe("release");
    expect(mouseRoute({ ...trusted, type: "pointerup", button: 2 }, gate)).toBe(
      "noteOnly"
    );
  });

  it("only notes the button for another button's press, or when it is off and holds nothing", () => {
    expect(
      mouseRoute({ ...trusted, type: "pointerdown", button: 2 }, gate)
    ).toBe("noteOnly");
    expect(mouseRoute({ ...trusted, type: "mousedown" }, gate)).toBe(
      "noteOnly"
    );
    const off = { ...gate, on: false, holding: false };
    expect(mouseRoute({ ...trusted, type: "pointerdown" }, off)).toBe(
      "noteOnly"
    );
    expect(mouseRoute({ ...trusted, type: "mouseup" }, off)).toBe("noteOnly");
  });
});

describe("how the gate names a pressed element", () => {
  const facts = (given: Partial<ElementFacts>): ElementFacts => ({
    tag: "div",
    role: null,
    type: "",
    href: false,
    labelledBy: null,
    ariaLabel: null,
    title: null,
    alt: null,
    value: null,
    text: () => "",
    ...given,
  });

  it("names an element whose role takes its name from its content by its text, with its spaces as an accessible name has them", () => {
    expect(
      elementName(facts({ tag: "li", role: "option", text: () => " Paris\n " }))
    ).toEqual({ role: "option", name: "Paris" });
    expect(
      elementName(facts({ tag: "button", text: () => "Go   on" }))
    ).toEqual({ role: "button", name: "Go on" });
    expect(
      elementName(facts({ tag: "a", href: true, text: () => "Help" }))
    ).toEqual({ role: "link", name: "Help" });
    expect(elementName(facts({ tag: "h2", text: () => "Cart" }))).toEqual({
      role: "heading",
      name: "Cart",
    });
  });

  it("takes a label before the text, and the first role of several", () => {
    expect(
      elementName(facts({ tag: "button", ariaLabel: "Close", text: () => "x" }))
    ).toEqual({ role: "button", name: "Close" });
    expect(
      elementName(facts({ role: "menuitem button", text: () => "Copy" }))
    ).toEqual({ role: "menuitem", name: "Copy" });
  });

  it("takes what aria-labelledby names before aria-label, and passes over one that names no text", () => {
    const labelled = { tag: "button", ariaLabel: "Delete", text: () => "x" };
    expect(elementName(facts({ ...labelled, labelledBy: "Archive" }))).toEqual({
      role: "button",
      name: "Archive",
    });
    expect(elementName(facts({ ...labelled, labelledBy: " " }))).toEqual({
      role: "button",
      name: "Delete",
    });
  });

  it("passes over an aria-label or an input button's value that holds no text", () => {
    expect(
      elementName(facts({ tag: "button", ariaLabel: "", text: () => "Go" }))
    ).toEqual({ role: "button", name: "Go" });
    expect(
      elementName(facts({ tag: "button", ariaLabel: " ", text: () => "Go" }))
    ).toEqual({ role: "button", name: "Go" });
    // As Chromium names them: a submit or reset button by its default label,
    // a plain button by what comes next.
    expect(
      elementName(
        facts({ tag: "input", type: "submit", value: "", title: "Send" })
      )
    ).toEqual({ role: "button", name: "Submit" });
    expect(
      elementName(
        facts({ tag: "input", type: "reset", value: "", title: "Clear" })
      )
    ).toEqual({ role: "button", name: "Reset" });
    expect(
      elementName(
        facts({ tag: "input", type: "button", value: "", title: "Go" })
      )
    ).toEqual({ role: "button", name: "Go" });
  });

  it("names an input button by its value, an image by its alternative text, and anything by its title last", () => {
    expect(
      elementName(facts({ tag: "input", type: "submit", value: "Save" }))
    ).toEqual({ role: "button", name: "Save" });
    expect(elementName(facts({ tag: "img", alt: "Logo" }))).toEqual({
      role: "img",
      name: "Logo",
    });
    expect(elementName(facts({ tag: "span", title: "Tip" }))).toEqual({
      role: null,
      name: "Tip",
    });
  });

  it("gives a role that takes no name from its content only its label, and reads no text for it", () => {
    const unread = () => {
      throw new Error("The text was read.");
    };
    expect(elementName(facts({ tag: "li", text: unread }))).toEqual({
      role: "listitem",
      name: "",
    });
    expect(
      elementName(facts({ tag: "input", type: "text", text: unread }))
    ).toEqual({ role: "textbox", name: "" });
    expect(
      elementName(facts({ tag: "ul", ariaLabel: "Cities", text: unread }))
    ).toEqual({ role: "list", name: "Cities" });
  });

  it("gives an input's value as the name of an input button only, and an alternative text as the name of an image only", () => {
    expect(
      elementName(facts({ tag: "input", type: "text", value: "Paris" }))
    ).toEqual({ role: "textbox", name: "" });
    expect(
      elementName(facts({ tag: "span", alt: "Logo", title: "Tip" }))
    ).toEqual({ role: null, name: "Tip" });
  });

  // The roles of HTML-AAM's mapping of these elements, as Playwright's
  // snapshot names them.
  it.each([
    [{ tag: "a", href: true }, "link"],
    [{ tag: "area", href: true }, "link"],
    [{ tag: "a" }, null],
    [{ tag: "area" }, null],
    [{ tag: "input", type: "button" }, "button"],
    [{ tag: "input", type: "submit" }, "button"],
    [{ tag: "input", type: "reset" }, "button"],
    [{ tag: "input", type: "image" }, "button"],
    [{ tag: "input", type: "checkbox" }, "checkbox"],
    [{ tag: "input", type: "radio" }, "radio"],
    [{ tag: "input", type: "range" }, "slider"],
    [{ tag: "input", type: "email" }, "textbox"],
    [{ tag: "h1" }, "heading"],
    [{ tag: "h6" }, "heading"],
    [{ tag: "x-h1" }, null],
    [{ tag: "h1-title" }, null],
    [{ tag: "button" }, "button"],
    [{ tag: "select" }, "combobox"],
    [{ tag: "option" }, "option"],
    [{ tag: "textarea" }, "textbox"],
    [{ tag: "li" }, "listitem"],
    [{ tag: "ul" }, "list"],
    [{ tag: "ol" }, "list"],
    [{ tag: "img" }, "img"],
    [{ tag: "summary" }, "button"],
    [{ tag: "p" }, "paragraph"],
    [{ tag: "div" }, null],
  ] as const)("gives %o the role %s from its markup", (given, role) => {
    expect(impliedRole(facts(given))).toBe(role);
  });

  // WAI-ARIA's roles that take their name from their content, of those a
  // person presses.
  it.each([
    ["button", true],
    ["cell", true],
    ["checkbox", true],
    ["columnheader", true],
    ["gridcell", true],
    ["heading", true],
    ["link", true],
    ["menuitem", true],
    ["menuitemcheckbox", true],
    ["menuitemradio", true],
    ["option", true],
    ["radio", true],
    ["row", true],
    ["rowheader", true],
    ["switch", true],
    ["tab", true],
    ["tooltip", true],
    ["treeitem", true],
    ["listitem", false],
    ["list", false],
    ["listbox", false],
    ["textbox", false],
    ["combobox", false],
    ["img", false],
    ["slider", false],
  ] as const)("names the role %s by its content: %s", (role, byContent) => {
    expect(namedByContent(role)).toBe(byContent);
  });

  it("names a paragraph by its role and carries its own text, with its spaces as a read has them, since it has no name to tell it by", () => {
    expect(
      elementName(facts({ tag: "p", text: () => " The quick\n brown fox. " }))
    ).toEqual({ role: "paragraph", name: "", text: "The quick brown fox." });
    expect(
      elementName(facts({ tag: "div", role: "paragraph", text: () => "Hi" }))
    ).toEqual({ role: "paragraph", name: "", text: "Hi" });
  });

  it("names nothing that has neither a role nor a name, as a link with no address", () => {
    const unread = () => {
      throw new Error("The text was read.");
    };
    expect(elementName(facts({ text: unread }))).toBeNull();
    expect(elementName(facts({ tag: "a", text: unread }))).toBeNull();
  });

  it("names the pressed element and those above it, nearest first, leaving out what it cannot name, and stops at the body", () => {
    type Node = { facts: ElementFacts; up: Node | null };
    const body: Node = { facts: facts({ tag: "body" }), up: null };
    const list: Node = {
      facts: facts({ tag: "ul", role: "listbox", ariaLabel: "Cities" }),
      up: body,
    };
    const option: Node = {
      facts: facts({ tag: "li", role: "option", text: () => "Paris" }),
      up: list,
    };
    const span: Node = { facts: facts({ tag: "span" }), up: option };

    expect(
      pressedElements(
        span,
        (node) => node.up,
        (node) => node.facts
      )
    ).toEqual([
      { role: "option", name: "Paris" },
      { role: "listbox", name: "Cities" },
    ]);
    expect(
      pressedElements<Node>(
        null,
        (node) => node.up,
        (node) => node.facts
      )
    ).toEqual([]);
  });

  it("names neither the body nor the document's root, nor anything above them, even when they could be named", () => {
    type Node = { facts: ElementFacts; up: Node | null };
    const above: Node = {
      facts: facts({ tag: "div", role: "application" }),
      up: null,
    };
    const root: Node = {
      facts: facts({ tag: "html", ariaLabel: "Shop" }),
      up: above,
    };
    const body: Node = {
      facts: facts({ tag: "body", role: "application" }),
      up: root,
    };
    const named = (from: Node) =>
      pressedElements(
        from,
        (node) => node.up,
        (node) => node.facts
      );

    expect(named(body)).toEqual([]);
    expect(named(root)).toEqual([]);
  });
});

describe("the modifiers of a press, as Playwright's reports give them", () => {
  it("adds Alt as 1, Control as 2, Meta as 4 and Shift as 8", () => {
    expect(modifierMask([])).toBe(0);
    expect(modifierMask(["Alt", "Control", "Meta", "Shift"])).toBe(15);
    expect(modifierMask(["Shift"])).toBe(8);
  });
});

describe("what the gate does with a key event", () => {
  const down = {
    trusted: true,
    type: "keydown",
    key: "a",
    code: "KeyA",
    composing: false,
  };
  const gate = { picking: false, passingKey: undefined };

  it("leaves a key no person gave, or one given while Playwright picks, alone", () => {
    expect(keyRoute({ ...down, trusted: false }, gate)).toBe("ignore");
    expect(keyRoute(down, { ...gate, picking: true })).toBe("ignore");
  });

  it("takes a release as a release", () => {
    expect(keyRoute({ ...down, type: "keyup" }, gate)).toBe("keyUp");
  });

  it("knows the key it sends on by its code", () => {
    expect(keyRoute(down, { ...gate, passingKey: "KeyA" })).toBe("arrived");
    expect(keyRoute(down, { ...gate, passingKey: "KeyB" })).toBe("consider");
  });

  it("leaves a modifier on its own, and a key that composes text, alone", () => {
    for (const key of ["Shift", "Control", "Meta", "Alt", "Process"])
      expect(keyRoute({ ...down, key }, gate)).toBe("ignore");
    expect(keyRoute({ ...down, composing: true }, gate)).toBe("ignore");
  });

  it("considers holding any other key", () => {
    expect(keyRoute(down, gate)).toBe("consider");
  });
});

describe("which key the gate holds, and whether it is typing", () => {
  it("holds a key recorded as a press while it is on", () => {
    expect(keyHeld({ on: true, press: true, holding: false })).toEqual({
      held: true,
      typing: false,
    });
  });

  it("holds every key, as typing, once it holds anything", () => {
    expect(keyHeld({ on: false, press: true, holding: true })).toEqual({
      held: true,
      typing: true,
    });
    expect(keyHeld({ on: true, press: false, holding: true })).toEqual({
      held: true,
      typing: true,
    });
  });

  it("lets typing through, and any key while it is off and holds nothing", () => {
    expect(keyHeld({ on: true, press: false, holding: false }).held).toBe(
      false
    );
    expect(keyHeld({ on: false, press: true, holding: false }).held).toBe(
      false
    );
  });
});

describe("the refs of a node and those above it", () => {
  type Node = { ref: string | null; up: Node | null };
  const top: Node = { ref: "e1", up: null };
  const middle: Node = { ref: null, up: top };
  const bottom: Node = { ref: "e3", up: middle };
  const chainFrom = (node: Node | null) =>
    ancestorChain(
      node,
      (at) => at.up,
      (at) => at.ref
    );

  it("are listed nearest first, with null where a node has none", () => {
    expect(chainFrom(bottom)).toEqual(["e3", null, "e1"]);
  });

  it("are none from no node", () => {
    expect(chainFrom(null)).toEqual([]);
  });
});

describe("up to which held input a document lets what follows through", () => {
  // Held in order: a1 and a2 in document a, b1 in document b.
  const known = [
    { id: "input_1", seq: 1, document: "a" },
    { id: "input_2", seq: 1, document: "b" },
    { id: "input_3", seq: 2, document: "a" },
  ];
  const inA = (input: { document: string }) => input.document === "a";

  it("is the last that document held up to and with the one named", () => {
    expect(letThroughUpTo(known, "input_3", inA)).toBe(2);
    expect(letThroughUpTo(known, "input_2", inA)).toBe(1);
    expect(
      letThroughUpTo(known, "input_2", (input) => input.document === "b")
    ).toBe(1);
  });

  it("is 0 when the document held none of them, or none is named or known", () => {
    expect(
      letThroughUpTo(known, "input_1", (input) => input.document === "b")
    ).toBe(0);
    expect(letThroughUpTo(known, null, inA)).toBe(0);
    expect(letThroughUpTo(known, "input_9", inA)).toBe(0);
  });
});

describe("what the outline while picking leaves out", () => {
  it("is the recorder's own elements only", () => {
    expect(
      [
        "ayme-recorder-toolbar",
        "ayme-recorder-highlight",
        "ayme-recorder-picking",
        "button",
        "ayme-card",
      ].filter(recordersOwn)
    ).toEqual([
      "ayme-recorder-toolbar",
      "ayme-recorder-highlight",
      "ayme-recorder-picking",
    ]);
  });
});

describe("an element's own ref in a snapshot of it", () => {
  it("is the ref on the snapshot's first line, its top element's", () => {
    expect(ownRefOf(`- button "Main" [ref=e3]:\n  - img "Icon" [ref=e4]`)).toBe(
      "e3"
    );
    expect(ownRefOf(`- button "In frame" [ref=f1e3]`)).toBe("f1e3");
  });

  it("is none when the structure does not list the top element", () => {
    expect(ownRefOf(`- text: Total\n- button "Inside" [ref=e9]`)).toBe(
      undefined
    );
  });
});

describe("the element an input acted on, as Playwright's selector names it", () => {
  const plain = { field: false, interactive: false, visible: true };
  const link = { field: false, interactive: true, visible: true };

  it("is the nearest link, button or other control around the element under the pointer", () => {
    expect(actedOnIndex([plain, plain, link, plain, link])).toBe(2);
  });

  it("is the element itself when it is a control", () => {
    expect(actedOnIndex([link, plain, link])).toBe(0);
  });

  it("is the element itself when no control is around it", () => {
    expect(actedOnIndex([plain, plain])).toBe(0);
  });

  it("is the element itself when the nearest control around it is not visible", () => {
    expect(actedOnIndex([plain, { ...link, visible: false }, link])).toBe(0);
  });

  it("is a field itself, whatever is around it", () => {
    expect(
      actedOnIndex([{ field: true, interactive: true, visible: true }, link])
    ).toBe(0);
    // Editable content is a field and no control: the link around it is
    // not what typing into it acts on.
    expect(
      actedOnIndex([{ field: true, interactive: false, visible: true }, link])
    ).toBe(0);
  });

  it("is none for no element", () => {
    expect(actedOnIndex([])).toBe(0);
  });
});

// Issue #1552: the browser gives a click to the nearest element that holds
// both the pressed element and the one released on. When they differ, as when
// text is selected from one paragraph into the next, or a press is moved off
// its button before the release, the click goes to an element the person
// never pressed, and the page did nothing with it.
describe("whether a click is one on the element pressed", () => {
  const plain = { field: false, interactive: false, visible: true };
  const button = { field: false, interactive: true, visible: true };
  const field = { field: true, interactive: true, visible: true };

  it("is when it went to the pressed element itself", () => {
    expect(clickOnPressed([button, plain, plain], 0)).toBe(true);
    expect(clickOnPressed([plain, plain], 0)).toBe(true);
  });

  it("is when it went to the control the pressed element is in, as from one word of a button's label to another", () => {
    expect(clickOnPressed([plain, button, plain], 1)).toBe(true);
  });

  it("is not when text was selected from one paragraph into the next, so it went to the section holding both", () => {
    // p#para1, section, main, body, html
    expect(clickOnPressed([plain, plain, plain, plain, plain], 1)).toBe(false);
  });

  it("is not when a press on a button was released away from it, so it went to the html", () => {
    // button "Save", section, main, body, html
    expect(clickOnPressed([button, plain, plain, plain, plain], 4)).toBe(false);
  });

  it("is not when a press on a field was released outside it, as when its text was selected past its edge", () => {
    expect(clickOnPressed([field, plain, plain], 1)).toBe(false);
  });

  it("is not when a list came up under the pointer on the press, so it went to the body holding the trigger and the list", () => {
    // button "Menu", div, body: the list is in the body, not in the button.
    expect(clickOnPressed([button, plain, plain], 2)).toBe(false);
  });

  it("is not when it went to no element above the pressed one, as when the page took the pressed element away", () => {
    expect(clickOnPressed([button, plain], -1)).toBe(false);
  });
});

describe("what the gate does with a click that went to no element pressed", () => {
  it("lets it reach the page untouched, as the browser gave it, so that the page's own listeners above the pressed element hear it", () => {
    expect(strayClickUntouched({ waiting: 0 })).toBe(true);
  });

  it("swallows it while an input it held still waits, which it would overtake", () => {
    expect(strayClickUntouched({ waiting: 1 })).toBe(false);
  });
});

// Issue #1558.
describe("a click that selected text", () => {
  const caret = { collapsed: true, inTarget: true };
  const word = { collapsed: false, inTarget: true };
  const elsewhere = { collapsed: false, inTarget: false };

  it("is a double or a triple click after which some of the clicked element is selected, with nothing selected as its press began", () => {
    for (const count of [2, 3])
      expect(clickSelectsText({ count, atPress: caret, atClick: word })).toBe(
        true
      );
  });

  it.each([
    [
      "a double click that selected nothing, as on a button",
      { count: 2, atPress: caret, atClick: caret },
    ],
    [
      "a double click with text selected before it, which it left as it was",
      { count: 2, atPress: word, atClick: word },
    ],
    [
      "a double click after which text outside the clicked element is selected",
      { count: 2, atPress: caret, atClick: elsewhere },
    ],
    [
      "a single click after which the page selected text",
      { count: 1, atPress: caret, atClick: word },
    ],
    [
      "a double click whose press was not seen",
      { count: 2, atPress: null, atClick: word },
    ],
    [
      "a double click with no selection to read",
      { count: 2, atPress: caret, atClick: null },
    ],
  ])("is not %s", (_, click) => {
    expect(clickSelectsText(click)).toBe(false);
  });
});
