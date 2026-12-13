/**
 * Test support: a started Node Host on a test's page, so a test registers
 * its Page Objects the way a Session's Page Objects are registered, through
 * the session's `pom.register` and `pom.unregister`. A unit test's page is a
 * stand-in by default, which nothing drives: the test mocks the registry's
 * page driver, and the selectors the Host registers its engine on take it
 * and do nothing.
 */
import type { Page, Selectors } from "@playwright/test";
import { pomRegistryOf } from "../src/page-objects/infrastructure";
import type { Reach } from "../src/page-state/application";
import { providePageObjectProbeOf } from "../src/page-state/infrastructure";
import { createNodeHost, measureReachWith } from "../src/runtime";

/** Selectors that take an engine and register it nowhere, for a stand-in page. */
const standInSelectors = { register: async () => {} } as unknown as Selectors;

/**
 * The Page Object registry of `page`, the one a Host's session on `page`
 * registers in: made on first use as a Host makes it.
 */
export function pageRegistry(page: Page) {
  return pomRegistryOf(page, {
    pageStates: {
      providePageObjectProbe: (probe) => providePageObjectProbeOf(page, probe),
    },
  });
}

/**
 * Starts a Node Host on `page`, a stand-in by default, that measures reach
 * with `reach`, else as the Host does: a unit test, which has no layout,
 * hands `alwaysReaches()`. `selectors` are those of `page`'s Playwright, a
 * stand-in's by default. `stop` ends it and frees the page's registry for
 * the next test.
 */
export async function startSession(
  page: Page = {} as Page,
  {
    reach,
    selectors = standInSelectors,
  }: { reach?: Reach; selectors?: Selectors } = {}
) {
  const ayme = createNodeHost({ page }, selectors);
  if (reach) measureReachWith(ayme, reach);
  const stop = await ayme.start();
  return {
    page,
    ayme,
    registry: pageRegistry(page),
    register: ayme.pom.register,
    unregister: ayme.pom.unregister,
    stop,
  };
}

export type TestSession = Awaited<ReturnType<typeof startSession>>;
