// The rules the recorder's page code decides by, as plain functions: they
// need no page, so Node tests and mutates them. A page function gets them
// as an argument, and `withRules` sends them into the page with it, so the
// page code itself only reads the page and calls them
// (docs/testing.md#code-a-real-browser-runs). Each uses nothing from outside
// itself but the rules and helpers sent with it.

import type { PressedElement } from "../../timeline/domain";

export type Modifier = "Alt" | "Control" | "Meta" | "Shift";

/** Which click a document told of an event is: the document, and the
 * click's number there (`seq` of `HeldByPage`). */
export type HeldClick = { readonly document: string; readonly seq: number };

export type { HeldByPage, PressByPage } from "./pageValues";

// The rules the gate decides by. They need no page: Node tests them, and
// `withRules` sends them into the page with the gate. Each uses nothing
// from outside itself but the rules sent with it.

/** What a key's target is, as the rule for a press tells them apart. */
export type KeyTarget = "input" | "textarea" | "contentEditable" | "other";

/** What the rule for a press reads off a key. `mac`: the page runs on a
 * Mac, where pasting is Meta+V. */
export type KeyFacts = {
  readonly key: string;
  readonly code: string;
  readonly ctrl: boolean;
  readonly alt: boolean;
  readonly meta: boolean;
  readonly shift: boolean;
  readonly target: KeyTarget;
  readonly mac: boolean;
};

/**
 * Whether Playwright's recorder records a key as a press; otherwise it is
 * typing. A copy of `JsonRecordActionTool._shouldGenerateKeyPressFor`, a
 * private part of Playwright: the compatibility suite checks it per version.
 */
export function recordedAsPress(key: KeyFacts): boolean {
  if (key.key === "Enter")
    return key.target !== "textarea" && key.target !== "contentEditable";
  if (typingKey(key)) return false;
  // A character on its own is typing where text can be typed.
  if (key.key.length === 1 && !key.ctrl && !key.alt && !key.meta)
    return key.target === "other";
  return true;
}

/** The keys Playwright's recorder takes for typing, whatever they go to:
 * erasing, AltGraph, the @ of Alt+L, and pasting. */
export function typingKey(key: KeyFacts): boolean {
  if (["Backspace", "Delete", "AltGraph"].includes(key.key)) return true;
  if (key.key === "@" && key.code === "KeyL") return true;
  if (key.key === "v" && (key.mac ? key.meta : key.ctrl)) return true;
  return key.key === "Insert" && key.shift && !key.mac;
}

export function keyTarget(
  target: {
    readonly nodeName: string;
    readonly isContentEditable: boolean;
  } | null
): KeyTarget {
  if (!target) return "other";
  if (target.nodeName === "TEXTAREA") return "textarea";
  if (target.isContentEditable) return "contentEditable";
  return target.nodeName === "INPUT" ? "input" : "other";
}

/** A click's target, as the gate reads it: null when it is no element. */
export type ClickTarget = {
  readonly nodeName: string;
  /** An input's type; empty for another element. */
  readonly inputType: string;
} | null;

/** Whether the gate leaves a target's clicks to the page: the recorder's own
 * toolbar, and the native pickers Playwright's recorder leaves alone too. */
export function leftAlone(target: ClickTarget): boolean {
  if (!target) return true;
  if (["AYME-RECORDER-TOOLBAR", "SELECT", "OPTION"].includes(target.nodeName))
    return true;
  return [
    "color",
    "date",
    "datetime-local",
    "file",
    "month",
    "range",
    "time",
    "week",
  ].includes(target.inputType);
}

/** The ref on the first line of a snapshot in Playwright's AI mode: its
 * top element's; none when the page structure does not list that one. */
export function ownRefOf(snapshot: string): string | undefined {
  const [first = ""] = snapshot.split("\n");
  return /\[ref=([^\]]+)\]/.exec(first)?.[1];
}

