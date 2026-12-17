import type { Locator, Page } from "@playwright/test";
import { inPage } from "../../in-page";

/**
 * Package-internal: the Structural Ref of each element `locator` matches on
 * `page`, in the page's order, read in the page in one task. An element no
 * capture has named is given a ref, a synthetic one, that `ayme-ref=` then
 * resolves.
 */
export function refsOfLocator(page: Page, locator: Locator): Promise<string[]> {
  return inPage(page).mint(locator);
}

/**
 * Package-internal: the key of the one element `locator` matches on `page`,
 * which names that element for as long as it lives in this document; undefined
 * when the locator matches no element or several.
 */
export async function elementKeyOfLocator(
  page: Page,
  locator: Locator
): Promise<string | undefined> {
  const refs = await refsOfLocator(page, locator);
  if (refs.length !== 1) return undefined;
  const [named] = await inPage(page).elementKeys(refs);
  return named?.key;
}
