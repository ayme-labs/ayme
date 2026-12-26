import { describe, expect, it } from "vitest";

import {
  failuresIn,
  pageObjectCodeBlock,
  pageObjectCodeError,
  pageObjectCodeSentence,
  type PageObjectCodeFailure,
  type PageObjectCodeKind,
} from "./pageObjectCodeFailure";

const HEAD =
  "Page Object Code threw on this Tab, so ayme leaves out what it reads:";
const failure = (
  where: string,
  what: PageObjectCodeKind,
  error: string
): PageObjectCodeFailure => ({ where, what, error });
const present = (where: string, error = "ReferenceError: URLPattern") =>
  failure(where, "present", error);

describe("the block of Page Object Code that threw", () => {
  it("is nothing while nothing threw", () => {
    expect(pageObjectCodeBlock([])).toBeUndefined();
  });

  it("gives each failure its own line, in order, naming the Page Object, the code and the error", () => {
    expect(
      pageObjectCodeBlock([
        failure("ChildThrows.panels", "method", "Error: no list"),
        failure("GetterThrows.panel", "getter", "Error: no panel"),
        failure("AvailableThrows.save", "available", "Error: no store"),
      ])
    ).toBe(
      [
        HEAD,
        "- ChildThrows.panels: Error in its method: Error: no list.",
        "- GetterThrows.panel: Error in its getter: Error: no panel.",
        "- AvailableThrows.save: Error in its available predicate: Error: no store.",
      ].join("\n")
    );
  });

  describe("grouping the lines with the same code, error and place", () => {
    it("names two or three Page Objects with their, and nothing more", () => {
      expect(
        pageObjectCodeBlock([present("LoginPage"), present("SignUpPage")])
      ).toBe(
        `${HEAD}\n- LoginPage and SignUpPage: Error in their present predicate: ReferenceError: URLPattern.`
      );
      expect(
        pageObjectCodeBlock([
          present("LoginPage"),
          present("SignUpPage"),
          present("HomePage"),
        ])
      ).toBe(
        `${HEAD}\n- LoginPage, SignUpPage and HomePage: Error in their present predicate: ReferenceError: URLPattern.`
      );
    });

    it("names three and then how many more", () => {
      const names = ["LoginPage", "SignUpPage", "HomePage", "A", "B"];
      expect(pageObjectCodeBlock(names.map((name) => present(name)))).toBe(
        `${HEAD}\n- LoginPage, SignUpPage, HomePage and 2 more: Error in their present predicate: ReferenceError: URLPattern.`
      );
      expect(
        pageObjectCodeBlock(
          [...names, ...Array.from({ length: 10 }, (_, i) => `P${i}`)].map(
            (name) => present(name)
          )
        )
      ).toBe(
        `${HEAD}\n- LoginPage, SignUpPage, HomePage and 12 more: Error in their present predicate: ReferenceError: URLPattern.`
      );
      expect(
        pageObjectCodeBlock(
          ["LoginPage", "SignUpPage", "HomePage", "A"].map((name) =>
            present(name)
          )
        )
      ).toBe(
        `${HEAD}\n- LoginPage, SignUpPage, HomePage and 1 more: Error in their present predicate: ReferenceError: URLPattern.`
      );
    });

    it("names each Page Object once, and counts the rest over the Page Objects named, not the failures", () => {
      const once = ["Item.label", "Item.label", "Item.label", "Item.label"];
      expect(
        pageObjectCodeBlock(
          once.map((where) => failure(where, "getter", "Error: x"))
        )
      ).toBe(`${HEAD}\n- Item.label: Error in its getter: Error: x.`);
      const repeated = ["A", "A", "B", "B", "C", "D", "D"];
      expect(
        pageObjectCodeBlock(
          repeated.map((where) => failure(where, "getter", "Error: x"))
        )
      ).toBe(`${HEAD}\n- A, B, C and 1 more: Error in their getter: Error: x.`);
      expect(
        pageObjectCodeBlock(
          ["A", "A", "B"].map((where) => failure(where, "getter", "Error: x"))
        )
      ).toBe(`${HEAD}\n- A and B: Error in their getter: Error: x.`);
    });

    it("groups every kind, the root predicate too, and keeps a group where its first line was", () => {
      expect(
        pageObjectCodeBlock([
          failure("A", "root", "Error: x"),
          present("B"),
          failure("C", "root", "Error: x"),
          failure("D", "getter", "Error: x"),
        ])
      ).toBe(
        [
          HEAD,
          "- A and C: Error in their root predicate: Error: x.",
          "- B: Error in its present predicate: ReferenceError: URLPattern.",
          "- D: Error in its getter: Error: x.",
        ].join("\n")
      );
    });

    it("keeps apart lines with another code or another error", () => {
      expect(
        pageObjectCodeBlock([
          present("A", "Error: one"),
          present("B", "Error: two"),
          failure("C", "root", "Error: one"),
        ])
      ).toBe(
        [
          HEAD,
          "- A: Error in its present predicate: Error: one.",
          "- B: Error in its present predicate: Error: two.",
          "- C: Error in its root predicate: Error: one.",
        ].join("\n")
      );
    });
  });

  describe("the sentence for a place that names the Page Object already", () => {
    it.each([
      ["constructor", "Error in its constructor: Error: x."],
      ["present", "Error in its present predicate: Error: x."],
      ["root", "Error in its root predicate: Error: x."],
      ["getter", "Error in its getter: Error: x."],
      ["method", "Error in its method: Error: x."],
      ["available", "Error in its available predicate: Error: x."],
    ] as const)("is the %s's without its path", (what, sentence) => {
      const threw = failure("Shop.cart", what, "Error: x");

      expect(pageObjectCodeError(threw)).toBe(sentence);
      expect(pageObjectCodeSentence(threw)).toBe(`Shop.cart: ${sentence}`);
    });

    it("keeps the file and line of the code that threw", () => {
      expect(
        pageObjectCodeError({
          ...failure("Shop.cart", "getter", "Error: x"),
          location: "ayme/pom/Shop.ts:3",
        })
      ).toBe("Error in its getter: Error: x. (ayme/pom/Shop.ts:3)");
    });
  });

  describe("the file and line of the code that threw", () => {
    const AT = "ayme/pom/AppPage.ts:12";
    const located = (where: string, location?: string, error = "Error: x") => ({
      ...failure(where, "present", error),
      ...(location === undefined ? {} : { location }),
    });

    it("ends a sentence, and the same sentence in the block, with them when there are some, and at its full stop without", () => {
      expect(pageObjectCodeSentence(located("LoginPage", AT))).toBe(
        `LoginPage: Error in its present predicate: Error: x. (${AT})`
      );
      expect(pageObjectCodeSentence(located("LoginPage"))).toBe(
        "LoginPage: Error in its present predicate: Error: x."
      );
      expect(pageObjectCodeBlock([located("LoginPage", AT)])).toBe(
        `${HEAD}\n- LoginPage: Error in its present predicate: Error: x. (${AT})`
      );
    });

    it("ends a grouped line with the location its failures share", () => {
      expect(pageObjectCodeBlock([located("A", AT), located("B", AT)])).toBe(
        `${HEAD}\n- A and B: Error in their present predicate: Error: x. (${AT})`
      );
      expect(
        pageObjectCodeBlock([
          located("A", AT),
          located("B", AT),
          located("C", AT),
          located("D", AT),
        ])
      ).toBe(
        `${HEAD}\n- A, B, C and 1 more: Error in their present predicate: Error: x. (${AT})`
      );
    });

    it("keeps apart the same error thrown at another place, each line with its own location, and one thrown at none", () => {
      expect(
        pageObjectCodeBlock([
          located("A", AT),
          located("B", "ayme/pom/Other.ts:3"),
          located("C"),
          located("D", AT),
        ])
      ).toBe(
        [
          HEAD,
          `- A and D: Error in their present predicate: Error: x. (${AT})`,
          "- B: Error in its present predicate: Error: x. (ayme/pom/Other.ts:3)",
          "- C: Error in its present predicate: Error: x.",
        ].join("\n")
      );
    });

    it("keeps a location apart per group, and ends a line that names one Page Object with it", () => {
      expect(
        pageObjectCodeBlock([
          located("A", AT, "Error: one"),
          located("B", AT, "Error: one"),
          located("C", "ayme/pom/C.ts:1", "Error: two"),
          located("C", "ayme/pom/C.ts:1", "Error: two"),
        ])
      ).toBe(
        [
          HEAD,
          `- A and B: Error in their present predicate: Error: one. (${AT})`,
          "- C: Error in its present predicate: Error: two. (ayme/pom/C.ts:1)",
        ].join("\n")
      );
    });
  });
});

