/// <reference lib="dom" />

import type {
  ElementFacts,
  GateRules,
  HeldByPage,
  HeldClick,
  KeyRoute,
  MouseRoute,
  PressByPage,
} from "../pageRules";
import type { elementAbove, pathFacts } from "./watches";

/** The rules the gate is sent with, how it goes up from an element, and
 * what it reads off an element and those above it. */
export type GateWith = GateRules & {
  readonly elementAbove: typeof elementAbove;
  readonly pathFacts: typeof pathFacts;
};

// The gate, as it runs inside a recorded page. Each function is sent to the
// page as its own text, so it uses nothing from outside itself but what it
// is given: the rules it decides by come as an argument (`withRules`). It
// only reads the page and acts on what a rule decided
// (docs/testing.md#code-a-real-browser-runs).

/** The gate of one document, as the adapter reaches it. */
export type Gate = {
  /** Holds inputs back from now on, or no longer. Switched on, it also holds
   * everything that follows, typing included, until it is let through.
   * Switched off, it lets what follows through, clicks included, once
   * nothing it held waits to be passed on. Returns what it was set to. */
  set(on: boolean): boolean;
  /** A held input is on its way: the click of this count to this point of
   * the viewport, with the number the gate gave it, or the key with this
   * code. Lets a key through, and a click once `press` says it may be
   * pressed; the gate closes again by itself when it has arrived. Resolves
   * to false, letting nothing through, when the input was held in another
   * document: that one is gone. */
  open(
    input:
      | {
          x: number;
          y: number;
          detail: number;
          button?: "right" | "middle";
          seq: number;
        }
      | { code: string },
    document: string
  ): Promise<boolean>;
  /** The click the gate opened for is pressed now: resolves once the
   * person holds no mouse button down, and lets the click through from
   * then on. Resolves to false, letting nothing through, when the click
   * was held in another document. */
  press(document: string): Promise<boolean>;
  /** Closes the gate after an input that never arrived. */
  close(): void;
  /** Lets what follows through, unless the document held an input after
   * the `upTo`th. Up to Infinity, it does for good. */
  letThrough(upTo: number): void;
  /** The click the gate told of that an event is: a held click as it
   * reached the page once sent on, or one that reached it untouched; null
   * for any other event. */
  heldClickOf(event: Event): HeldClick | null;
  /** Whether a call from the document reaches Playwright now, as the gate
   * decides it before holding an input. */
  heard(): boolean;
  /** Leaves every input alone while Playwright's recorder picks an element,
   * or no longer: the picking click is Playwright's, and never reaches the
   * page. It stops by itself after the picking click. */
  pick(on: boolean): void;
};

/** Whether a document's gate starts on, and the change that said so. */
export type GateStart = { readonly on: boolean; readonly change: number };

declare global {
  interface Window {
    __aymeRecorderGate?: Gate;
    __aymeRecorderGateStart?: GateStart;
    /** The latest start of Playwright's picking a document heard of
     * (`startPicking`). */
    __aymeRecorderPickingStart?: GateStart;
  }
}

/**
 * Says whether the gate of a document that starts from now on holds inputs
 * back. The adapter adds it as one more script for every new document each
 * time the gate is switched, since a script cannot be taken back on every
 * Playwright: the latest change wins, in whatever order the scripts run.
 */
export function startGate(start: GateStart): void {
  const now = window.__aymeRecorderGateStart;
  if (now && now.change > start.change) return;
  window.__aymeRecorderGateStart = start;
  window.__aymeRecorderGate?.set(start.on);
}

