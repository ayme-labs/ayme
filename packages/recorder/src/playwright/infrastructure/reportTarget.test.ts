import { describe, expect, it } from "vitest";

import { pictureRef } from "../../timeline/domain";
import type { HeldClick } from "./pageRules";
import { clickDocumentId } from "../../../testing/ids";
import {
  heldClickOf,
  reportedClick,
  reportTarget,
  sentOn,
  type AwaitedClick,
  type InputNote,
} from "./reportTarget";

it("preserves the original count and identity only for a matched left click", () => {
  const held = { document: "doc", seq: 3, count: 3, button: "left" } as const;
  expect(heldClickOf({ name: "click" }, held)).toEqual({
    document: clickDocumentId("doc"),
    seq: 3,
    count: 3,
  });
  for (const button of ["right", "middle"] as const)
    expect(heldClickOf({ name: "click" }, { ...held, button })).toBeUndefined();
  expect(heldClickOf({ name: "check" }, held)).toBeUndefined();
  expect(heldClickOf({ name: "click" }, null)).toBeUndefined();
});

it("says of a matched left click that it selected text", () => {
  const held = {
    document: "doc",
    seq: 2,
    count: 2,
    button: "left",
    selectedText: true,
  } as const;
  expect(heldClickOf({ name: "click" }, held)).toMatchObject({
    selectedText: true,
  });
});

// Playwright's picture of the page at a click: the link lists, the icon
// inside it does not.
const tree = [
  `- generic [ref=e1]:`,
  `  - link "Docs" [ref=e2]`,
  `  - button "Save" [ref=e3]`,
].join("\n");
const click = (ref: string) => ({ name: "click", ref, ariaSnapshot: tree });
// A note of a click no page held.
const note = (under: string, ...chain: string[]): InputNote => ({
  type: "click",
  chain,
  under,
  held: null,
});
/** The `seq`th click the document "doc" held. */
const held = (seq: number): HeldClick => ({ document: "doc", seq });

describe("the element a report's input acted on", () => {
  it("is the one its own note names: the note whose element under the pointer is the one Playwright's ref names", () => {
    expect(
      reportTarget(
        click("e2"),
        [note("e3", "e3"), note("e2", "e2", "e1")],
        null
      )
    ).toEqual({
      target: { ref: pictureRef("e2"), tree },
      fromSelector: false,
    });
  });

  it("is read through the selector for a click whose own note has not come, keeping Playwright's ref", () => {
    expect(reportTarget(click("e2"), [note("e3", "e3")], null)).toEqual({
      fromSelector: true,
    });
  });

  it("is never another click's, for a click on an element the picture does not list whose own note has not come: it is read through the selector", () => {
    expect(reportTarget(click("e9"), [note("e3", "e3")], null)).toEqual({
      target: { ref: null, tree, ancestors: [] },
      fromSelector: true,
    });
  });

  it("is its own note's, for a click on an element the picture does not list: the nearest ancestor the picture lists", () => {
    expect(
      reportTarget(
        click("e9"),
        [note("e3", "e3"), note("e9", "e9", "e2")],
        null
      )
    ).toEqual({
      target: { ref: null, tree, ancestors: [pictureRef("e2")] },
      fromSelector: true,
    });
  });

  it("names only the ancestors the picture lists, nearest first", () => {
    expect(
      reportTarget(click("e9"), [note("e9", "e9", "e8", "e2", "e1")], null)
    ).toEqual({
      target: {
        ref: null,
        tree,
        ancestors: [pictureRef("e2"), pictureRef("e1")],
      },
      fromSelector: true,
    });
  });

  it("takes only a note of an event a report of its kind is of: a key's note is no click's", () => {
    const key: InputNote = {
      type: "keydown",
      chain: ["e3"],
      under: "e2",
      held: null,
    };

    expect(reportTarget(click("e2"), [key], null)).toEqual({
      fromSelector: true,
    });
  });

  it("takes no click's note for a report of a kind no note is of", () => {
    expect(
      reportTarget(
        { name: "navigate", ref: "e2", ariaSnapshot: tree },
        [note("e2", "e3")],
        null
      )
    ).toEqual({ fromSelector: false });
  });

  it("keeps the report's own target when the report has no picture", () => {
    expect(
      reportTarget({ name: "click", ref: "e2" }, [note("e2", "e2")], null)
    ).toEqual({ fromSelector: false });
  });
});