/** Whether an element is one the recorder puts in a page itself, which the
 * outline while picking leaves out: its toolbar, its highlight and the
 * outline. */
export function recordersOwn(localName: string): boolean {
  return localName.startsWith("ayme-recorder-");
}

/** Whether the gate holds a click back, on a target it does not leave
 * alone: the left button's click, with a count (a click with none is a
 * key's or a label's), the right button's context menu event, which
 * Playwright records a right-click by, and the middle button's auxclick,
 * which Playwright records a middle click by. A context menu a key opened
 * is the page's. */
export function clickHeld(click: {
  readonly type: string;
  readonly button: number;
  readonly detail: number;
  readonly target: ClickTarget;
}): boolean {
  if (leftAlone(click.target)) return false;
  if (click.type === "contextmenu") return click.button === 2;
  if (click.type === "auxclick") return click.button === 1;
  return click.button === 0 && click.detail !== 0;
}

/**
 * Whether the gate lets a click it would hold reach the page untouched, and
 * only tells of it. The browser gives a click to the element that holds both
 * the one pressed and the one released on, which need not be the element
 * under the pointer, as when the release is on an element inside the one
 * pressed. Sent on again, the click would reach the element under the
 * pointer instead. Not while an input the gate held still waits to be passed
 * on: input reaches the page in the order it was given, so the click is held
 * behind it like any other. A click that went to an element above the one
 * pressed is no click on it, and is told apart (`clickOnPressed`).
 */
export function clickUntouched(click: {
  /** It went to the element under the pointer. */
  readonly underPointer: boolean;
  /** How many inputs the gate held still wait to be passed on. */
  readonly waiting: number;
}): boolean {
  return !click.underPointer && click.waiting === 0;
}

/**
 * Whether a click went to the element pressed: to that element, or to the
 * control it is in, as Playwright's selector names it (`actedOnIndex`).
 * `pressed` is the pressed element and each element above it, nearest first;
 * `at` the click's target's place in it, -1 when it is not there. The browser
 * gives a click to the nearest element that holds both the one pressed and
 * the one released on, so a selection from one paragraph into the next, a
 * press moved off its button, or a list that came up under the pointer on
 * the press, sends it to an element above, which the person never pressed
 * (#1552).
 */
export function clickOnPressed(
  pressed: readonly ActedOnFacts[],
  at: number
): boolean {
  return at >= 0 && at <= actedOnIndex(pressed);
}

/**
 * Whether the gate lets a click that went to no element pressed
 * (`clickOnPressed`) reach the page untouched, as the browser gave it: the
 * page's own listeners above the pressed element then hear it. While an
 * input the gate held still waits to be passed on, it is swallowed instead:
 * input reaches the page in the order it was given, and sent on later it
 * would reach the element under the pointer, which the browser did not give
 * it to. The press is told of either way, as one no click on it followed.
 */
export function strayClickUntouched(stray: {
  /** How many inputs the gate held still wait to be passed on. */
  readonly waiting: number;
}): boolean {
  return stray.waiting === 0;
}

/** What the gate reads off a selection where a mouse event went. */
export type SelectionFacts = {
  /** No text is selected: it is a caret, or nothing. */
  readonly collapsed: boolean;
  /** It covers some of the event's target. */
  readonly inTarget: boolean;
};

/**
 * Whether a click selected text, as a double click selects a word and a
 * triple click its paragraph: nothing was selected as its press began, and
 * now some of the clicked element is. An earlier selection is none of its
 * doing: a click where no text can be selected, as on a button, can leave
 * one as it was. A single click selects nothing by itself: what is selected
 * after one is a drag's, or the page's doing.
 */
export function clickSelectsText(click: {
  readonly count: number;
  /** Null when there is no selection to read. */
  readonly atPress: SelectionFacts | null;
  readonly atClick: SelectionFacts | null;
}): boolean {
  const { count, atPress, atClick } = click;
  if (count < 2 || !atPress?.collapsed || !atClick) return false;
  return !atClick.collapsed && atClick.inTarget;
}

