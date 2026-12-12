import { expect, it } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";
import type { Locator, Page } from "@playwright/test";

import { describeCall } from "./passThrough";

const page = createPage() as unknown as Page;
const button = page.locator("button");

/** The elements a call hit-tests, as strings, to compare. */
function described(...call: Parameters<typeof describeCall>) {
  return describeCall(...call)?.map((locator: Locator) => locator.toString());
}

it.each([
  ["locator", "count", []],
  ["locator", "textContent", []],
  ["locator", "getByRole", ["button"]],
  ["locator", "evaluate", [() => 1]],
  ["page", "locator", ["button"]],
  ["page", "waitForTimeout", [10]],
  ["page", "url", []],
  ["locator", "waitFor", [{ state: "attached" }]],
  ["locator", "_expect", ["to.be.visible"]],
  ["locator", "notAMethod", []],
] as const)("runs a %s's %s as it is", (subject, method, args) => {
  const target = subject === "page" ? page : button;
  expect(describeCall(subject, target, method, [...args])).toBeUndefined();
});

it("runs a symbol-keyed call as it is", () => {
  expect(describeCall("locator", button, Symbol.iterator, [])).toBeUndefined();
});

it.each(["click", "dblclick", "tap", "check", "uncheck", "hover"] as const)(
  "hit-tests a locator's %s",
  (method) => {
    expect(described("locator", button, method, [])).toEqual([
      "locator('button')",
    ]);
  }
);

it("hit-tests a drag's element and its drop target", () => {
  expect(described("locator", button, "dragTo", [page.locator("ul")])).toEqual([
    "locator('button')",
    "locator('ul')",
  ]);
});

it("counts a fill as acting, without hit-testing it", () => {
  expect(described("locator", button, "fill", ["Milk"])).toEqual([]);
});

it("acts on the element a Page action's selector names", () => {
  expect(described("page", page, "click", ["button"])).toEqual([
    "locator('button')",
  ]);
  expect(described("page", page, "fill", ["input", "Milk"])).toEqual([]);
  expect(described("page", page, "dragAndDrop", ["li", "ul"])).toEqual([
    "locator('li')",
    "locator('ul')",
  ]);
});

it("counts a navigation as acting, on no element", () => {
  expect(described("page", page, "goto", ["/list"])).toEqual([]);
  expect(described("page", page, "reload", [])).toEqual([]);
});

it("counts the keyboard's and the mouse's calls as acting, on no element", () => {
  expect(described("keyboard", page.keyboard, "press", ["Enter"])).toEqual([]);
  expect(described("mouse", page.mouse, "click", [10, 20])).toEqual([]);
});