describe("the element a held click's report names", () => {
  // The issue's page: a star clicked inside button A, which the page then
  // moved into button B, where it is clicked again.
  const moved = [
    `- generic [ref=e1]:`,
    `  - button "Alpha" [ref=e2]`,
    `  - button "Beta" [ref=e4]:`,
    `    - generic [ref=e3]: Star`,
  ].join("\n");
  const rightClick = { name: "click", ref: "e3", ariaSnapshot: moved };
  const inA: InputNote = {
    type: "click",
    chain: ["e2", "e1"],
    under: "e3",
    held: held(1),
  };

  it("is never an earlier click's, though its note names the same element under the pointer: a report that comes before its own note is read through the selector", () => {
    expect(reportTarget(rightClick, [inA], held(2))).toEqual({
      fromSelector: true,
    });
  });

  it("is its own click's note, once that has come", () => {
    const inB: InputNote = {
      type: "contextmenu",
      chain: ["e4", "e1"],
      under: "e3",
      held: held(2),
    };

    expect(reportTarget(rightClick, [inA, inB], held(2))).toEqual({
      target: { ref: pictureRef("e4"), tree: moved },
      fromSelector: false,
    });
  });

  it("takes no note of an event that is no held click's, as the release of the right-click, which reaches the page before the click is sent on", () => {
    const release: InputNote = {
      type: "auxclick",
      chain: ["e2", "e1"],
      under: "e3",
      held: null,
    };

    expect(reportTarget(rightClick, [release], held(2))).toEqual({
      fromSelector: true,
    });
  });

  it("takes no note of a click another document held under the same number", () => {
    const elsewhere: InputNote = {
      ...inA,
      held: { document: "gone", seq: 2 },
    };

    expect(reportTarget(rightClick, [elsewhere], held(2))).toEqual({
      fromSelector: true,
    });
  });

  it("is its own click's note for a click on an element the picture does not list, which Playwright's report gives no ref", () => {
    const own: InputNote = {
      type: "click",
      chain: ["e9", "e4", "e1"],
      under: null,
      held: held(2),
    };

    expect(
      reportTarget({ name: "click", ariaSnapshot: moved }, [inA, own], held(2))
    ).toEqual({
      target: {
        ref: null,
        tree: moved,
        ancestors: [pictureRef("e4"), pictureRef("e1")],
      },
      fromSelector: true,
    });
  });

  it("is its own click's note for a middle click Playwright reports as a check", () => {
    const own: InputNote = {
      type: "auxclick",
      chain: ["e4", "e1"],
      under: "e3",
      held: held(2),
    };

    expect(
      reportTarget({ ...rightClick, name: "check" }, [own], held(2))
    ).toEqual({
      target: { ref: pictureRef("e4"), tree: moved },
      fromSelector: false,
    });
  });

  it("is no held click's note for a click no page held", () => {
    expect(reportTarget(rightClick, [inA], null)).toEqual({
      fromSelector: true,
    });
  });
});

describe("the held click a report is of", () => {
  const sent = (
    seq: number,
    count = 1,
    button: AwaitedClick["button"] = "left"
  ): AwaitedClick => ({ ...held(seq), count, button });
  const left = { name: "click", button: "left", clickCount: 1 };

  it("awaits, of the clicks sent on before, only the last: Playwright holds back at most one click's report", () => {
    expect(sentOn([sent(1), sent(2)], sent(3))).toEqual([sent(2), sent(3)]);
  });

  it("is the oldest awaited click it can be of: Playwright gives a click it held back with the next click's report", () => {
    expect(reportedClick([sent(1), sent(2)], left)).toEqual({
      of: held(1),
      awaited: [sent(2)],
    });
  });

  it("is a double click's second click, for the one report Playwright gives of both, and the first is awaited no more", () => {
    expect(
      reportedClick([sent(1, 1), sent(2, 2)], { ...left, clickCount: 2 })
    ).toEqual({ of: held(2), awaited: [] });
  });

  it("is a click of the report's button: a right-click's report is no left click's", () => {
    expect(
      reportedClick([sent(1), sent(2, 1, "right")], {
        ...left,
        button: "right",
      })
    ).toEqual({ of: held(2), awaited: [] });
  });

  it("is a single left or middle click for a check or an uncheck, which name no button and no count, never a right-click", () => {
    expect(
      reportedClick([sent(1, 1, "right"), sent(2, 1, "middle")], {
        name: "check",
      })
    ).toEqual({ of: held(2), awaited: [] });
  });

  // Issue #1552: Playwright replaces a left click's report it still holds
  // back with that of a click of the same element with a higher count, as
  // of a press made right after the click and released on another element.
  it("is the click before a click released on another element, for a report Playwright replaced with that one's, and both are awaited no more", () => {
    const stray: AwaitedClick = { ...sent(2, 2), stray: true };
    expect(
      reportedClick([sent(1, 1), stray], { ...left, clickCount: 2 })
    ).toEqual({ of: held(1), awaited: [] });
  });

  it("is a click released on another element, for its own report", () => {
    const stray: AwaitedClick = { ...sent(2), stray: true };
    expect(reportedClick([stray, sent(3)], left)).toEqual({
      of: held(2),
      awaited: [sent(3)],
    });
  });

  it("is the click before one released on another element, never a click sent on after it, which stays awaited", () => {
    const stray: AwaitedClick = { ...sent(2, 2), stray: true };
    expect(
      reportedClick([sent(1, 1), stray, sent(3, 1)], { ...left, clickCount: 2 })
    ).toEqual({ of: held(1), awaited: [sent(3, 1)] });
  });

  it("passes over a click released on another element in looking for the click a report replaced", () => {
    const second: AwaitedClick = { ...sent(2, 2), stray: true };
    const third: AwaitedClick = { ...sent(3, 3), stray: true };
    expect(
      reportedClick([sent(1, 1), second, third], { ...left, clickCount: 3 })
    ).toEqual({ of: held(1), awaited: [] });
  });

  it("is a click released on another element itself when no click before it has a lower count: its report replaced none", () => {
    const stray: AwaitedClick = { ...sent(2), stray: true };
    expect(reportedClick([sent(1, 1, "right"), stray], left)).toEqual({
      of: held(2),
      awaited: [],
    });
  });

  it("is none, and leaves every click awaited, for a report of no awaited click", () => {
    expect(reportedClick([sent(1)], { ...left, clickCount: 2 })).toEqual({
      of: null,
      awaited: [sent(1)],
    });
  });

  it("is none for a report of the keyboard", () => {
    expect(reportedClick([sent(1)], { name: "press" })).toEqual({
      of: null,
      awaited: [sent(1)],
    });
  });
});
