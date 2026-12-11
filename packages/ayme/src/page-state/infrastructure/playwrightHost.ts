// A Node host's door to a real Playwright Page for its Page State Session
// (ADR-0049): the same session code as the browser runtime's, over the
// document's in-page module, with the inputs a capture reads handed as plain
// data, since no function or live value crosses from Node into the page.
import type { Page } from "@playwright/test";
import { inPage } from "../../in-page";
import type { PageStateHost } from "./pageStates";

/**
 * The host of a Node process over `page`: captures and actions go through
 * `inPage(page)`.
 */
export function playwrightPageHost(page: Page): PageStateHost {
  const module = inPage(page);
  return {
    bind: () => void module.bound().catch(() => {}),
    capture: (inputs, keep) =>
      module.capture({ elements: inputs, ...(keep ? { keep } : {}) }),
    begin: () => module.begin(),
    match: (locator, key) => module.match(locator, key),
    forget: (keys) => module.forget(keys),
  };
}