/**
 * The element under a point, through open shadow roots: from the one the
 * document gives, `top`, down. `inside` names the element at the point in an
 * element's shadow root; null when it has none, or none there.
 */
export function innermost<N>(
  top: N | null,
  inside: (element: N) => N | null
): N | null {
  let at = top;
  for (let inner = at && inside(at); inner && inner !== at; inner = inside(at))
    at = inner;
  return at;
}

/**
 * Whether a call from a page can reach Node through a Playwright binding.
 * Playwright writes every binding call with the page's own `JSON.stringify`,
 * so a page that replaced it, or that changed how it writes an object, as
 * Prototype.js 1.6 gives arrays a `toJSON`, sends a call Node cannot read:
 * it is lost, and so is every report of Playwright's recorder. The probe is
 * shaped as Playwright writes a call, and read back as a value, so text laid
 * out another way, or with more in it, still reads the same.
 *
 * `binding` is what the page has where Playwright puts the function the call
 * is made with. Playwright keeps its bindings in one global and installs them
 * only where that is empty, so a page that took it before Playwright came, as
 * Playwright Lite 0.10.1 does, has none of them (#1978).
 */
export function reachesPlaywright(
  stringify: (value: unknown) => string,
  parse: (text: string) => unknown,
  binding: unknown
): boolean {
  if (typeof binding !== "function") return false;
  const callOf = () => ({
    name: "__aymeRecorderHeld",
    seq: 1,
    serializedArgs: [
      {
        o: [
          { k: "kind", v: "click" },
          { k: "x", v: 1.5 },
          { k: "modifiers", v: { a: ["Shift"], id: 2 } },
        ],
        id: 1,
      },
    ],
  });
  // The page's `stringify` never gets this one: one that changes what it is
  // given would otherwise change what its text is compared with too.
  const call = callOf();
  let written: string;
  try {
    written = stringify(callOf());
  } catch {
    return false;
  }
  const readsBack = (text: string) => {
    let read: Record<string, unknown> | null | undefined;
    try {
      read = parse(text) as Record<string, unknown> | null;
    } catch {
      // Unreadable: nothing is read, and nothing is the call.
    }
    // The fields Playwright reads of a call.
    return (["name", "seq", "serializedArgs"] as const).every((field) =>
      sameJson(read?.[field], call[field])
    );
  };
  // A `parse` that cannot read the call's own text cannot tell, and the
  // page counts as heard: taking a healthy page for a broken one would keep
  // it from being recorded.
  return (
    readsBack(written) ||
    !readsBack(
      '{"name":"__aymeRecorderHeld","seq":1,"serializedArgs":[{"o":[{"k":"kind","v":"click"},{"k":"x","v":1.5},{"k":"modifiers","v":{"a":["Shift"],"id":2}}],"id":1}]}'
    )
  );
}

/** Whether two plain JSON values are the same. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (
    a === null ||
    b === null ||
    typeof a !== "object" ||
    typeof b !== "object"
  )
    return a === b;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) =>
    sameJson(
      (a as Record<string, unknown>)[key],
      (b as Record<string, unknown>)[key]
    )
  );
}

/** The modifier keys held with an input, in a fixed order. */
export function modifiersOf(event: {
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}): Modifier[] {
  const held: Modifier[] = [];
  if (event.altKey) held.push("Alt");
  if (event.ctrlKey) held.push("Control");
  if (event.metaKey) held.push("Meta");
  if (event.shiftKey) held.push("Shift");
  return held;
}

/** The click the gate sends on, and the event types of it already seen. */
export type PassingOn = {
  readonly x: number;
  readonly y: number;
  readonly detail: number;
  /** Its press is on its way, sent once no press of the person's was down
   * (`press` in in-page/gate.ts). */
  readonly sent: boolean;
  readonly seen: readonly string[];
};

