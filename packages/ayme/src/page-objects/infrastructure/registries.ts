// The Page Object registry, kept per Page (ADR-0049): a Node host's is that
// of the Page it was handed, so two pages in one process register, probe and
// list Page Objects apart. Each reads its page through the driver over the
// document's in-page module.
import type { Locator, Page } from "@playwright/test";
import { inPage } from "../../in-page";
import {
  createPomRegistry,
  type PomPageStates,
  type PomRegistry,
} from "../application/pomRegistry";
import type { PageObjectIdSource } from "../application/pageObjectIds";
import { inPageDriver } from "./inPageDriver";

/** What a runtime session adds to its page's registry. */
export type PomRegistryHost = {
  pageStates: PomPageStates;
  /** The elements an agent does not see, and everything under them. */
  ignored?: () => Locator | undefined;
  /** Where the page's Page Object ids come from; the page's own when absent. */
  pageObjectIds?: PageObjectIdSource;
  projectDir?: string;
};

const registries = new WeakMap<Page, PomRegistry>();

/**
 * The registry of `page`, created on first use with `host`: a later host's
 * `pageObjectIds` is not read, since an id is never given to another Page
 * Object of the page, and nor is its `projectDir`.
 */
export function pomRegistryOf(page: Page, host: PomRegistryHost): PomRegistry {
  let found = registries.get(page);
  if (!found)
    registries.set(
      page,
      (found = createPomRegistry(
        inPageDriver(() => inPage(page), host.ignored),
        host.pageStates,
        host.pageObjectIds,
        host.projectDir
      ))
    );
  return found;
}
