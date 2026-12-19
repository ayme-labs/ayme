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
 * all of `items` again, so reading each of n items costs n² (#1021). Once a
 * second Locator reads an item of the same `items`, the read pins the
 * elements `items` holds, once, and reaches its `nth=k` item, and anything
 * under it, through its element's pinned ref instead.
 */
function readingDriver(driver: PageDriver, inPageOf: () => InPage): PageDriver {
  const seen = new Set<string>();
  const pinned = new Map<string, Promise<string[]>>();
  async function through(target: Locator): Promise<Locator> {
    const items = itemsOf(target);
    if (!items) return target;
    const { frame, splits } = items;
    for (const { prefix, index, rest } of [...splits].reverse()) {
      const refs = pinned.get(prefix);
      if (!refs) continue;
      const ref = (await refs)[index];
      return ref === undefined
        ? target
        : frame.locator(`${selectorForRef(ref)}${rest}`);
    }
    // Only a collection read twice is worth pinning, not a lone `first()`.
    const { prefix } = splits.at(-1)!;
    if (!seen.has(prefix)) {
      seen.add(prefix);
      return target;
    }
    pinned.set(
      prefix,
      inPageOf()
        .pin(frame.locator(prefix))
        .catch(() => [])
    );
    return through(target);
  }
  return {
    ...driver,
    probe: async (root, label) => driver.probe(await through(root), label),
    refs: async (locator) => driver.refs(await through(locator)),
  };
}

type Frame = { locator(selector: string): Locator };

/**
 * Where `target`'s selector reads an item of a collection: each top-level
 * `nth=k` part, the selector before it, and the parts after it. Playwright's
 * Locator keeps its selector and frame in fields of its own; a Locator
 * without them, or one into a frame, whose elements no `ayme-ref` of this
 * document names, has none.
 */
function itemsOf(target: Locator) {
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