/** The button of a click the gate holds, by the event it is held by: the
 * right one by its context menu event, the middle one by its auxclick, the
 * left one, not said, by its click. */
export function heldButton(type: string): "right" | "middle" | undefined {
  if (type === "contextmenu") return "right";
  return type === "auxclick" ? "middle" : undefined;
}

/** The event of a click sent on that reaches the page: the click, or the
 * context menu event of a right-click. */
export function arrivingEvent(button: "right" | "middle" | undefined): string {
  if (button === "middle") return "auxclick";
  return button === "right" ? "contextmenu" : "click";
}

/**
 * Whether an event is of the click the gate sends on: once its press is
 * sent, at its place, within a pixel, with its count, and of a type not
 * seen of it yet. A pointer event has no count, so only the time tells the
 * person's press at the same place from the click's: one before the click's
 * press is sent is the person's. Whatever else the person does meanwhile is
 * theirs, as the second press of a double click at the same place.
 */
export function replayed(
  event: {
    readonly type: string;
    readonly x: number;
    readonly y: number;
    readonly detail: number;
  },
  passing: PassingOn | undefined
): boolean {
  if (!passing?.sent || passing.seen.includes(event.type)) return false;
  if (Math.abs(event.x - passing.x) >= 1) return false;
  if (Math.abs(event.y - passing.y) >= 1) return false;
  // A pointer event has no count, and browsers count a context menu
  // event apart.
  return (
    event.type.startsWith("pointer") ||
    event.type === "contextmenu" ||
    event.detail === passing.detail
  );
}

/** What becomes of an event of the click sent on. Its press and its release
 * already reached the page once, from the person: they are stopped, and
 * the press also cancelled; the event that `arrives` reaches the page, its
 * click or a right-click's context menu event. */
export function replayedEffect(
  type: string,
  arrives = "click"
): "swallow" | "stop" | "arrive" {
  if (type === "mousedown") return "swallow";
  return type === arrives ? "arrive" : "stop";
}

/**
 * A page function sent with the rules it uses. Called here, it runs with
 * them. Its text, which Playwright sends into the page, declares each rule,
 * and each helper the rules use, before it calls the function: in the page
 * it needs nothing of this module.
 */
export function withRules<
  A,
  T,
  R extends Record<string, (...args: never[]) => unknown>,
>(
  main: (arg: A, rules: R) => T,
  rules: R,
  helpers: readonly ((...args: never[]) => unknown)[] = []
): (arg: A) => T {
  const sent = (arg: A) => main(arg, rules);
  const declared = [...helpers, ...Object.values(rules)]
    .map((rule) => `const ${rule.name} = ${String(rule)};`)
    .join("");
  const given = Object.entries(rules)
    .map(([name, rule]) => `${JSON.stringify(name)}: ${rule.name}`)
    .join(", ");
  const text = `function (arg) {\n${declared}\nreturn (${String(main)})(arg, { ${given} });\n}`;
  sent.toString = () => text;
  return sent;
}

/** Whether the gate of a new document starts on, or starts leaving the
 * picking click to Playwright: as the latest start of either said, and off
 * when none did. */
export function gateStartsOn(
  start: { readonly on: boolean } | undefined
): boolean {
  return start?.on ?? false;
}

/** What the gate does with a mouse event: leaves it alone, ends a pick,
 * lets the click it sends on through, only notes whether a button is held,
 * notes a press of the left button or what ends one, or handles a double
 * click or a click. */
export type MouseRoute =
  | "ignore"
  | "endPicking"
  | "passOn"
  | "noteOnly"
  | "press"
  | "release"
  | "doubleClick"
  | "click";

/**
 * The route of a mouse event. While Playwright's recorder picks an element,
 * inputs are its own: the left button's click ends the pick. Switched off,
 * the gate goes on holding clicks while an input it held still waits to be
 * passed on, so that a later click does not reach the page before it.
 */
