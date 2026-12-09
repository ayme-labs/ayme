// Runtime, not publication. Every store of page-state is keyed by Page
// (ADR-0049): the Page State Session and what a capture reads besides the
// page. The browser runtime keys them by its own
// Playwright Lite page, a Node host by the real Playwright Page it was
// handed, so two pages in one process share nothing. No store lives on
// `globalThis`; the document's one shared state is the in-page module's slot.
//
// This file holds nothing of the browser: how a page is reached (its host)
// is handed in, by `pageState.ts` for the browser and `playwrightHost.ts`
// for Node.

import type { Locator, Page } from "@playwright/test";
import type { ElementInputs } from "../../in-page";
import type { Capture, FilterData, SessionFilter } from "../../shared";
import type { PageStateLook } from "../domain/structuralPageState";
import {
  PageStateSession,
  type PageAction,
} from "../application/pageStateSession";

/**
 * How a page is reached for its Page State Session: the browser runtime's
 * host reaches its document through its Playwright Lite page, a Node host
 * the Playwright Page it was handed. Either way the session code is the same.
 */
export type PageStateHost = {
  /** Installs the page's in-page module, or binds to the one there. */
  bind(): void;
  capture(inputs: ElementInputs, keep?: readonly string[]): Promise<Capture>;
  /** Begins an action. */
  begin(): Promise<PageAction>;
  /**
   * Hands the page's in-page module the elements `locator` matches now, under
   * `key`, which a filter's data names in this host's captures from then on.
   */
  match(locator: Locator, key: string): Promise<void>;
  /** Has the page's in-page module drop the matches this host handed under `keys`. */
  forget(keys: readonly string[]): Promise<void>;
};

/** What a capture reads besides the page, set by the session that owns it. */
type CaptureSources = {
  /** What a capture waits for before it reads the page: a completed probe run. */
  probe?: () => Promise<void>;
  /** The filter of the elements the app leaves out, and everything under them. */
  ignore?: SessionFilter;
};

/** The key the `ignore` Locator's matches go to the module under. */
const IGNORE_KEY = "ignore";

const sources = new WeakMap<Page, CaptureSources>();

function sourcesOf(page: Page): CaptureSources {
  let found = sources.get(page);
  if (!found) sources.set(page, (found = {}));
  return found;
}

/** The keys under which captures of `read` hand the module a Locator's matches. */
function locatorKeys({ ignore }: CaptureSources): string[] {
  return ignore && "locator" in ignore ? [IGNORE_KEY] : [];
}

/**
 * Sets what captures of `page` read, and has its module drop the matches of
 * the keys they name no more, as all of them once the session stops.
 */
function reconfigure(page: Page, change: Partial<CaptureSources>): void {
  const read = sourcesOf(page);
  const before = locatorKeys(read);
  Object.assign(read, change);
  const named = new Set(locatorKeys(read));
  const retired = before.filter((key) => !named.has(key));
  // Best effort: the page may be gone.
  if (retired.length)
    void hosts
      .get(page)
      ?.forget(retired)
      .catch(() => {});
}

/**
 * Package-internal: what captures of `page` wait for before they read it, set
 * while the registry observes it: the roots the module places are those of a
 * completed probe run. Unset, a capture waits for none, as when no Page
 * Object is registered.
 */
export function providePageObjectProbeOf(
  page: Page,
  probe: (() => Promise<void>) | undefined
): void {
  sourcesOf(page).probe = probe;
}

/** Package-internal: set while a runtime session is active, as the session registered it. */
export function configurePageStateIgnoreOf(
  page: Page,
  ignore: SessionFilter | undefined
): void {
  reconfigure(page, { ignore });
}

/** One page's Page State Session and the captures it makes. */
export type PageStateStore = {
  readonly session: PageStateSession;
  /** A capture of the page; it reads the page once `ready` resolves. */
  look(ready?: () => Promise<void>): Promise<PageStateLook>;
};

const stores = new WeakMap<Page, PageStateStore>();
// The host each store reaches its page through, which handed its matches.
const hosts = new WeakMap<Page, PageStateHost>();

/** The page's store, if its Page State Session was created. */
export function existingPageState(page: Page): PageStateStore | undefined {
  return stores.get(page);
}

/**
 * The page's store, created on first use over `host`. Creating its session
 * installs the page's in-page module, or binds to the one there.
 */
export function pageStateOf(page: Page, host: PageStateHost): PageStateStore {
  let found = stores.get(page);
  if (!found) {
    stores.set(page, (found = createStore(page, host)));
    hosts.set(page, host);
  }
  return found;
}

function createStore(page: Page, host: PageStateHost): PageStateStore {
  const read = sourcesOf(page);

  /**
   * `filter` as the module reads it in the capture that follows: a selector
   * as it is, a Locator as the key of the elements it matches now, which go
   * to the module under `key` first. The matches are taken here, a round
   * trip before the capture reads them: an element that appears between the
   * two is left out only from the next capture on.
   */
  async function filterInput(
    filter: SessionFilter,
    key: string
  ): Promise<FilterData> {
    if ("selector" in filter) return filter;
    await host.match(filter.locator, key);
    return { matches: key };
  }

  // What a capture leaves out besides the excluded subtrees, which the
  // module always does: the `ignore` of this runtime. The Page Object Roots it
  // places are those the module holds from the registry's probe runs,
  // current once the probe it waits for has resolved.
  async function elementInputs(): Promise<ElementInputs> {
    await read.probe?.();
    return {
      ignores: read.ignore ? [await filterInput(read.ignore, IGNORE_KEY)] : [],
    };
  }
  const captureWith = async (
    keep?: readonly string[],
    ready?: () => Promise<void>
  ) => {
    const inputs = await elementInputs();
    await ready?.();
    return host.capture(inputs, keep);
  };
  const session = new PageStateSession(captureWith, {
    begin: () => host.begin(),
  });
  host.bind();
  return {
    session,
    look: (ready) => session.look({ ready }),
  };
}
