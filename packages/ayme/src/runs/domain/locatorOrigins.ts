/**
 * The call that made a Locator a Page Object holds: `from.method(...args)`.
 * The Page's wrapper notes it as the call answers, so a read can tell an
 * item of a collection from the calls that made it, and reads none of
 * Playwright's own fields for it (#1021).
 */
export type LocatorOrigin = {
  /** The Page or the Locator the call was made on. */
  from: object;
  method: string;
  args: readonly unknown[];
  /** Playwright's own Locator, which the wrapper's stands in for. */
  locator: object;
};

const origins = new WeakMap<object, LocatorOrigin>();

/** Package-internal: notes that `origin`'s call answered `locator`. */
export function noteLocatorOrigin(locator: object, origin: LocatorOrigin) {
  origins.set(locator, origin);
}

/**
 * Package-internal: the call that made `locator`; undefined for one no
 * wrapped Page or Locator answered, such as a Locator into a frame.
 */
export function locatorOriginOf(locator: object): LocatorOrigin | undefined {
  return origins.get(locator);
}
