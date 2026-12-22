// Every store of page-state is keyed by Page (ADR-0049): the Page State
// Session and what the session leaves out of what an agent sees. A Node host
// keys them by the Page it was handed, so two pages in one process share
// nothing. No store lives on `globalThis`; the document's one shared state is
// the in-page module's slot.
import type { Locator, Page } from "@playwright/test";
import { inPage } from "../../in-page";
import type { SessionFilter } from "../../shared";
import { PageStateSession } from "../application/pageStateSession";

const ignored = new WeakMap<Page, SessionFilter>();

/** Package-internal: set while a runtime session is active, as the session registered it. */
export function configurePageStateIgnoreOf(
  page: Page,
  ignore: SessionFilter | undefined
): void {
  if (ignore) ignored.set(page, ignore);
  else ignored.delete(page);
}

/** Package-internal: the elements the session on `page` leaves out, as a Locator of them. */
export function ignoredOn(page: Page): Locator | undefined {
  const ignore = ignored.get(page);
  if (!ignore) return undefined;
  return "locator" in ignore
    ? ignore.locator
    : page.locator(`css=${ignore.selector}`);
}

const sessions = new WeakMap<Page, PageStateSession>();

/**
 * The page's Page State Session, created on first use, which installs the
 * page's in-page module, or binds to the one there.
 */
export function pageStateSessionOf(page: Page): PageStateSession {
  let found = sessions.get(page);
  if (!found) {
    const module = inPage(page);
    sessions.set(
      page,
      (found = new PageStateSession({ begin: () => module.begin() }))
    );
    void module.bound().catch(() => {});
  }
  return found;
}