export function mouseRoute(
  event: {
    readonly trusted: boolean;
    readonly type: string;
    readonly button: number;
  },
  gate: {
    readonly picking: boolean;
    /** The event is of the click the gate sends on (`replayed`). */
    readonly replayed: boolean;
    readonly on: boolean;
    readonly holding: boolean;
  }
): MouseRoute {
  if (!event.trusted) return "ignore";
  if (gate.picking)
    return event.type === "click" && event.button === 0
      ? "endPicking"
      : "ignore";
  if (gate.replayed) return "passOn";
  if (!gate.on && !gate.holding) return "noteOnly";
  if (event.type === "dblclick") return "doubleClick";
  // A right-click is held by its context menu event, a middle click by its
  // auxclick.
  if (["click", "contextmenu", "auxclick"].includes(event.type)) return "click";
  // A press the page acts on can end with no click (#1529): its release
  // says whether one came of it, and so does a press the browser cancels,
  // as when a drag starts.
  if (event.type === "pointerdown" && event.button === 0) return "press";
  // A page that cancels the pointerdown gets no mouseup: its pointerup ends
  // the press. Another button's would end the left one's early.
  if (event.type === "pointerup" && event.button === 0) return "release";
  return ["mouseup", "pointercancel"].includes(event.type)
    ? "release"
    : "noteOnly";
}

/** What the gate reads off an element to name it (`elementName`). The text
 * is read only for a role that takes its name from its content, and for a
 * paragraph, since the text of a large element is the whole page's. */
export type ElementFacts = {
  /** Its local name, as "button". */
  readonly tag: string;
  /** Its role attribute. */
  readonly role: string | null;
  /** An input's type; empty for another element. */
  readonly type: string;
  /** It has an href. */
  readonly href: boolean;
  /** The text of the elements its aria-labelledby names, joined. */
  readonly labelledBy: string | null;
  readonly ariaLabel: string | null;
  readonly title: string | null;
  readonly alt: string | null;
  /** An input's value. */
  readonly value: string | null;
  readonly text: () => string;
};

/** The roles a page's markup implies, as Playwright's snapshot names them,
 * for the elements a person presses most; others are named by their role
 * attribute only. */
export function impliedRole(facts: ElementFacts): string | null {
  const { tag, type } = facts;
  if (tag === "a" || tag === "area") return facts.href ? "link" : null;
  if (tag === "input") {
    if (["button", "submit", "reset", "image"].includes(type)) return "button";
    if (["checkbox", "radio"].includes(type)) return type;
    return type === "range" ? "slider" : "textbox";
  }
  if (/^h[1-6]$/.test(tag)) return "heading";
  const roles: Record<string, string> = {
    button: "button",
    select: "combobox",
    option: "option",
    textarea: "textbox",
    li: "listitem",
    ul: "list",
    ol: "list",
    img: "img",
    p: "paragraph",
    summary: "button",
  };
  return roles[tag] ?? null;
}

/** Whether a role's accessible name is its content's text when nothing
 * labels it (WAI-ARIA, "name from content"). */
export function namedByContent(role: string): boolean {
  return [
    "button",
    "cell",
    "checkbox",
    "columnheader",
    "gridcell",
    "heading",
    "link",
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
    "option",
    "radio",
    "row",
    "rowheader",
    "switch",
    "tab",
    "tooltip",
    "treeitem",
  ].includes(role);
}

/**
 * An element's role and name, as the gate names a pressed element; null for
 * one with neither, which nothing in a read could be told by. It follows the
 * accessible name's order for the common cases: a label first, then the
 * content's text for a role named by it, an input button's value, an
 * image's alternative text, and the title last. A paragraph also carries
 * its own text, which a read shows it by, since it has no name.
 */
