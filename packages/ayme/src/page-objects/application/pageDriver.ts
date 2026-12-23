import type { Locator } from "@playwright/test";
import type { ElementSnapshot, RootState } from "../../shared";

/**
 * Package-internal: what reading Page Objects needs of the page they are
 * read on. One driver over the in-page module serves every Node host, over
 * Playwright or Playwright Lite; no element crosses it.
 */
export type PageDriver = {
  /** Whether `value`, a member or a root predicate answered, is a locator. */
  isLocator(value: unknown): value is Locator;
  /**
   * Probes one Page Object Root without scrolling or sending input, in one
   * task in the page: how many elements its locator matched and, for one
   * element, whether it is present (ADR-0061) and available (ADR-0062) and
   * its ref. A probe run of `watch` passes its `signal`.
   */
  probe(root: Locator, signal?: AbortSignal): Promise<RootState>;
  /** The Structural Ref of each element `locator` resolves to now. */
  refs(locator: Locator): Promise<string[]>;
  /**
   * Each element `locator` resolves to now that the page shows an agent, with
   * Playwright's aria snapshot of it.
   */
  snapshots(locator: Locator): Promise<ElementSnapshot[]>;
  /**
   * The key of the element each of `refs` names, in the order given: like its
   * ref it names the element for as long as it lives, and unlike a ref never
   * an element of another document. Undefined once it left the page.
   */
  elementKeys(refs: readonly string[]): Promise<(string | undefined)[]>;
  /**
   * The Structural Ref of the element each of `keys` names, in the order
   * given. Undefined once it left the page.
   */
  keyedRefs(keys: readonly string[]): Promise<(string | undefined)[]>;
  /** Whether `ref` names the one element `locator` resolves to. */
  names(locator: Locator, ref: string): Promise<boolean>;
  /**
   * Runs `probe` now and after every change of the page, one run at a time,
   * until the returned function stops the watch. A change during a run is
   * one follow-up.
   */
  watch(probe: (signal: AbortSignal) => Promise<void>): () => void;
  /** Makes a probe run due, as when a Page Object is registered. */
  refresh(): void;
  /** Resolves once no probe run is due, as a read or a call needs the roots. */
  probed(): Promise<void>;
};
