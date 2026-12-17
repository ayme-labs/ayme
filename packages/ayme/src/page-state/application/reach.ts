import type { Page } from "@playwright/test";

import { RefResolutionError, type ReachMeasurement } from "../../shared";
import { assertAvailable, obstructionReason } from "../domain/toolAvailability";

// Package-internal: what the layout shows of one element (ADR-0062),
// measured in the page by the in-page module: it names what is in the way
// by its role and name and carries no `Element`.
export type { ReachMeasurement };

/**
 * Package-internal: how reach is measured, handed in rather than imported.
 * The runtime picks the adapter: the in-page module's, which measures the
 * layout in the document; unit tests hand in their own layout. A Run
 * carries it. Elements are named by Structural Ref, so the same port serves
 * a page in Node. A Page Object Root is probed in the page, where its reach
 * is measured with the root's presence.
 */
export type Reach = {
  /**
   * Measures the element `ref` names for a call that clicks it: the call's
   * own scroll is run first, so the hit test is where the click will land.
   */
  measureReachAtCall(page: Page, ref: string): Promise<ReachMeasurement>;
};

/**
 * Package-internal: refuses the call of `toolName` that clicks the element
 * `ref` names on `page`, when the click would not reach it as `reach`
 * measures it, with the Availability Reason a Page Object Tool gives: the
 * same measurement and wording as a Page Object Root's (ADR-0062), which
 * never names a kind of widget. `ref` is undefined when the call's locator
 * matches no element.
 */
export async function assertReachable(
  reach: Reach,
  page: Page,
  toolName: string,
  ref: string | undefined
): Promise<void> {
  if (ref === undefined)
    throw new RefResolutionError(
      `${toolName} is unavailable: its locator matches no element.`
    );
  const measurement = await reach.measureReachAtCall(page, ref);
  if (!measurement.available)
    assertAvailable(toolName, {
      present: true,
      available: false,
      reason: obstructionReason(measurement.inTheWay),
    });
}