export function elementName(facts: ElementFacts): PressedElement | null {
  const role = roleOf(facts);
  const name = labelOf(facts) ?? ownNameOf(facts, role) ?? facts.title ?? "";
  const normal = (text: string) => text.replace(/\s+/g, " ").trim();
  const named = normal(name);
  // A paragraph has no name: its own text tells it apart (#1552).
  if (role === "paragraph")
    return { role, name: named, text: normal(facts.text()) };
  return role === null && named === "" ? null : { role, name: named };
}

/** The first of an element's roles, or the one its markup implies. */
export function roleOf(facts: ElementFacts): string | null {
  // Stryker disable next-line Regex: the roles are trimmed, so splitting at each space or at each run of them gives the same first one
  const spaces = /\s+/;
  return facts.role?.trim().split(spaces)[0] || impliedRole(facts);
}

/** What labels an element: aria-labelledby comes before aria-label, and
 * one that names no text names nothing (the accessible name's computation,
 * steps 2B and 2C). */
export function labelOf(facts: ElementFacts): string | null {
  return facts.labelledBy?.trim() || facts.ariaLabel?.trim() || null;
}

/** An element's name from itself when nothing labels it: an input button's
 * value, the content's text for a role named by it, an image's alternative
 * text. */
export function ownNameOf(
  facts: ElementFacts,
  role: string | null
): string | null {
  // A submit or reset button with no value has the label the browser
  // gives it, as Chromium and Playwright's snapshot name it. Kept inside:
  // the gate gets this function as text, with nothing from around it.
  if (facts.tag === "input" && role === "button")
    return (
      facts.value ||
      ({ submit: "Submit", reset: "Reset" } as Record<string, string>)[
        facts.type
      ] ||
      null
    );
  if (
    // Stryker disable next-line ConditionalExpression: namedByContent says no of a missing role too; the check is for the type
    role !== null &&
    namedByContent(role)
  )
    return facts.text();
  return facts.tag === "img" ? facts.alt : null;
}

/** The pressed element and each element above it up to the body, named,
 * nearest first; those that cannot be named are left out. `up` names the
 * element above, `factsOf` what is read off one. */
export function pressedElements<N>(
  from: N | null,
  up: (node: N) => N | null,
  factsOf: (node: N) => ElementFacts
): PressedElement[] {
  const named: PressedElement[] = [];
  for (let node = from; node !== null; node = up(node)) {
    const facts = factsOf(node);
    if (facts.tag === "body" || facts.tag === "html") break;
    const element = elementName(facts);
    if (element) named.push(element);
  }
  return named;
}

/** The modifiers held with an input as the number Playwright's click
 * reports give: Alt 1, Control 2, Meta 4 and Shift 8, added up. */
export function modifierMask(modifiers: readonly Modifier[]): number {
  const bits: Record<Modifier, number> = {
    Alt: 1,
    Control: 2,
    Meta: 4,
    Shift: 8,
  };
  return modifiers.reduce((mask, modifier) => mask + bits[modifier], 0);
}

/** What the gate does with a key event: leaves it alone, takes its release,
 * notes that the key it sent on arrived, or considers holding it. */
export type KeyRoute = "ignore" | "keyUp" | "arrived" | "consider";

/** The route of a key event. A modifier on its own, and a key that composes
 * text, change nothing on the page. */
export function keyRoute(
  event: {
    readonly trusted: boolean;
    readonly type: string;
    readonly key: string;
    readonly code: string;
    readonly composing: boolean;
  },
  gate: {
    readonly picking: boolean;
    /** The code of the key the gate sends on, if one is on its way. */
    readonly passingKey: string | undefined;
  }
): KeyRoute {
  if (!event.trusted || gate.picking) return "ignore";
  if (event.type === "keyup") return "keyUp";
  if (event.code === gate.passingKey) return "arrived";
  if (event.composing) return "ignore";
  return ["Shift", "Control", "Meta", "Alt", "Process"].includes(event.key)
    ? "ignore"
    : "consider";
}

