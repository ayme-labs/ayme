import { expect, it } from "vitest";

import {
  pageObjectCodeBlock,
  pageObjectCodeSentence,
  type PageObjectCodeFailure,
} from "./pageObjectCodeFailure";

// Unit tests: the one sentence of Page Object Code that threw, and the block
// that lists it, from hand-written failures.

const failure: PageObjectCodeFailure = {
  where: "LoginPage",
  what: "present",
  error: "ReferenceError: URLPattern is not defined",
};

it("ends the sentence with the file and line of the code that threw, when there are some", () => {
  expect(
    pageObjectCodeSentence({ ...failure, location: "ayme/pom/AppPage.ts:12" })
  ).toBe(
    "LoginPage: its present predicate threw ReferenceError: URLPattern is not defined. (ayme/pom/AppPage.ts:12)"
  );
});

it("ends the sentence at its full stop without them", () => {
  expect(pageObjectCodeSentence(failure)).toBe(
    "LoginPage: its present predicate threw ReferenceError: URLPattern is not defined."
  );
});

it("lists the same sentence in the block", () => {
  expect(
    pageObjectCodeBlock([{ ...failure, location: "ayme/pom/AppPage.ts:12" }])
  ).toBe(
    "Page Object Code threw on this Tab, so ayme leaves out what it reads:\n- LoginPage: its present predicate threw ReferenceError: URLPattern is not defined. (ayme/pom/AppPage.ts:12)"
  );
});