/**
 * Installs the gate in a document, switched on or off as `startGate` last
 * said, and off when it never did. Switched on, it holds back the click
 * that ends a press of the left mouse button and a key press that
 * Playwright records as a press, and tells the adapter through the binding
 * called `held`. Only the final click is held: the press and the release
 * reach the page as they come, so pressing, dragging and selecting text
 * behave as they do without it. Once it has held an input, and from the
 * moment it is switched on, it holds every key after it, typing included,
 * until it is let through: input reaches the page in the order it was
 * given. Switched off, it goes on holding keys and clicks alike while an
 * input it held still waits to be passed on. Where the call that tells of
 * an input would not reach Playwright (`reachesPlaywright`), it holds
 * nothing, since nothing would ever let the input through, and says so once
 * on the console, which reaches Node without the page's JSON.
 *
 * It tells of each press of the left button as it comes, with what was
 * pressed, and, once its release came with no click, that none came: a page
 * that acts on the press can take the pressed element away or leave, so
 * that the browser fires no click and Playwright reports nothing (#1529).
 * The press itself is never held. A click the browser gave to an element
 * above the one pressed, as after a selection from one paragraph into the
 * next or a press moved off its button, is no click on it either
 * (`clickOnPressed`, #1552): the gate tells of its press the same way
 * (`stray`).
 *
 * A click sent on goes to the element under the pointer. One the browser
 * gave to another element, as to the button pressed when released on its
 * label, is therefore not held: it reaches the page as it came, and the
 * adapter is only told of it (`clickUntouched`).
 *
 * It listens on `window`, before anything of the page and before
 * Playwright's recorder, which listens on `document`: neither sees a held
 * input until the adapter sends it on.
 */
