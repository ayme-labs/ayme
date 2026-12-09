/**
 * Test support: the Reach adapter of unit tests, which have no layout to
 * measure. Chromium's geometry is covered by the browser tests.
 */
import type { Reach, ReachMeasurement } from "../src/page-state/application";

const reached: ReachMeasurement = { present: true, available: true };

/**
 * A layout where every element is present and every click reaches it. `overrides` measures another layout, method by method.
 */
export function alwaysReaches(overrides: Partial<Reach> = {}): Reach {
  return {
    measureReachAtCall: async () => reached,
    ...overrides,
  };
}
