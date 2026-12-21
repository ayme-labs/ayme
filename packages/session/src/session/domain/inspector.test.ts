import { describe, expect, it } from "vitest";

import { notedRuns } from "./inspector";

// notedRuns: the note the Session adds under a failed Run's error, in what
// the Inspector's contract answers and tells the window.

const NOTE = "Use a full URL.";
const noteOf = (error: string) =>
  error.includes("invalid URL") ? NOTE : undefined;
const refused = {
  id: "1",
  status: "failed",
  error: "Cannot navigate to invalid URL",
};
const noted = { ...refused, note: NOTE };

describe("notedRuns", () => {
  it("notes the failed Runs of the state getState answers, of a command's answer and of an event", () => {
    const runs = [refused];

    expect(notedRuns({ revision: 1, runs }, noteOf)).toEqual({
      revision: 1,
      runs: [noted],
    });
    expect(
      notedRuns({ state: { revision: 1, runs }, error: "x" }, noteOf)
    ).toEqual({ state: { revision: 1, runs: [noted] }, error: "x" });
    expect(
      notedRuns({ type: "state", state: { revision: 1, runs } }, noteOf)
    ).toEqual({ type: "state", state: { revision: 1, runs: [noted] } });
  });

  it("leaves a Run that did not fail, failed with no error, or failed with an error that has no note", () => {
    const runs = [
      { id: "1", status: "succeeded", error: "Cannot navigate to invalid URL" },
      { id: "2", status: "failed" },
      { id: "3", status: "failed", error: "Timeout 1000ms exceeded." },
      null,
    ];

    expect(notedRuns({ runs }, noteOf)).toEqual({ runs });
  });

  it("gives back the very data it was handed when no Run gained a note", () => {
    const state = {
      revision: 1,
      runs: [
        { id: "1", status: "succeeded" },
        { id: "2", status: "failed", error: "Timeout 1000ms exceeded." },
      ],
    };
    const answer = { state };

    expect(notedRuns(state, noteOf)).toBe(state);
    expect(notedRuns(answer, noteOf)).toBe(answer);
  });

  it.each([
    ["nothing", undefined],
    ["null", null],
    ["text", "pom definition"],
    ["a look", { elements: [] }],
    ["an answer whose state is not data", { state: null }],
    ["a state without Runs", { state: { revision: 1 } }],
  ])("leaves %s as it is", (_, data) => {
    expect(notedRuns(data, noteOf)).toBe(data);
  });
});
