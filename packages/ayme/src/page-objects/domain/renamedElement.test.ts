import { describe, expect, it } from "vitest";
import { treeRead } from "../../../testing/pageObjectTree.testSupport";
import {
  elementRefsOf,
  renderPageObjectTreeChanges,
} from "./pageObjectTreeText";

type Line = [ref: string, line: string];

// Refs follow Playwright's rule: a new name mints a new ref, so the
// heading e1 "Total: 3" is e2 "Total: 4" after the action; `followed`
// says which refs of the read before name the same element of the page.
const cart = (line: string, ref: string, followed?: Record<string, string>) =>
  treeRead(
    [
      "- main [ref=e100]:",
      '  - heading "Your cart" [level=1] [ref=e101]',
      `  - ${line} [ref=${ref}]`,
      '  - button "Check out" [ref=e102]',
    ].join("\n"),
    (elements) => [
      { className: "CartPage", children: [elements("total", ref)] },
    ],
    followed
  );

/** A `Table` whose collection `rows` holds the elements `lines` write, by their refs. */
const table = (
  lines: Line[],
  followed?: Record<string, string>,
  held: Line[] = lines
) =>
  treeRead(
    [
      "- table [ref=e100]:",
      ...lines.map(([ref, line]) => `  - ${line} [ref=${ref}]`),
    ].join("\n"),
    (elements) => [
      {
        className: "Table",
        children: [
          elements(
            "rows",
            held.map(([ref]) => ref)
          ),
        ],
      },
    ],
    followed
  );

describe("a declared element whose name changed", () => {
  it("reads old → new", () => {
    expect(
      renderPageObjectTreeChanges(
        cart('heading "Total: 3" [level=2]', "e1"),
        cart('heading "Total: 4" [level=2]', "e2", { e1: "e2" })
      )
    ).toBe(
      'CartPage\n  total: heading "Total: 3" [level=2] → heading "Total: 4" [level=2]'
    );
  });

  it("does not read as removed for a button whose label carries a count", () => {
    expect(
      renderPageObjectTreeChanges(
        cart('button "Cart (1)"', "e5"),
        cart('button "Cart (2)"', "e9", { e5: "e9" })
      )
    ).not.toMatch(/\(removed\)/);
  });

  it("reads old → new for an element of a collection whose index shifted", () => {
    const bold: Line = ["e1", 'button "Bold"'];
    expect(
      renderPageObjectTreeChanges(
        table([bold, ["e2", 'button "Cart (1)"']]),
        table([["e7", 'button "New"'], bold, ["e3", 'button "Cart (2)"']], {
          e1: "e1",
          e2: "e3",
        })
      )
    ).toBe(
      [
        "Table",
        "  rows:",
        '    + - button "New"',
        '    - button "Cart (1)" → button "Cart (2)"',
      ].join("\n")
    );
  });
});

describe("an element that went away and another that came", () => {
  it("still read as removed and added when a table refreshes and re-sorts its rows", () => {
    expect(
      renderPageObjectTreeChanges(
        table([
          ["e1", 'row "AAPL 190 +1%"'],
          ["e2", 'row "MSFT 410 +1.2%"'],
        ]),
        table(
          [
            ["e3", 'row "MSFT 415 +1.7%"'],
            ["e4", 'row "AAPL 191 +1.5%"'],
          ],
          {}
        )
      )
    ).toBe(
      [
        "Table",
        "  rows:",
        '    - row "AAPL 190 +1%" (removed)',
        '    - row "MSFT 410 +1.2%" (removed)',
        '    + - row "MSFT 415 +1.7%"',
        '    + - row "AAPL 191 +1.5%"',
      ].join("\n")
    );
  });

  it("still read as removed and added when a search replaces its suggestions", () => {
    expect(
      renderPageObjectTreeChanges(
        table([
          ["e1", 'option "Apple"'],
          ["e2", 'option "Avocado"'],
        ]),
        table(
          [
            ["e3", 'option "Cherry"'],
            ["e4", 'option "Coconut"'],
          ],
          {}
        )
      )
    ).toBe(
      [
        "Table",
        "  rows:",
        '    - option "Apple" (removed)',
        '    - option "Avocado" (removed)',
        '    + - option "Cherry"',
        '    + - option "Coconut"',
      ].join("\n")
    );
  });

  it("still read as removed and added when the same element took another role", () => {
    expect(
      renderPageObjectTreeChanges(
        cart('heading "Total: 3" [level=2]', "e1"),
        cart('button "Total: 4"', "e2", { e1: "e2" })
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

  it("read as core pairs them when a new element took the old one's name", () => {
    const italic: Line = ["e2", 'button "Italic"'];
    const strike: Line = ["e3", 'button "Strike"'];
    // The page renamed e2 to "Strike" (now e3) and added a new "Italic" (e8),
    // which core pairs with e2 by role and name.
    expect(
      renderPageObjectTreeChanges(
        table([italic]),
        table([strike, ["e8", 'button "Italic"']], { e2: "e3" }, [strike])
      )
    ).toBe(
      [
        "Table",
        "  rows:",
        '    - button "Italic" (removed)',
        '    + - button "Strike"',
      ].join("\n")
    );
  });
});

describe("elementRefsOf", () => {
  it("lists the elements of every declared element child, through child Page Objects and collections of them", () => {
    const read = treeRead(
      [
        '- heading "Shop" [ref=e1]',
        '- button "Cart" [ref=e2]',
        "- listitem [ref=e3]: Tea",
        "- listitem [ref=e4]: Milk",
      ].join("\n"),
      (elements) => [
        {
          className: "ShopPage",
          children: [
            elements("title", "e1"),
            { kind: "threw", name: "broken", error: "boom" },
            {
              kind: "object",
              name: "header",
              object: {
                className: "Header",
                children: [elements("cart", "e2")],
              },
            },
            {
              kind: "objects",
              name: "items",
              objects: ["e3", "e4"].map((ref) => ({
                className: "Item",
                children: [elements("name", ref)],
              })),
            },
          ],
        },
      ]
    );
    expect(elementRefsOf(read)).toEqual(["e1", "e2", "e3", "e4"]);
  });
});
