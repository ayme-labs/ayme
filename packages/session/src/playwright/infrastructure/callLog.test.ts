import { describe, expect, it } from "vitest";

import { unactionableIn } from "./callLog";

// Messages of Playwright 1.66's TimeoutError, as it wrote them for an action
// on each page, cut after the first retry.
const message = (action: string, log: readonly string[]) =>
  [`${action}: Timeout 5000ms exceeded.`, "Call log:", ...log].join("\n");

const hidden = message("locator.fill", [
  "  - waiting for locator('input[name=item]')",
  '    - locator resolved to <input name="item"/>',
  '    - fill("x")',
  "  - attempting fill action",
  "    2 × waiting for element to be visible, enabled and editable",
  "      - element is not visible",
  "    - retrying fill action",
  "    - waiting 20ms",
]);

const covered = message("locator.click", [
  "  - waiting for getByRole('button', { name: 'Save' })",
  "    - locator resolved to <button>Save</button>",
  "  - attempting click action",
  "    2 × waiting for element to be visible, enabled and stable",
  "      - element is visible, enabled and stable",
  "      - scrolling into view if needed",
  "      - done scrolling",
  '      - <div class="overlay"></div> intercepts pointer events',
  "    - retrying click action",
  "    - waiting 20ms",
]);

const missing = message("locator.textContent", [
  "  - waiting for getByTestId('balance')",
]);

const disabled = message("locator.click", [
  "  - waiting for getByRole('button', { name: 'Save' })",
  "    - locator resolved to <button disabled>Save</button>",
  "  - attempting click action",
  "    2 × waiting for element to be visible, enabled and stable",
  "      - element is not visible",
  "    - retrying click action",
  "    2 × waiting for element to be visible, enabled and stable",
  "      - element is not enabled",
  "    - retrying click action",
]);

// Logs Playwright 1.66 wrote for a reason ayme does not know, last after a
// "not visible" one: a button shown in an inert region, a select shown
// without the option, and a button removed while hidden.
const inert = message("locator.click", [
  "  - waiting for locator('button')",
  "    - locator resolved to <button>Save</button>",
  "  - attempting click action",
  "    2 × waiting for element to be visible, enabled and stable",
  "      - element is not visible",
  "    - retrying click action",
  "      - waiting 100ms",
  "    3 × waiting for element to be visible, enabled and stable",
  "      - element is inert",
  "    - retrying click action",
  "      - waiting 500ms",
  "",
]);

const noOption = message("locator.selectOption", [
  "  - waiting for locator('select')",
  "    - locator resolved to <select>…</select>",
  "  - attempting select option action",
  "    2 × waiting for element to be visible and enabled",
  "      - element is not visible",
  "    - retrying select option action",
  "      - waiting 100ms",
  "    - waiting for element to be visible and enabled",
  "    - element is not visible",
  "  2 × retrying select option action",
  "      - waiting 500ms",
  "      - waiting for element to be visible and enabled",
  "      - did not find some options",
  "  - retrying select option action",
  "    - waiting 500ms",
  "",
]);

const detached = message("locator.click", [
  "  - waiting for locator('button')",
  "    - locator resolved to <button>Save</button>",
  "  - attempting click action",
  "    2 × waiting for element to be visible, enabled and stable",
  "      - element is not visible",
  "    - retrying click action",
  "      - waiting 100ms",
  "    - waiting for element to be visible, enabled and stable",
  "  - element was detached from the DOM, retrying",
  "",
]);

describe("unactionableIn", () => {
  it("names the locator, and that its element is not visible", () => {
    expect(unactionableIn("TimeoutError", hidden)).toEqual({
      locator: "locator('input[name=item]')",
      reason: "hidden",
    });
  });

  it("names the locator, and the element that covers it", () => {
    expect(unactionableIn("TimeoutError", covered)).toEqual({
      locator: "getByRole('button', { name: 'Save' })",
      reason: "covered",
      by: '<div class="overlay"></div>',
    });
  });

  it("reads the call log Playwright dims for a terminal", () => {
    expect(
      unactionableIn(
        "TimeoutError",
        message("locator.click", [
          "\u001b[2m  - waiting for getByRole('button', { name: 'Unlock' })\u001b[22m",
          "",
        ])
      )
    ).toEqual({
      locator: "getByRole('button', { name: 'Unlock' })",
      reason: "missing",
    });
  });

  it("names a locator that matched no element", () => {
    expect(unactionableIn("TimeoutError", missing)).toEqual({
      locator: "getByTestId('balance')",
      reason: "missing",
    });
    expect(
      unactionableIn(
        "TimeoutError",
        message("locator.waitFor", [
          "  - waiting for locator('p') to be visible",
        ])
      )
    ).toEqual({ locator: "locator('p')", reason: "missing" });
  });

  it.each([
    ["not enabled", disabled],
    ["inert", inert],
    ["missing an option", noOption],
    ["detached", detached],
  ])(
    "says nothing when the last attempt's reason is one ayme does not know, %s, even after one it knows",
    (_, log) => {
      expect(unactionableIn("TimeoutError", log)).toBeUndefined();
    }
  );

  it("says nothing of a navigation that timed out, which waits for no locator", () => {
    expect(
      unactionableIn(
        "TimeoutError",
        message("page.reload", ['  - waiting for navigation until "load"', ""])
      )
    ).toBeUndefined();
  });

  it("reads a reason only after the last attempt's header: none without one, and none from the line before it", () => {
    const resolved = [
      "  - waiting for locator('button')",
      "    - locator resolved to <button>Save</button>",
    ];

    expect(
      unactionableIn(
        "TimeoutError",
        message("locator.click", [
          ...resolved,
          "      - element is not visible",
        ])
      )
    ).toBeUndefined();
    expect(
      unactionableIn(
        "TimeoutError",
        message("locator.click", [
          ...resolved,
          "    2 × waiting for element to be visible, enabled and stable",
          "      - element is not visible",
          "    - waiting for element to be visible, enabled and stable",
          "      - element is not stable",
        ])
      )
    ).toBeUndefined();
  });

  it("says nothing of an error that is not a TimeoutError, or has no call log", () => {
    expect(unactionableIn("Error", missing)).toBeUndefined();
    expect(
      unactionableIn("TimeoutError", "Timeout 5000ms exceeded.")
    ).toBeUndefined();
  });
});