export function gateIn(held: string, rules: GateWith): void {
  // Every document has its own, frames included: a frame's click is sent
  // on at its place in the page.
  if (window.__aymeRecorderGate) return;
  // Taken before the document's own scripts run, where the gate starts with
  // the document; one loaded before the recorder attached may have replaced
  // them, which `reachesPlaywright` allows for. Without a usable
  // console.debug the gate installs all the same, and says nothing of it.
  let parse: (text: string) => unknown = () => null;
  let note: (...said: string[]) => void = () => {};
  try {
    parse = JSON.parse;
    note = console.debug.bind(console);
  } catch {
    // Nothing to say it with.
  }
  let on = rules.gateStartsOn(window.__aymeRecorderGateStart);
  let holding = on;
  // Names this document: a held input is sent on to no other.
  const thisDocument = `${Date.now()}:${Math.random()}`;
  /** How many inputs it held, and how many of those still wait. */
  let seq = 0;
  let waiting = 0;
  let passingOn:
    | {
        x: number;
        y: number;
        detail: number;
        /** The number the gate gave it. */
        seq: number;
        /** Its press is on its way (`press`). */
        sent: boolean;
        seen: string[];
        arrives: string;
        /** Its event reached the page; what follows of it is stopped until
         * it is closed, as a right-click's release after its context menu
         * event. */
        done?: boolean;
      }
    | undefined;
  let passingKey: string | undefined;
  let swallowDoubleClick = false;
  /** Whether the person holds a mouse button down, and who waits for its
   * release. */
  let pressed = false;
  let released: (() => void) | undefined;
  /** How many presses of the left button it told of, and the number of
   * the one no click came of yet. */
  let presses = 0;
  let pressing: number | undefined;
  /** The element that press was made on. */
  let pressedOn: Element | null = null;
  /** A click sent on arrived since that press: the browser takes its release
   * for the press's too, and gives the person no click of their own. */
  let overtaken = false;
  /** That press's click count, which the release no longer has once a click
   * sent on came in between. */
  let pressedCount = 1;
  /** Tells what came of a press that ended, unless its click came. */
  let conclude: (() => void) | undefined;
  /** The codes of held keys whose release is the gate's too. */
  const swallowKeyUp = new Set<string>();
  /** The events of the clicks told of that reached the page, with the
   * number of each click. */
  const arrivals = new WeakMap<Event, number>();
  /** Playwright's recorder picks an element: inputs are left to it. */
  // Picking started before this script ran, if the start did.
  let picking = rules.gateStartsOn(window.__aymeRecorderPickingStart);
  /** Resolves once the person holds no mouse button down, or after a
   * second. */
  const untilReleased = async () => {
    if (!pressed) return;
    // One timer, not a deadline on the wall clock, which can go back.
    let over = false;
    const second = new Promise<void>((resolve) =>
      setTimeout(resolve, 1_000)
    ).then(() => {
      over = true;
    });
    while (pressed && !over) {
      await Promise.race([
        new Promise<void>((resolve) => (released = resolve)),
        second,
      ]);
      // The release's click and `dblclick` come in the task of its
      // `pointerup`, after this resumes: they are the person's.
      await new Promise((resolve) => setTimeout(resolve));
    }
    released = undefined;
  };
  const arrived = () => {
    waiting = Math.max(0, waiting - 1);
    if (!on && waiting === 0) holding = false;
  };
  window.__aymeRecorderGate = {
    set: (next) => {
      on = next;
      if (on) holding = true;
      else if (waiting === 0) holding = false;
      return on;
    },
    open: async (input, heldIn) => {
      if (heldIn !== thisDocument) return false;
      if ("code" in input) {
        passingKey = input.code;
        return true;
      }
      passingOn = {
        x: input.x,
        y: input.y,
        detail: input.detail,
        seq: input.seq,
        sent: false,
        seen: [],
        arrives: rules.arrivingEvent(input.button),
      };
      return true;
    },
    // A click sent on while the person holds the button down would end
    // their press with its release: the second press of a double click
    // would make no second click and no `dblclick` (#1535). So the adapter
    // asks here right before it sends the click's press, and the click
    // waits for the release, a second at most. Until then the click takes
    // none of the person's events for its own (`replayed` in pageRules.ts).
    // Holding the person's press instead was rejected: it would hold
    // presses and drags, which the gate leaves alone. A press between this
    // answer and the click's release reaching the page is still ended by it:
    // the page's check and the browser's input are two processes, and no
    // call makes them one. The gate then holds the click the person would
    // have had (`onRelease`). A press on another element still costs the
    // click sent on: the browser gives it to an element above both.
    press: async (heldIn) => {
      if (heldIn !== thisDocument || !passingOn) return false;
      await untilReleased();
      if (!passingOn) return false;
      passingOn.sent = true;
      return true;
    },
    close: () => {
      if ((passingOn && !passingOn.done) || passingKey) arrived();
      passingOn = undefined;
      passingKey = undefined;
    },
    letThrough: (upTo) => {
      if (seq <= upTo) holding = false;
      // Telling of a press that just ended would hold what follows again,
      // with nothing left to pass it on.
      if (upTo === Infinity) conclude = undefined;
    },
    pick: (on) => {
      picking = on;
    },
    heard: () => heard(),
    heldClickOf: (event) => {
      const seq = arrivals.get(event);
      return seq === undefined ? null : { document: thisDocument, seq };
    },
  };
  const tell = (input: HeldByPage | PressByPage) =>
    void (
      window as unknown as Record<
        string,
        (input: HeldByPage | PressByPage) => Promise<void>
      >
    )[held]!(input);
  const swallow = (event: Event) => {
    event.stopImmediatePropagation();
    event.preventDefault();
  };
  const elementOf = (event: Event) => {
    const target = event.composedPath()[0];
    return target instanceof Element ? target : null;
  };
  const heard = () =>
    rules.reachesPlaywright((value) => JSON.stringify(value), parse);
  // Said of every input it leaves to the page, not once: a Visit begun later
  // in this document, after Clear or a new address, hears of it too.
  const unheard = () => note(held, location.href);
  const hold = (event: Event) => {
    swallow(event);
    holding = true;
    waiting += 1;
    seq += 1;
  };

  /** An event of the click sent on: only its click reaches the page. */
  const passOnEvent = (event: MouseEvent) => {
    passingOn!.seen.push(event.type);
    const effect = rules.replayedEffect(event.type, passingOn!.arrives);
    if (effect === "swallow") return swallow(event);
    if (effect === "stop") return event.stopImmediatePropagation();
    overtaken = pressing !== undefined;
    // It reaches the page: the target watch notes which held click it is.
    arrivals.set(event, passingOn!.seq);
    if (passingOn!.arrives === "click") passingOn = undefined;
    // A right-click's context menu event can come on its press: its
    // release is still to come, and is stopped too.
    else passingOn!.done = true;
    arrived();
  };
  /** Whether the person holds a mouse button down. */
  const notePress = (event: MouseEvent) => {
    if (event.type === "pointerdown") pressed = true;
    if (event.type !== "pointerup") return;
    pressed = false;
    released?.();
  };
  /** An event that starts and ends no press of its own for the gate. The
   * count is not reset in `onPress`: the click sent on and the person's press
   * can swap their pointerdowns, which look the same (`replayed` in
   * pageRules.ts), and `onPress` then runs after the person's mousedown. */
  const onOther = (event: MouseEvent) => {
    notePress(event);
    if (event.type === "mousedown") pressedCount = event.detail;
  };
  /** The double click of a held second click comes back when that click
   * is sent on. */
  const onDoubleClick = (event: MouseEvent) => {
    notePress(event);
    if (swallowDoubleClick) swallow(event);
    swallowDoubleClick = false;
  };
  /** What the click rules are told of a click's target. */
  const clickTarget = (event: MouseEvent) => {
    const target = elementOf(event);
    return (
      target && {
        nodeName: target.nodeName,
        inputType: target instanceof HTMLInputElement ? target.type : "",
      }
    );
  };
  /** Tells of a held click: a right-click, held by its context menu event,
   * counts one. `untouched`: of one that reached the page instead. */
  const tellClick = (
    event: MouseEvent,
    untouched: boolean,
    count = event.detail
  ) => {
    const button = rules.heldButton(event.type);
    tell({
      kind: "click",
      seq,
      x: event.clientX,
      y: event.clientY,
      detail: button ? 1 : count,
      ...(button ? { button } : {}),
      modifiers: rules.modifiersOf(event),
      document: thisDocument,
      untouched,
    });
  };
  /** Whether a click went to the element under the pointer. */
  const underPointer = (event: MouseEvent) =>
    elementOf(event) ===
    rules.innermost(
      document.elementFromPoint(event.clientX, event.clientY),
      (host) =>
        host.shadowRoot?.elementFromPoint(event.clientX, event.clientY) ?? null
    );
  /** A click that reaches the page untouched (`clickUntouched`): it is told
   * like a held one, with a number of its own, and the gate holds what
   * follows it as after one. */
  const passUntouched = (event: MouseEvent) => {
    holding = true;
    seq += 1;
    arrivals.set(event, seq);
    tellClick(event, true);
  };
  /** What naming an element reads off it (`elementName`). */
  const labelledBy = (element: Element) =>
    element
      .getAttribute("aria-labelledby")
      ?.split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ") ?? null;
  const factsOf = (element: Element): ElementFacts => ({
    tag: element.localName,
    role: element.getAttribute("role"),
    type: element instanceof HTMLInputElement ? element.type : "",
    href: element.hasAttribute("href"),
    labelledBy: labelledBy(element),
    ariaLabel: element.getAttribute("aria-label"),
    title: element.getAttribute("title"),
    alt: element.getAttribute("alt"),
    value: element instanceof HTMLInputElement ? element.value : null,
    text: () =>
      element instanceof HTMLElement
        ? element.innerText
        : (element.textContent ?? ""),
  });
  /** A press of the left button: told with what it pressed, on a target
   * whose click the gate would hold, before the page acts on it. */
  const onPress = (event: MouseEvent) => {
    notePress(event);
    // A busy page can handle the next press before the last one's timer.
    conclude?.();
    pressing = undefined;
    overtaken = false;
    const target = clickTarget(event);
    if (!rules.clickHeld({ type: "click", button: 0, detail: 1, target }))
      return;
    if (!heard()) return unheard();
    pressing = presses += 1;
    pressedOn = elementOf(event);
    tell({
      kind: "press",
      press: pressing,
      elements: rules.pressedElements(
        elementOf(event),
        rules.elementAbove,
        factsOf
      ),
      modifiers: rules.modifiersOf(event),
      document: thisDocument,
    });
  };
  /** A press ends: the browser fires its click, if any, right after the
   * release, in the same task, so a press with none by the next task had
   * none. One a click sent on took from it is held, as the browser would
   * have given it. */
  const onRelease = (event: MouseEvent) => {
    notePress(event);
    const press = pressing;
    if (press === undefined) return;
    const taken =
      overtaken && event.type !== "pointercancel" && onPressed(event);
    conclude = () => {
      conclude = undefined;
      if (pressing !== press) return;
      pressing = undefined;
      if (taken) {
        hold(event);
        return tellClick(event, false, pressedCount);
      }
      // What follows is held as after a click that reached the page
      // untouched: typing right after it is no change of the press's.
      holding = true;
      seq += 1;
      tell({ kind: "pressOnly", press, seq, document: thisDocument });
    };
    setTimeout(() => conclude?.());
  };
  /** Whether a click went to the element its press was made on
   * (`clickOnPressed`). */
  const onPressed = (event: MouseEvent) => {
    const target = elementOf(event);
    if (!pressedOn || !target) return rules.clickOnPressed([], -1);
    const { path, facts } = rules.pathFacts(pressedOn, rules);
    return rules.clickOnPressed(facts, path.indexOf(target));
  };
  /** The press a click came of, when the click went to no element pressed:
   * only a press of the left button is noted, and only its click ends it. */
  const strayFrom = (event: MouseEvent, press: number | undefined) =>
    press !== undefined && event.type === "click" && !onPressed(event)
      ? press
      : undefined;
  /** A click that went to no element pressed: its press is told of as one
   * no click on it followed, and what follows is held as after it. */
  const stray = (event: MouseEvent, press: number) => {
    const untouched = rules.strayClickUntouched({ waiting });
    if (!untouched) swallow(event);
    holding = true;
    seq += 1;
    if (untouched) return letStrayThrough(event, press);
    tell({ kind: "pressOnly", press, seq, document: thisDocument });
  };
  /** Tells of the press of a click that went to no element pressed and
   * reaches the page untouched, with the click, whose report the adapter
   * drops. */
  const letStrayThrough = (event: MouseEvent, press: number) => {
    // The target watch notes it as this click, so that its note is taken
    // for no other report.
    arrivals.set(event, seq);
    tell({
      kind: "pressOnly",
      press,
      seq,
      document: thisDocument,
      click: { detail: event.detail },
    });
    tellIfUnreported(event, seq);
  };
  /** Tells of a click let through untouched that never reached Playwright's
   * recorder, which listens on the document as the event goes down: a
   * listener of the page on the window, which runs after the gate's, can
   * stop it first, and then no report of it comes, which the adapter would
   * otherwise await. A listener on the root element runs right after
   * Playwright's; one of the page's on the document after Playwright's that
   * stops the click hides it from both, and the click is then taken for
   * unreported though Playwright reports it. */
  const tellIfUnreported = (event: MouseEvent, at: number) => {
    const root = document.documentElement;
    let reached = false;
    const passing = (seen: Event) => {
      if (seen === event) reached = true;
    };
    root.addEventListener("click", passing, true);
    // The click has gone its way by the next task.
    setTimeout(() => {
      root.removeEventListener("click", passing, true);
      if (!reached)
        tell({ kind: "strayUnreported", seq: at, document: thisDocument });
    });
  };
  const holdClick = (event: MouseEvent) => {
    hold(event);
    swallowDoubleClick = event.type === "click" && event.detail >= 2;
    tellClick(event, false);
  };
  const onClick = (event: MouseEvent) => {
    notePress(event);
    // The press it ends came to a click, if on the element pressed.
    const press = pressing;
    pressing = undefined;
    const click = {
      type: event.type,
      button: event.button,
      detail: event.detail,
      target: clickTarget(event),
    };
    if (!rules.clickHeld(click)) return;
    if (!heard()) return unheard();
    takeClick(event, strayFrom(event, press));
  };
  /** A click the gate would hold: told of as its press when it went to no
   * element pressed, let through when sent on it would reach another
   * element, held otherwise. */
  const takeClick = (event: MouseEvent, strayed: number | undefined) => {
    if (strayed !== undefined) return stray(event, strayed);
    if (rules.clickUntouched({ underPointer: underPointer(event), waiting }))
      return passUntouched(event);
    holdClick(event);
  };
  const mouseRoutes: Record<MouseRoute, (event: MouseEvent) => void> = {
    ignore: () => {},
    // Playwright picks on this click, and goes back to recording.
    endPicking: () => {
      picking = false;
    },
    passOn: passOnEvent,
    noteOnly: onOther,
    press: onPress,
    release: onRelease,
    doubleClick: onDoubleClick,
    click: onClick,
  };
  const onMouse = (event: MouseEvent) => {
    const at = {
      type: event.type,
      x: event.clientX,
      y: event.clientY,
      detail: event.detail,
    };
    mouseRoutes[
      rules.mouseRoute(
        { trusted: event.isTrusted, type: event.type, button: event.button },
        { picking, replayed: rules.replayed(at, passingOn), on, holding }
      )
    ](event);
  };
  for (const type of [
    "pointerdown",
    "mousedown",
    "pointerup",
    "mouseup",
    "pointercancel",
    "click",
    "dblclick",
    "contextmenu",
    "auxclick",
  ] as const)
    window.addEventListener(type, onMouse as EventListener, true);

  const pressOf = (event: KeyboardEvent) => {
    const target = elementOf(event);
    return rules.recordedAsPress({
      key: event.key,
      code: event.code,
      ctrl: event.ctrlKey,
      alt: event.altKey,
      meta: event.metaKey,
      shift: event.shiftKey,
      target: rules.keyTarget(
        target && {
          nodeName: target.nodeName,
          isContentEditable:
            target instanceof HTMLElement && target.isContentEditable,
        }
      ),
      mac: navigator.platform.includes("Mac"),
    });
  };
  const nothingFocused = (event: KeyboardEvent) => {
    const target = event.composedPath()[0];
    return target === document.body || target === document.documentElement;
  };
  const holdKey = (event: KeyboardEvent) => {
    const decided = rules.keyHeld({ on, press: pressOf(event), holding });
    if (!decided.held) return;
    if (!heard()) return unheard();
    hold(event);
    swallowKeyUp.add(event.code);
    tell({
      kind: "key",
      seq,
      typing: decided.typing,
      nothingFocused: nothingFocused(event),
      key: event.key,
      code: event.code,
      modifiers: rules.modifiersOf(event),
      document: thisDocument,
    });
  };
  const keyRoutes: Record<KeyRoute, (event: KeyboardEvent) => void> = {
    ignore: () => {},
    keyUp: (event) => {
      if (swallowKeyUp.delete(event.code)) swallow(event);
    },
    arrived: () => {
      passingKey = undefined;
      arrived();
    },
    consider: holdKey,
  };
  const onKey = (event: KeyboardEvent) => {
    conclude?.();
    keyRoutes[
      rules.keyRoute(
        {
          trusted: event.isTrusted,
          type: event.type,
          key: event.key,
          code: event.code,
          composing: event.isComposing,
        },
        { picking, passingKey }
      )
    ](event);
  };
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("keyup", onKey, true);
}
