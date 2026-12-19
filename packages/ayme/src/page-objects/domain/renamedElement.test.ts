import { describe, expect, it } from "vitest";
import { treeRead } from "../../../testing/pageObjectTree.testSupport";
import { renderPageObjectTreeChanges } from "./pageObjectTreeText";

// Refs follow Playwright's rule: a new name mints a new ref, so the
// heading e1 "Total: 3" is e2 "Total: 4" after the action.
const cart = (line: string, ref: string) =>
  treeRead(
    [
      "- main [ref=e100]:",
      '  - heading "Your cart" [level=1] [ref=e101]',
      `  - ${line} [ref=${ref}]`,
      '  - button "Check out" [ref=e102]',
    ].join("\n"),
    (elements) => [
      { className: "CartPage", children: [elements("total", ref)] },
    ]
  );

/** A `Toolbar` whose collection `buttons` holds the buttons `lines` write, by their refs. */
const toolbar = (lines: [string, string][], selected = lines) =>
  treeRead(
    [
      "- toolbar [ref=e100]:",
      ...lines.map(([ref, line]) => `  - ${line} [ref=${ref}]`),
    ].join("\n"),
    (elements) => [
      {
        className: "Toolbar",
        children: [
          elements(
            "buttons",
            selected.map(([ref]) => ref)
          ),
        ],
      },
    ]
  );

describe("a declared element whose name changed", () => {
  it("reads old → new", () => {
    expect(
      renderPageObjectTreeChanges(
        cart('heading "Total: 3" [level=2]', "e1"),
        cart('heading "Total: 4" [level=2]', "e2")
      )
    ).toBe(
      'CartPage\n  total: heading "Total: 3" [level=2] → heading "Total: 4" [level=2]'
    );
  });

  it("does not read as removed for a button whose label carries a count", () => {
    expect(
      renderPageObjectTreeChanges(
        cart('button "Cart (1)"', "e5"),
        cart('button "Cart (2)"', "e9")
      )
    ).not.toMatch(/\(removed\)/);
  });

  it("reads old → new for an element of a collection, at its index", () => {
    expect(
      renderPageObjectTreeChanges(
        toolbar([
          ["e1", 'button "Bold"'],
          ["e2", 'button "Cart (1)"'],
        ]),
        toolbar([
          ["e1", 'button "Bold"'],
          ["e3", 'button "Cart (2)"'],
        ])
      )
    ).toBe('Toolbar\n  buttons:\n    - button "Cart (1)" → button "Cart (2)"');
  });
});

describe("an element that went away and another that came", () => {
  it("still read as removed and added when the new one has another role", () => {
    expect(
      renderPageObjectTreeChanges(
        cart('heading "Total: 3" [level=2]', "e1"),
        cart('button "Total: 4"', "e2")
      )
    ).toBe(
      [
        "CartPage",
        "  total:",
        '    - heading "Total: 3" [level=2] (removed)',
        '    + - button "Total: 4"',
      ].join("\n")
    );
  });

  it("still read as removed and added when both stay on the page and only the collection changed", () => {
    const lines: [string, string][] = [
      ["e1", 'button "Bold"'],
      ["e2", 'button "Italic"'],
      ["e3", 'button "Underline"'],
    ];
    expect(
      renderPageObjectTreeChanges(
        toolbar(lines, [lines[0]!, lines[1]!]),
        toolbar(lines, [lines[0]!, lines[2]!])
      )
    ).toBe(
      [
        "Toolbar",
        "  buttons:",
        '    - button "Italic" (removed)',
        '    + - button "Underline"',
      ].join("\n")
    );
  });

  it("still read as removed and added when the old one stays on the page and the new one is new to it", () => {
    const bold: [string, string] = ["e1", 'button "Bold"'];
    const italic: [string, string] = ["e2", 'button "Italic"'];
    const strike: [string, string] = ["e4", 'button "Strike"'];
    expect(
      renderPageObjectTreeChanges(
        toolbar([bold, italic]),
        toolbar([bold, italic, strike], [bold, strike])
      )
    ).toBe(
      [
        "Toolbar",
        "  buttons:",
        '    - button "Italic" (removed)',
        '    + - button "Strike"',
      ].join("\n")
    );
  });

  it("still read as removed and added when the old one stays on the page as an element made anew", () => {
    const bold: [string, string] = ["e1", 'button "Bold"'];
    const strike: [string, string] = ["e6", 'button "Strike"'];
    expect(
      renderPageObjectTreeChanges(
        toolbar([bold, ["e2", 'button "Italic"']]),
        toolbar([bold, ["e5", 'button "Italic"'], strike], [bold, strike])
      )
    ).toBe(
      [
        "Toolbar",
        "  buttons:",
        '    - button "Italic" (removed)',
        '    + - button "Strike"',
      ].join("\n")
    );
  });
});
