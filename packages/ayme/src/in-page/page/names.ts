// Stryker disable all
// Names for the document's elements. Runs in the document, with nothing
// outside this file.

/** How many names a map holds before the first sweep of it. */
const FIRST_SWEEP = 1_000;

/**
 * Names for elements, each `prefix` and a number: given the first time an
 * element is named, the same for as long as it lives, and never another's.
 */
export function createNames(prefix: string) {
  const names = new WeakMap<Element, string>();
  const byName = new Map<string, WeakRef<Element>>();
  let last = 0;
  let sweepAt = FIRST_SWEEP;
  return {
    nameOf(element: Element): string {
      let name = names.get(element);
      if (name === undefined) {
        // The names of elements the page let go of go with them. A sweep reads
        // every name, so one runs only each time their number has doubled.
        if (byName.size >= sweepAt) {
          for (const [old, held] of byName)
            if (held.deref() === undefined) byName.delete(old);
          sweepAt = Math.max(FIRST_SWEEP, byName.size * 2);
        }
        name = `${prefix}${++last}`;
        names.set(element, name);
        byName.set(name, new WeakRef(element));
      }
      return name;
    },
    elementOf: (name: string): Element | undefined => byName.get(name)?.deref(),
  };
}
