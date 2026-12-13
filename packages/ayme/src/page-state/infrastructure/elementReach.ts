import type { Locator, Page } from "@playwright/test";
import { inPage } from "../../in-page";
import { RefResolutionError } from "../../shared";
import { assertAvailable, obstructionReason } from "../domain/toolAvailability";
import type { Reach } from "../application/reach";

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

/**
 * Package-internal: refuses the call of `toolName` that clicks the element
 * `ref` names on `page`, when the click would not reach it as
 * `reach` measures it, with the Availability Reason a Page Object Tool
 * gives: the same measurement and wording as a Page Object Root's
 * (ADR-0062), which never names a kind of widget. A click's reach is
 * measured where the click would land: the element is scrolled into view
 * first, as the call's own action scrolls it, which also moves an element
 * only partly shown.
 */
export async function assertReachable(
  reach: Reach,
  page: Page,
  toolName: string,
  ref: string
): Promise<void> {
  const measurement = await reach.measureReachAtCall(page, ref);
  if (!measurement.available)
    assertAvailable(toolName, {
      present: true,
      available: false,
      reason: obstructionReason(measurement.inTheWay),
    });
}

/**
 * Package-internal: `assertReachable` for the one element `locator` matches,
 * such as a Page Object Root's, which has no ref of its own to hand; it measures
 * the first element the locator matches.
 */
export async function assertLocatorReachable(
  reach: Reach,
  page: Page,
  toolName: string,
  locator: Locator
): Promise<void> {
  // The element a root observation reads: the first the locator matches.
  const [ref] = await inPage(page).mint(locator);
  if (ref === undefined)
    throw new RefResolutionError(
      `${toolName} is unavailable: its locator matches no element.`
    );
  await assertReachable(reach, page, toolName, ref);
}
