import { afterEach, expect, it, vi } from "vitest";
import { createPage } from "@ayme-dev/playwright-lite";
import {
  isPlaywrightLiteLocator as isAymeLocator,
  resolveLocatorElements,
} from "@ayme-dev/playwright-lite/internal";
import type { Locator, Page } from "@playwright/test";

import { EXCLUDE_ATTRIBUTE, HIT_TEST_THROUGH_ATTRIBUTE } from "../../shared";
import { passThroughPage, passThroughWhileCovered } from "./passThrough";

// Component tests: the runtime letting a pointer action through to a page
// element an excluded subtree covers, on playwright-lite, with a stand-in
// Inspector host.

const page = createPage();
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** A page button, and an excluded subtree covering it when `covering`. */
function setUp({ covering }: { covering: boolean }) {
  const button = document.createElement("button");
  button.textContent = "Add item";
  button.style.cssText = "position: fixed; left: 20px; top: 20px;";
  const host = document.createElement("div");
  host.setAttribute(EXCLUDE_ATTRIBUTE, "");
  host.style.cssText = `position: fixed; inset: ${covering ? 0 : "auto"}; width: 300px; height: 300px; ${covering ? "" : "right: 0; bottom: 0;"}`;
  document.body.append(button, host);
  cleanups.push(() => {
    button.remove();
    host.remove();
  });
  return { host };
}

/**
 * Whether the host lets pointer events through while the action runs: the
 * action waits up to a second for it.
 */
async function passesThroughDuringAction(host: Element) {
  return await passThroughWhileCovered(
    [page.getByRole("button", { name: "Add item" })],
    async () => {
      for (let waited = 0; waited < 1000; waited += 25) {
        if (host.hasAttribute(HIT_TEST_THROUGH_ATTRIBUTE)) return true;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      return false;
    }
  );
}

it("lets the action through while the panel covers its target", async () => {
  const { host } = setUp({ covering: true });

  expect(await passesThroughDuringAction(host)).toBe(true);
  expect(host.hasAttribute(HIT_TEST_THROUGH_ATTRIBUTE)).toBe(false);
});

it("keeps taking pointer events while the target is clear of the panel", async () => {
  const { host } = setUp({ covering: false });

  expect(await passesThroughDuringAction(host)).toBe(false);
});

it("costs a call one look for an excluded subtree, and no hit test, while none is mounted", async () => {
  const raw = createPage();
  const button = raw.getByRole("button", { name: "Add item" });
  const evaluateAll = vi.spyOn(Object.getPrototypeOf(button), "evaluateAll");
  const click = vi.spyOn(Object.getPrototypeOf(button), "click");
  const paged = passThroughPage(raw as unknown as Page);
  const button2 = document.createElement("button");
  button2.textContent = "Add item";
  document.body.append(button2);
  cleanups.push(() => button2.remove());

  const locator: Locator = paged.getByRole("button", { name: "Add item" });
  const result = locator.click();

  // The call is the Page's own, after the one look: no hit test.
  expect(result).toBeInstanceOf(Promise);
  await result;
  expect(click).toHaveBeenCalledOnce();
  expect(evaluateAll).not.toHaveBeenCalled();
});

it("forwards fill unchanged and preserves action failures", async () => {
  const rawPage = createPage();
  const rawLocator = rawPage.locator("input");
  vi.spyOn(rawPage, "locator").mockReturnValue(rawLocator);
  const fill = vi.spyOn(rawLocator, "fill").mockResolvedValue();
  const failure = new Error("action failed");
  vi.spyOn(rawLocator, "click").mockRejectedValue(failure);
  const page = passThroughPage(rawPage as unknown as Page);

  await page.locator("input").fill("abc", { timeout: 75 });
  expect(fill).toHaveBeenCalledExactlyOnceWith("abc", { timeout: 75 });
  await expect(page.locator("input").click()).rejects.toBe(failure);
});

it("preserves observation and composition through chained and array locators", async () => {
  document.body.innerHTML = `
    <article><button>First</button></article>
    <article><button>Second</button></article>
  `;
  cleanups.push(() => (document.body.innerHTML = ""));
  const page = passThroughPage(createPage() as unknown as Page);
  const rows = await page.locator("article").all();
  const button = rows[1]!.getByRole("button").and(page.locator("button"));

  expect(button.page()).toBe(page);
  expect(isAymeLocator(button)).toBe(true);
  expect(resolveLocatorElements(button)).toEqual([
    document.querySelectorAll("button")[1],
  ]);
  expect(
    resolveLocatorElements(
      page
        .locator("article")
        .filter({ has: page.getByRole("button", { name: "Second" }) })
    )
  ).toEqual([document.querySelectorAll("article")[1]]);

  const otherPage = passThroughPage(createPage() as unknown as Page);
  expect(() => button.and(otherPage.locator("button"))).toThrow(
    /same frame|different Page/
  );
});
