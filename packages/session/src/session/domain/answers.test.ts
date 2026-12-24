import { expect, it } from "vitest";

import { RunError } from "./run";

import {
  joinedAnswer,
  openedAnswer,
  paramsNotJson,
  paramsUnreadable,
  refusedUrlNote,
  runFailed,
  unanswerable,
  withBuildLine,
} from "./answers";

// The sentences the process answers with, for what went wrong outside the
// Session: each takes why from an error's message and ends it with its own
// full stop.

it("--params that is not JSON is answered with the parser's reason, its own dots kept and its full stop not doubled", () => {
  expect(
    paramsNotJson(`Unexpected token 'a', "a.b" is not valid JSON`, "default")
  ).toEqual({
    ok: false,
    text: `--params is not JSON: Unexpected token 'a', "a.b" is not valid JSON. Give the tool's input as one JSON object, as ayme -s=default tools prints its parameters.`,
  });
  expect(paramsNotJson("Unexpected end of JSON input.", "default")).toEqual({
    ok: false,
    text: "--params is not JSON: Unexpected end of JSON input. Give the tool's input as one JSON object, as ayme -s=default tools prints its parameters.",
  });
});

it("a --params file that cannot be read is answered with why, its own dots kept and its full stop not doubled", () => {
  expect(
    paramsUnreadable(
      "input.json",
      "ENOENT: no such file or directory, open 'input.json'"
    )
  ).toEqual({
    ok: false,
    text: "--params @input.json names a file ayme cannot read: ENOENT: no such file or directory, open 'input.json'.",
  });
  expect(paramsUnreadable("input.json", "The file is locked.")).toEqual({
    ok: false,
    text: "--params @input.json names a file ayme cannot read: The file is locked.",
  });
});

it("an answer that cannot be written says why, its own dots kept and its full stop not doubled", () => {
  expect(unanswerable("Basket.items.toJSON threw: no items.")).toEqual({
    ok: false,
    text: "ayme could not write the answer to this command: Basket.items.toJSON threw: no items.",
  });
});

it("puts the build line after the Tab line of a failed answer too, and keeps the data it carries", () => {
  const data = { pageObjectCodeFailures: [] };

  expect(
    withBuildLine(
      { ok: false, text: "Tab t1: Shop\nNo.", data },
      { buildFailing: "Build failed" }
    )
  ).toEqual({ ok: false, text: "Tab t1: Shop\nBuild failed\nNo.", data });
});

it.each([undefined, "Index files skipped."])(
  "the start on a new browser says where it is, how to end it, and the line on index files %s",
  (skipped) => {
    expect(
      openedAnswer("http://127.0.0.1:9222", "default", [], skipped)
    ).toEqual({
      ok: true,
      text: `A Session started on a new browser at http://127.0.0.1:9222.\n${skipped === undefined ? "" : `${skipped}\n`}Connect your browser automation to that address. ayme -s=default close ends the Session and closes the browser.`,
      data: { address: "http://127.0.0.1:9222", indexFilesSkipped: skipped },
    });
  }
);

it("the start on a joined browser names the options of the Playwright config it does not get, and nothing when there are none", () => {
  expect(joinedAnswer("http://127.0.0.1:9222", "default", [])).toEqual({
    ok: true,
    text: "A Session started on the browser at http://127.0.0.1:9222.\nayme -s=default detach ends the Session and leaves the browser running.",
    data: { address: "http://127.0.0.1:9222" },
  });
  expect(
    joinedAnswer("http://127.0.0.1:9222", "default", ["baseURL"]).text
  ).toBe(
    "A Session started on the browser at http://127.0.0.1:9222.\nayme does not apply your Playwright config's baseURL to a browser it attaches to.\nayme -s=default detach ends the Session and leaves the browser running."
  );
  expect(
    joinedAnswer("http://127.0.0.1:9222", "default", [
      "baseURL",
      "locateOnlyVisible",
    ]).text
  ).toContain(
    "\nayme does not apply your Playwright config's baseURL and locateOnlyVisible to a browser it attaches to.\n"
  );
});

it("the start on a browser ayme opened names the options the Playwright projects do not agree on, and nothing when there are none", () => {
  const started =
    "A Session started on a new browser at http://127.0.0.1:9222.\nConnect your browser automation to that address. ayme -s=default close ends the Session and closes the browser.";
  const textWith = (...unapplied: string[]) =>
    openedAnswer("http://127.0.0.1:9222", "default", unapplied).text;

  expect(textWith()).toBe(started);
  expect(textWith("baseURL")).toBe(
    `${started}\nYour Playwright projects do not agree on baseURL, so ayme does not apply it. Use full URLs.`
  );
  expect(textWith("locateOnlyVisible")).toBe(
    `${started}\nYour Playwright projects do not agree on locateOnlyVisible, so ayme does not apply it.`
  );
  expect(textWith("baseURL", "locateOnlyVisible")).toBe(
    `${started}\nYour Playwright projects do not agree on baseURL and locateOnlyVisible, so ayme applies neither. Use full URLs.`
  );
});

it("the start on a browser ayme opened has the line on index files before how to connect, and the options it does not apply last", () => {
  expect(
    openedAnswer(
      "http://127.0.0.1:9222",
      "default",
      ["baseURL"],
      "Index files skipped."
    ).text
  ).toBe(
    "A Session started on a new browser at http://127.0.0.1:9222.\nIndex files skipped.\nConnect your browser automation to that address. ayme -s=default close ends the Session and closes the browser.\nYour Playwright projects do not agree on baseURL, so ayme does not apply it. Use full URLs."
  );
});

const REFUSED =
  'page.apply: Protocol error (Page.navigate): Cannot navigate to invalid URL\nCall log:\n  - navigating to "/shop.html", waiting until "load"\n';
const BASE_URL_UNAPPLIED =
  "ayme does not apply your Playwright config's baseURL to a browser it attaches to. Use a full URL, or start the Session with ayme open.";

it("a failed Run the Session has a note on is answered with Playwright's error and then the note, before the tree of its changes", () => {
  expect(
    runFailed(new RunError(REFUSED, "Basket po1"), BASE_URL_UNAPPLIED)
  ).toEqual({
    ok: false,
    text: [
      REFUSED.trimEnd(),
      BASE_URL_UNAPPLIED,
      "",
      "changes:",
      "Basket po1",
    ].join("\n"),
  });
});

it("a failed Run the Session has no note on is answered with its error alone", () => {
  expect(runFailed(new RunError(REFUSED), undefined)).toEqual({
    ok: false,
    text: REFUSED,
  });
});

it("says why the browser refused a URL only when it does not get the config's baseURL", () => {
  const both = ["baseURL", "locateOnlyVisible"];
  expect(refusedUrlNote(both, false)).toBe(BASE_URL_UNAPPLIED);
  expect(refusedUrlNote(both, false, ["locateOnlyVisible"])).toBe(
    BASE_URL_UNAPPLIED
  );
  // ayme open would not apply it either.
  expect(refusedUrlNote(both, false, ["baseURL"])).toBe(
    "ayme does not apply your Playwright config's baseURL to a browser it attaches to. Use a full URL."
  );
  expect(refusedUrlNote(both, true)).toBe(
    "Your Playwright projects do not agree on baseURL, so ayme does not apply it. Use full URLs."
  );
  expect(refusedUrlNote(["locateOnlyVisible"], false)).toBeUndefined();
  expect(refusedUrlNote(["locateOnlyVisible"], true)).toBeUndefined();
});
