import { selectorForRef } from "@ayme-dev/core/structural-observation";
import type { Locator } from "@playwright/test";
import type { InPage } from "../../in-page";
import { locatorOriginOf, type LocatorOrigin } from "../../runs/domain";
import type { PageDriver } from "../application/pageDriver";

/** What every Playwright Locator, over Playwright Lite or Playwright, can do. */
const locatorMethods = ["evaluateAll", "count", "nth", "last", "locator"];

/**
 * Package-internal: the page driver over the in-page module of the page
 * `inPageOf` answers, whichever runtime drives it: the registry reads Page
 * Objects the same through Playwright Lite and through Playwright.
 */
export function inPageDriver(inPageOf: () => InPage): PageDriver {
  const driver: PageDriver = {
    isLocator(value): value is Locator {
      return (
        typeof value === "object" &&
        value !== null &&
        locatorMethods.every(
          (method) =>
            typeof (value as Record<string, unknown>)[method] === "function"
        )
      );
    },
    probe: (root, label) => inPageOf().probe(root, label),
    refs: (locator) => inPageOf().mint(locator),
    reading: () => readingDriver(driver, inPageOf),
    currentRefs: (refs) => inPageOf().currentRefs(refs),
    elementKeys: (refs) => inPageOf().elementKeys(refs),
    keyedRefs: (keys) => inPageOf().keyedRefs(keys),
    names: (locator, ref) => inPageOf().names(locator, ref),
    watch: (probe) => inPageOf().watch(probe),
    refresh: () => inPageOf().refresh(),
    probed: () => inPageOf().probed(),
  };
  return driver;
}

/**
 * `driver` for one read. Playwright resolves `items.nth(3)` by resolving
 * all of `items` again, so reading each of n items costs n² (#1021). Once
 * the read reaches a second item of the same `items`, it pins the elements
 * `items` holds, once, and reaches its `nth(k)` item, and anything under it,
 * through its element's pinned ref instead.
 */
function readingDriver(driver: PageDriver, inPageOf: () => InPage): PageDriver {
  // The item each collection was first read at, until another one pins it.
  const firstRead = new Map<string, number>();
  const pinned = new Map<string, Promise<string[]>>();
  const keyOf = callKeys();
  let engineChecked = false;
  async function pin(collection: Locator): Promise<string[]> {
    // Through an outer collection's pin, so its items aren't resolved again.
    const items = (await through(collection)).locator;
    const refs = await inPageOf().pin(items);
    if (refs[0] !== undefined && !engineChecked) {
      // Throws on a Page from another copy of Playwright than the one that
      // has the `ayme-ref` engine: no ref can be read through there.
      await pinnedBy(collection, refs[0]).count();
      engineChecked = true;
    }
    return refs;
  }
  /** The Locator to read `target` through, and the collection it pinned. */
  async function through(
    target: Locator
  ): Promise<{ locator: Locator; pinned?: string }> {
    const items = itemsOf(target);
    // Every collection, as a read may reach rows only through their cells.
    // A lone `first()`, or one item read again, is not worth pinning.
    for (const { collection, index } of items) {
      const key = keyOf(collection);
      const first = firstRead.get(key);
      if (first === undefined) firstRead.set(key, index);
      else if (first !== index && !pinned.has(key))
        pinned.set(
          key,
          pin(collection).catch(() => [])
        );
    }
    for (const { collection, index, rest } of [...items].reverse()) {
      const key = keyOf(collection);
      const ref = (await pinned.get(key))?.[index];
      // An item its collection's pin has no ref for reads through an outer pin.
      if (ref !== undefined)
        return {
          locator: rest.reduce(
            (made, { method, args }) => callOn(made, method, args),
            pinnedBy(collection, ref)
          ),
          pinned: key,
        };
    }
    return { locator: target };
  }
  return {
    ...driver,
    async probe(root, label) {
      const read = await through(root);
      const state = await driver.probe(read.locator, label);
      if (read.pinned === undefined || state.count !== 0) return state;
      // A re-render may have replaced the pinned elements, an outer
      // collection's too: pin afresh. Not for `refs`, where an item without
      // the member is common.
      for (const { collection } of itemsOf(root))
        pinned.delete(keyOf(collection));
      return driver.probe((await through(root)).locator, label);
    },
    refs: async (locator) => driver.refs((await through(locator)).locator),
  };
}

/**
 * The element `ref` pins, on `collection`'s page. Through Playwright's own
 * Locator, as the read is no call of a Page Object Action for the Page's
 * wrapper to ask the Host about.
 */
const pinnedBy = (collection: Locator, ref: string) =>
  ((locatorOriginOf(collection)?.locator ?? collection) as Locator)
    .page()
    .locator(selectorForRef(ref));

/** A call that made a Locator, made again on `locator`. */
const callOn = (locator: Locator, method: string, args: readonly unknown[]) =>
  (locator as unknown as Record<string, (...args: unknown[]) => Locator>)[
    method
  ]!(...args);

/**
 * Package-internal: where the calls that made `target` take an item of a
 * collection, outermost first: the collection each `nth(k)`, `first()` or
 * item of `all()` was taken from, its place there, and the calls made on the
 * item since. Empty for a Locator whose calls no wrapped Page noted, such as
 * one into a frame, whose elements no `ayme-ref` of this document names.
 */
export function itemsOf(target: Locator) {
  const items: {
    collection: Locator;
    index: number;
    rest: LocatorOrigin[];
  }[] = [];
  const since: LocatorOrigin[] = [];
  for (
    let origin = locatorOriginOf(target);
    origin;
    origin = locatorOriginOf(origin.from)
  ) {
    const index = itemIndex(origin);
    if (index !== undefined)
      items.unshift({
        collection: origin.from as Locator,
        index,
        rest: [...since],
      });
    since.unshift(origin);
  }
  return items;
}

/** The place `origin`'s call takes; none for `last()` or `nth(-1)`, which count from the end: no ref list says which element that is. */
function itemIndex({ method, args: [index] }: LocatorOrigin) {
  if (method === "first") return 0;
  return method === "nth" && Number.isInteger(index) && (index as number) >= 0
    ? (index as number)
    : undefined;
}

/**
 * A key for each Locator of one read, by the calls that made it: a getter
 * builds its collection afresh on every read, and all of them are one
 * collection to pin. A Locator no noted call made, and an argument that is
 * neither plain data nor a Locator, is only itself.
 */
function callKeys(): (value: object) => string {
  const keys = new WeakMap<object, string>();
  let unknowns = 0;
  const keyOf = (value: object): string => {
    let key = keys.get(value);
    if (key === undefined) {
      const origin = locatorOriginOf(value);
      key = origin
        ? `${keyOf(origin.from)}.${origin.method}(${origin.args.map(argumentKey).join(",")})`
        : `#${++unknowns}`;
      keys.set(value, key);
    }
    return key;
  };
  const argumentKey = (value: unknown): string => {
    if (typeof value === "function") return keyOf(value);
    if (typeof value !== "object" || value === null)
      return JSON.stringify(value) ?? "undefined";
    if (value instanceof RegExp) return String(value);
    if (Array.isArray(value)) return `[${value.map(argumentKey).join(",")}]`;
    if (Object.getPrototypeOf(value) !== Object.prototype) return keyOf(value);
    return `{${Object.entries(value)
      .map(([name, each]) => `${JSON.stringify(name)}:${argumentKey(each)}`)
      .join(",")}}`;
  };
  return keyOf;
}
