import { expect, it } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";
import type { Locator, Page } from "@playwright/test";

import { hitTargetsOf } from "./passThrough";

const page = createPage() as unknown as Page;
const button = page.locator("button");

/** The elements a call hit-tests, as strings, to compare. */
function targets(...call: Parameters<typeof hitTargetsOf>) {
  return hitTargetsOf(...call)?.map((locator: Locator) => locator.toString());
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
  expect(hitTargetsOf(subject, target, method, [...args])).toBeUndefined();
});

it("runs a symbol-keyed call as it is", () => {
  expect(hitTargetsOf("locator", button, Symbol.iterator, [])).toBeUndefined();
});

it.each(["click", "dblclick", "tap", "check", "uncheck", "hover"] as const)(
  "hit-tests a locator's %s",
  (method) => {
    expect(targets("locator", button, method, [])).toEqual([
      "locator('button')",
    ]);
  }
);

it("hit-tests a drag's element and its drop target", () => {
  expect(targets("locator", button, "dragTo", [page.locator("ul")])).toEqual([
    "locator('button')",
    "locator('ul')",
  ]);
});

it("counts a fill as acting, without hit-testing it", () => {
  expect(targets("locator", button, "fill", ["Milk"])).toEqual([]);
});

it("acts on the element a Page action's selector names", () => {
  expect(targets("page", page, "click", ["button"])).toEqual([
    "locator('button')",
  ]);
  expect(targets("page", page, "fill", ["input", "Milk"])).toEqual([]);
  expect(targets("page", page, "dragAndDrop", ["li", "ul"])).toEqual([
    "locator('li')",
    "locator('ul')",
  ]);
});

it("counts a navigation as acting, on no element", () => {
  expect(targets("page", page, "goto", ["/list"])).toEqual([]);
  expect(targets("page", page, "reload", [])).toEqual([]);
});

it("counts the keyboard's and the mouse's calls as acting, on no element", () => {
  expect(targets("keyboard", page.keyboard, "press", ["Enter"])).toEqual([]);
  expect(targets("mouse", page.mouse, "click", [10, 20])).toEqual([]);
});
