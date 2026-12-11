// Test support for browser tests: the element a Structural Ref names now.
import { selectors } from "@ayme-dev/playwright-lite";

import { registerAymeRef } from "../src/in-page";
import { pageOfDocument } from "../src/page-state/infrastructure";

let handed = 0;

/**
 * The element `ref` names now, for a test to compare with one it holds: the
 * test shares the page's realm, so the page can hand it the element itself,
 * under a key of its own so that calls in flight together do not meet.
 */
export async function elementOfRef(ref: string): Promise<Element | undefined> {
  const page = pageOfDocument(document);
  await registerAymeRef(selectors);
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
