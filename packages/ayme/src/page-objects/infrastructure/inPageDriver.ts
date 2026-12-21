import { selectorForRef } from "@ayme-dev/core/structural-observation";
import type { Locator } from "@playwright/test";
import type { InPage } from "../../in-page";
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
 * `driver` for one read. Playwright resolves `items >> nth=3` by resolving
 * all of `items` again, so reading each of n items costs n² (#1021). Once
 * the read reaches a second item of the same `items`, it pins the elements
 * `items` holds, once, and reaches its `nth=k` item, and anything under it,
 * through its element's pinned ref instead.
 */
function readingDriver(driver: PageDriver, inPageOf: () => InPage): PageDriver {
  // The item each collection was first read at, until another one pins it.
  const firstRead = new Map<string, number>();
  const pinned = new Map<string, Promise<string[]>>();
  let engineChecked = false;
  async function pin(frame: Frame, prefix: string): Promise<string[]> {
    // Through an outer collection's pin, so its items aren't resolved again.
    const items = (await through(frame.locator(prefix))).locator;
    const refs = await inPageOf().pin(items);
    if (refs[0] !== undefined && !engineChecked) {
      // Throws on a Page from another copy of Playwright than the one that
      // has the `ayme-ref` engine: no ref can be read through there.
      await frame.locator(selectorForRef(refs[0])).count();
      engineChecked = true;
    }
    return refs;
  }
  /** The Locator to read `target` through, and the collection it pinned. */
  async function through(
    target: Locator
  ): Promise<{ locator: Locator; prefix?: string }> {
    const items = itemsOf(target);
    if (!items) return { locator: target };
    const { frame, splits } = items;
    // The innermost collection, so one inside another's item is pinned too.
    // A lone `first()`, or one item read again, is not worth pinning.
    const innermost = splits.at(-1)!;
    const first = firstRead.get(innermost.prefix);
    if (first === undefined) firstRead.set(innermost.prefix, innermost.index);
    else if (first !== innermost.index && !pinned.has(innermost.prefix))
      pinned.set(
        innermost.prefix,
        pin(frame, innermost.prefix).catch(() => [])
      );
    for (const { prefix, index, rest } of [...splits].reverse()) {
      const refs = pinned.get(prefix);
      if (!refs) continue;
      const ref = (await refs)[index];
      return ref === undefined
        ? { locator: target }
        : { locator: frame.locator(`${selectorForRef(ref)}${rest}`), prefix };
    }
    return { locator: target };
  }
  return {
    ...driver,
    async probe(root, label) {
      const { locator, prefix } = await through(root);
      const state = await driver.probe(locator, label);
      if (prefix === undefined || state.count !== 0) return state;
      // A re-render may have replaced the pinned elements, an outer
      // collection's too: pin afresh. Not for `refs`, where an item without
      // the member is common.
      for (const split of itemsOf(root)!.splits) pinned.delete(split.prefix);
      return driver.probe((await through(root)).locator, label);
    },
    refs: async (locator) => driver.refs((await through(locator)).locator),
  };
}

type Frame = { locator(selector: string): Locator };

/**
 * Package-internal: where `target`'s selector reads an item of a collection: each top-level
 * `nth=k` part, the selector before it, and the parts after it. Playwright's
 * Locator keeps its selector and frame in fields of its own; a Locator
 * without them, or one into a frame, whose elements no `ayme-ref` of this
 * document names, has none.
 */
export function itemsOf(target: Locator) {
  const { _selector: selector, _frame: frame } = target as unknown as {
    _selector?: unknown;
    _frame?: Partial<Frame>;
  };
  if (
    typeof selector !== "string" ||
    typeof frame?.locator !== "function" ||
    selector.includes("internal:control=enter-frame")
  )
    return undefined;
  const parts = topLevelParts(selector);
  const splits = parts.flatMap((part, index) => {
    const nth = /^nth=(\d+)$/.exec(part);
    return nth && index > 0
      ? [
          {
            prefix: parts.slice(0, index).join(" >> "),
            index: Number(nth[1]),
            rest: parts
              .slice(index + 1)
              .map((after) => ` >> ${after}`)
              .join(""),
          },
        ]
      : [];
  });
  return splits.length ? { frame: frame as Frame, splits } : undefined;
}

/**
 * `selector`'s parts between top-level ` >> `, outside quotes. A quote this
 * misreads only hides a split, which leaves the Locator as it is.
 */
function topLevelParts(selector: string): string[] {
  const parts: string[] = [];
  let quote: string | undefined;
  let start = 0;
  for (let index = 0; index < selector.length; index += 1) {
    const char = selector[index];
    if (quote) {
      if (char === "\\") index += 1;
      else if (char === quote) quote = undefined;
    } else if (char === '"' || char === "'" || char === "`") quote = char;
    else if (selector.startsWith(" >> ", index)) {
      parts.push(selector.slice(start, index));
      start = index + 4;
      index += 3;
    }
  }
  parts.push(selector.slice(start));
  return parts;
}
