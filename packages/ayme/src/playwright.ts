// The Playwright entry (ADR-0049): ayme over a real Playwright Page, for a
// Node host. It composes the session code over the Page it is handed and
// carries no browser code: no Playwright Lite, no document, no Inspector.
import { createRequire } from "node:module";

import { selectors } from "@playwright/test";
import { peerDependencies } from "../package.json";
import {
  createNodeHost,
  refuseOlderPlaywright,
  type PlaywrightAyme,
  type PlaywrightAymeOptions,
} from "./runtime";

export type { PlaywrightAyme, PlaywrightAymeOptions };

/**
 * A runtime session over the Playwright `Page` `options.page`, inert until
 * `start()`, which resolves with the function that stops it. It registers
 * the `ayme-ref` engine on Playwright's `selectors`, once per process, by
 * which ayme finds an element it has named.
 * Throws on a Playwright older than ayme supports.
 */
export function createAyme(options: PlaywrightAymeOptions): PlaywrightAyme {
  const { version } = createRequire(import.meta.url)(
    "@playwright/test/package.json"
  ) as { version: string };
  refuseOlderPlaywright(version, peerDependencies["@playwright/test"]);
  return createNodeHost(options, selectors);
}

// The in-page module's host side, which a Node host drives over its Page.
export {
  createInPageHost,
  inPage,
  InPageVersionError,
  registerAymeRef,
} from "./in-page";
export type {
  Bound,
  InPage,
  InPageAction,
  InPageHost,
  RootState,
} from "./in-page";

// The Page Object registry over a Playwright page's in-page module.
export { ayme } from "./page-objects/domain";
export {
  createPageObjectIdSource,
  createPomRegistry,
  registerCompiledPom,
} from "./page-objects/application";
export type {
  PageObjectConstructor,
  PageObjectIdSource,
} from "./page-objects/application";
export { inPageDriver } from "./page-objects/infrastructure";
