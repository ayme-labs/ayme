import { createPage as createBrowserPage } from "@ayme-dev/playwright-lite";
import type { Page } from "@playwright/test";

/** The settings of the browser Page; each one is optional. */
export type CreatePageOptions = {
  testIdAttribute?: string;
  actionTimeout?: number;
  navigationTimeout?: number;
};

// Playwright Lite's element reads, such as `boundingBox`, wait without limit
// unless a default timeout is set, so an action awaiting one on a locator
// that matches nothing would never answer. Setting the action timeout bounds
// them too; navigation keeps Playwright Lite's own limit, which that setting
// would otherwise replace.
const DEFAULT_ACTION_TIMEOUT = 1_000;
const DEFAULT_NAVIGATION_TIMEOUT = 30_000;

/**
 * Create the browser Page the runtime session drives by default. An option
 * the caller gives wins for that option, over ayme's own timeouts.
 */
export function createPage(options: CreatePageOptions = {}): Page {
  return createBrowserPage({
    testIdAttribute: options.testIdAttribute,
    actionTimeout: options.actionTimeout ?? DEFAULT_ACTION_TIMEOUT,
    navigationTimeout: options.navigationTimeout ?? DEFAULT_NAVIGATION_TIMEOUT,
  });
}
