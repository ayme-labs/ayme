// Test support for tests in the page's realm: the element a Structural Ref names now.
import type { Page } from "@playwright/test";

let handed = 0;

/**
 * The element `ref` names now on `page`, a Playwright Lite page of the
 * test's document, whose selectors resolve `ayme-ref`, for a test to compare
 * with one it holds: the test shares the page's realm, so the page can hand
 * it the element itself, under a key of its own so that calls in flight
 * together do not meet.
 */
export async function elementOn(
  page: Page,
  ref: string
): Promise<Element | undefined> {
  const locator = page.locator(`ayme-ref=${ref}`);
  if ((await locator.count()) !== 1) return undefined;
  const key = `ayme.test.foundElement.${++handed}`;
  await locator.evaluate((element, handedKey) => {
    (globalThis as { [key: symbol]: unknown })[Symbol.for(handedKey)] = element;
  }, key);
  const holder = globalThis as { [key: symbol]: unknown };
  const element = holder[Symbol.for(key)] as Element;
  delete holder[Symbol.for(key)];
  return element;
}