describe("the block when ayme's own diagnostics join it", () => {
  const DIAGNOSTIC_HEAD = "ayme leaves out what it can't read on this Tab:";
  const diagnostic = (text: string) => ({ diagnostic: text });

  it("takes the heading of the diagnostics and one line each, in order, and one line for identical diagnostics", () => {
    expect(
      pageObjectCodeBlock([
        diagnostic("Drawer: its root matches 2 elements."),
        diagnostic("Broken: its link is not a browser locator."),
        diagnostic("Drawer: its root matches 2 elements."),
      ])
    ).toBe(
      [
        DIAGNOSTIC_HEAD,
        "- Drawer: its root matches 2 elements.",
        "- Broken: its link is not a browser locator.",
      ].join("\n")
    );
  });

  it("lists the failures, grouped, before the diagnostics, under the diagnostics' heading", () => {
    expect(
      pageObjectCodeBlock([
        diagnostic("Broken: its link is not a browser locator."),
        present("A"),
        present("B"),
      ])
    ).toBe(
      [
        DIAGNOSTIC_HEAD,
        "- A and B: Error in their present predicate: ReferenceError: URLPattern.",
        "- Broken: its link is not a browser locator.",
      ].join("\n")
    );
  });

  it("keeps the heading of the Page Object Code that threw while no diagnostic is in the list", () => {
    expect(pageObjectCodeBlock([present("A")])).toBe(
      `${HEAD}\n- A: Error in its present predicate: ReferenceError: URLPattern.`
    );
  });

  it("gives the failures among entries, in order, without the diagnostics", () => {
    expect(failuresIn([present("A"), diagnostic("x"), present("B")])).toEqual([
      present("A"),
      present("B"),
    ]);
  });
});
