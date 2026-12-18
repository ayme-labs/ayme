import { describe, expect, it } from "vitest";

import {
  bareReportOf,
  readInPart,
  toldOfUnread,
  withoutElement,
} from "./unreadReports";
import { pageId } from "../../../testing/ids";

describe("a report of Playwright's the adapter could not read", () => {
  it("is told bare: its type and what Playwright said of the input, with no element", () => {
    expect(
      bareReportOf({
        name: "click",
        selector: 'internal:role=button[name="Save"i]',
        ref: "e2",
        ariaSnapshot: '- button "Save" [ref=e2]',
        signals: [],
        button: "left",
        clickCount: 1,
        modifiers: 0,
        trial: false,
        position: { x: 3, y: 4 },
      })
    ).toEqual({
      type: "click",
      selector: null,
      target: null,
      values: { button: "left", clickCount: 1, modifiers: 0, trial: false },
    });
  });

  it("keeps a choice's options and an upload's files, lists of plain values", () => {
    expect(
      bareReportOf({ name: "select", selector: "#size", options: ["M", "L"] })
    ).toEqual({
      type: "select",
      selector: null,
      target: null,
      values: { options: ["M", "L"] },
    });
    expect(
      bareReportOf({
        name: "setInputFiles",
        files: ["a.txt", "b.txt"],
        mixed: ["a", { b: 1 }],
      })?.values
    ).toEqual({ files: ["a.txt", "b.txt"] });
  });
});

describe("what a person is told of a report the adapter could not read", () => {
  const failed = new Error("Cannot read properties of null.");

  it("says the step is in the recording without its element", () => {
    expect(withoutElement("click", failed)).toEqual({
      kind: "notRecorded",
      message:
        "A step is in the recording without its element: the recorder could not read Playwright's report of a click. The recorder's error: Cannot read properties of null.",
    });
  });

  it("says the step is in the recording as Playwright reported it, when what the adapter reads of the page besides failed", () => {
    expect(readInPart("setInputFiles", failed).message).toBe(
      "A step is in the recording as Playwright reported it, without what the recorder reads of the page besides: the recorder could not finish reading the setInputFiles. The recorder's error: Cannot read properties of null."
    );
  });
});

describe("what is told of a report that could not be read", () => {
  const cause = new Error("It broke.");
  const click = { name: "click", button: "left", clickCount: 1 };

  const page = pageId("page_1");

  it("is the report told bare, with a warning that it has no element, for a report of an open page", () => {
    expect(
      toldOfUnread(page, { action: click, revision: false, cause })
    ).toEqual({
      warning: withoutElement("click", cause),
      signal: {
        kind: "interactionReported",
        page,
        report: {
          type: "click",
          selector: null,
          target: null,
          values: { button: "left", clickCount: 1 },
        },
      },
    });
  });

  it("is a lost revision of its page, of the type Playwright gave when it could be decoded, with the error", () => {
    expect(
      toldOfUnread(page, {
        action: { name: "fill", text: "mi" },
        revision: true,
        cause,
      })
    ).toEqual({
      signal: {
        kind: "revisionLost",
        page,
        type: "fill",
        detail: "It broke.",
      },
    });
    expect(
      toldOfUnread(page, { action: undefined, revision: true, cause })
    ).toEqual({
      signal: { kind: "revisionLost", page, detail: "It broke." },
    });
  });

  it("is a lost report with the error for a report of no open page, or one that could not be decoded", () => {
    const lost = { signal: { kind: "reportLost", detail: "It broke." } };
    expect(
      toldOfUnread(undefined, { action: click, revision: false, cause })
    ).toEqual(lost);
    expect(
      toldOfUnread(undefined, { action: click, revision: true, cause })
    ).toEqual(lost);
    expect(
      toldOfUnread(page, { action: undefined, revision: false, cause })
    ).toEqual(lost);
  });

  it("gives an error that cannot be shown, or whose message is no text, as such", () => {
    const symbolic = Object.assign(new Error(), {
      message: Symbol("message"),
    });
    for (const unshowable of [Object.create(null), symbolic])
      expect(
        toldOfUnread(undefined, {
          action: undefined,
          revision: false,
          cause: unshowable,
        })
      ).toEqual({
        signal: { kind: "reportLost", detail: "an error that cannot be shown" },
      });
  });
});