/**
 * Whether the gate holds a key back, and whether it is typing. Switched on,
 * it holds a key Playwright records as a press; once it holds anything, it
 * holds every key after it, typing included.
 */
export function keyHeld(key: {
  readonly on: boolean;
  /** Playwright records the key as a press (`recordedAsPress`). */
  readonly press: boolean;
  readonly holding: boolean;
}): { readonly held: boolean; readonly typing: boolean } {
  const press = key.on && key.press;
  return { held: press || key.holding, typing: !press };
}

/** The elements a selector of Playwright's names for an input given to an
 * element inside them: links, buttons and the controls like them, as a CSS
 * selector. */
export function controlsSelector(): string {
  return "button,select,input,[role=button],[role=checkbox],[role=radio],a,[role=link]";
}

/** What is known of an element, and each element above it, for
 * `actedOnIndex`. */
export type ActedOnFacts = {
  /** An input, a text area, a select, or editable content. */
  readonly field: boolean;
  /** It matches `controlsSelector`. */
  readonly interactive: boolean;
  readonly visible: boolean;
};

/**
 * Which element an input given to the first of `path` acted on, as
 * Playwright's selector for it names it: the place in `path`, the element
 * under the pointer and each element above it, nearest first. Playwright
 * 1.64 names the nearest control around the element, a link or a button,
 * when it is visible, and a field itself; its own ref of the target is the
 * element under the pointer's, before it looks for that control, so the
 * recorder looks for it the same way.
 */
export function actedOnIndex(path: readonly ActedOnFacts[]): number {
  if (path.length === 0 || path[0]!.field) return 0;
  const control = path.findIndex((element) => element.interactive);
  return control >= 0 && path[control]!.visible ? control : 0;
}

/**
 * The refs of a node and each node above it, nearest first, null where a
 * node has none: `up` names the node above, `refOf` a node's ref.
 */
export function ancestorChain<N>(
  from: N | null,
  up: (node: N) => N | null,
  refOf: (node: N) => string | null
): (string | null)[] {
  const chain: (string | null)[] = [];
  for (let node = from; node !== null; node = up(node)) chain.push(refOf(node));
  return chain;
}

/**
 * Up to which of its held inputs a document's gate lets what follows
 * through: the last one that document held up to and with `upTo`, in the
 * order the page held them; 0, letting nothing it held after go first, when
 * it held none of them or `upTo` is null. `inDocument` says whether a held
 * input was held in that document.
 */
export function letThroughUpTo<
  I extends { readonly id: string; readonly seq: number },
>(
  known: readonly I[],
  upTo: string | null,
  inDocument: (input: I) => boolean
): number {
  const through = known.slice(
    0,
    known.findIndex((input) => input.id === upTo) + 1
  );
  return Math.max(0, ...through.filter(inDocument).map((input) => input.seq));
}

export type GateRules = {
  readonly recordedAsPress: typeof recordedAsPress;
  readonly keyTarget: typeof keyTarget;
  readonly clickHeld: typeof clickHeld;
  readonly clickUntouched: typeof clickUntouched;
  readonly clickOnPressed: typeof clickOnPressed;
  readonly strayClickUntouched: typeof strayClickUntouched;
  readonly clickSelectsText: typeof clickSelectsText;
  readonly controlsSelector: typeof controlsSelector;
  readonly innermost: typeof innermost;
  readonly modifiersOf: typeof modifiersOf;
  readonly pressedElements: typeof pressedElements;
  readonly replayed: typeof replayed;
  readonly replayedEffect: typeof replayedEffect;
  readonly arrivingEvent: typeof arrivingEvent;
  readonly heldButton: typeof heldButton;
  readonly gateStartsOn: typeof gateStartsOn;
  readonly mouseRoute: typeof mouseRoute;
  readonly keyRoute: typeof keyRoute;
  readonly keyHeld: typeof keyHeld;
  readonly reachesPlaywright: typeof reachesPlaywright;
};
