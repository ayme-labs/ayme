/**
 * Test support: the Run context a test hands a tool it executes itself,
 * without a runtime session.
 */
import type { Page } from "@playwright/test";
import type { PageStateSession, Reach } from "../src/page-state/application";
import type { RunContext } from "../src/runs/application";

const outsideASession = (what: string) => () => {
  throw new Error(`A tool a test executes by itself has no ${what}.`);
};

/**
 * The Run context for a tool a test executes itself, outside a runtime
 * session: it acts on `page`, a stand-in by default, whose locators are
 * the test's own and answer for themselves; its Page State Session is
 * `pageStateSession`, and it measures reach with `reach`: a unit test, which
 * has no layout, hands `alwaysReaches()`. It has no Page Object definitions,
 * Tree or child Runs.
 */
export function runContext(
  page: Page = { exposeFunction: async () => {} } as unknown as Page,
  pageStateSession: PageStateSession,
  reach: Reach
): RunContext {
  return {
    page,
    pageStateSession,
    reach,
    pomDefinitions: outsideASession("Page Object definitions"),
    pageObjectTree: outsideASession("Page Object Tree"),
    run: outsideASession("child Runs"),
  };
}
