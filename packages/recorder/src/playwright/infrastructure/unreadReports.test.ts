import { describe, expect, it } from "vitest";

import { bareReportOf, toldInPart, toldOfUnread } from "./unreadReports";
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

describe("a report the adapter read only in part", () => {
  const report = {
    type: "assertVisible",
    selector: 'internal:role=heading[name="Cart"i]',
    target: null,
    values: {},
  };

  it("is told as Playwright reported it, its target listed as incomplete, with the recorder's error", () => {
    expect(toldInPart(report, new Error("Target page closed."))).toEqual({
      ...report,
      incomplete: ["targetRef"],
      detail: "Target page closed.",
    });
  });
});

describe("what is told of a report that could not be read", () => {
  const cause = new Error("It broke.");
  const click = { name: "click", button: "left", clickCount: 1 };

  const page = pageId("page_1");

  it("is the report told bare, its target listed as incomplete, with the recorder's error, for a report of an open page", () => {
    expect(
      toldOfUnread(page, { action: click, revision: false, cause })
    ).toEqual({
      kind: "interactionReported",
      page,
      report: {
        type: "click",
        selector: null,
        target: null,
        values: { button: "left", clickCount: 1 },
        incomplete: ["targetRef"],
        detail: "It broke.",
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
      kind: "revisionLost",
      page,
      type: "fill",
      detail: "It broke.",
    });
    expect(
      toldOfUnread(page, { action: undefined, revision: true, cause })
    ).toEqual({ kind: "revisionLost", page, detail: "It broke." });
  });

  it("is a lost report with the error for a report of no open page, or one that could not be decoded, of its page when that is open", () => {
    const lost = { kind: "reportLost", detail: "It broke." };
    expect(
      toldOfUnread(undefined, { action: click, revision: false, cause })
    ).toEqual(lost);
    expect(
      toldOfUnread(undefined, { action: click, revision: true, cause })
    ).toEqual(lost);
    expect(
      toldOfUnread(page, { action: undefined, revision: false, cause })
    ).toEqual({ ...lost, page });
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
        kind: "reportLost",
        detail: "an error that cannot be shown",
      });
  });
});
