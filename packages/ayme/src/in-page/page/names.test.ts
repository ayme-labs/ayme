// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

import { createNames } from "./names";

afterEach(() => vi.unstubAllGlobals());

/** Stands in for WeakRef: `collected` are the targets it has let go of, and `reads` counts its reads. */
function weakRefs() {
  const held = { collected: new Set<object>(), reads: 0 };
  vi.stubGlobal(
    "WeakRef",
    class {
      constructor(private readonly target: object) {}
      deref() {
        held.reads += 1;
        return held.collected.has(this.target) ? undefined : this.target;
      }
    }
  );
  return held;
}

const elements = (count: number) =>
  Array.from({ length: count }, () => document.createElement("i"));

it("names an element the same for as long as it lives, and no two the same", () => {
  const { nameOf, elementOf } = createNames("s_");
  const [first, second] = elements(2);

  expect([first!, second!, first!].map(nameOf)).toEqual(["s_1", "s_2", "s_1"]);
  expect(elementOf("s_2")).toBe(second);
  expect(elementOf("s_3")).toBeUndefined();
});

it("lets go of the names of elements the page let go of, so a long session does not grow the map", () => {
  const held = weakRefs();
  const { nameOf, elementOf } = createNames("s_");
  const [gone] = elements(1);
  const name = nameOf(gone!);
  held.collected.add(gone!);

  elements(1_000).forEach(nameOf);

  // Its WeakRef would answer again now, were the name still held.
  held.collected.clear();
  expect(elementOf(name)).toBeUndefined();
});

it("names many elements in time that grows with their number, not its square", () => {
  const held = weakRefs();
  const { nameOf } = createNames("s_");

  elements(20_000).forEach(nameOf);

  expect(held.reads).toBeLessThan(40_000);
});
