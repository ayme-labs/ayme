import { describe, expect, it } from "vitest";
import { createPageObjectIds, createPageObjectIdSource } from "./pageObjectIds";

/** A page whose elements `refs` name. A ref names one element for as long as that is on the page. */
function page(...refs: string[]) {
  // The key of the element each ref names.
  const keys = new Map(refs.map((ref) => [ref, `${ref}#0`]));
  let added = 0;
  return {
    driver: {
      elementKeys: async (asked: readonly string[]) =>
        asked.map((ref) => keys.get(ref)),
      keyedRefs: async (asked: readonly string[]) =>
        asked.map((key) => [...keys].find(([, own]) => own === key)?.[0]),
    },
    /** Shows a new element, by a ref another may have had in an earlier document. */
    add: (ref: string) => void keys.set(ref, `${ref}#${++added}`),
    remove: (ref: string) => void keys.delete(ref),
  };
}

/** The roots of class `A` that `refs` name. */
const rootsAt = (...refs: string[]) =>
  refs.map((ref) => ({ className: "A", ref }));

/** The ids of the `A`s rooted at `refs`, as the store gives them. */
const idsOf = (ids: ReturnType<typeof createPageObjectIds>, refs: string[]) =>
  ids.idsOf(rootsAt(...refs));

describe("Page Object ids", () => {
  it("numbers the roots in the order they are first read", async () => {
    const { driver } = page("e1", "e2", "e3");
    const ids = createPageObjectIds(driver);

    expect(await idsOf(ids, ["e2", "e1"])).toEqual(["po1", "po2"]);
    expect(await idsOf(ids, ["e1", "e3", "e2"])).toEqual(["po2", "po3", "po1"]);
  });

  it("gives a root that is not on the page no id", async () => {
    const { driver } = page("e1");
    const ids = createPageObjectIds(driver);

    expect(await idsOf(ids, ["e9", "e1"])).toEqual([undefined, "po1"]);
  });

  it("names the root an id belongs to while its element stays on the page", async () => {
    const { driver, remove } = page("e1", "e2");
    const ids = createPageObjectIds(driver);
    await idsOf(ids, ["e1", "e2"]);

    expect(await ids.rootOf("po2")).toEqual({ className: "A", ref: "e2" });
    remove("e2");
    expect(await ids.rootOf("po2")).toBeUndefined();
    expect(await ids.rootOf("po1")).toEqual({ className: "A", ref: "e1" });
  });

  it("names no root for an id it never gave", async () => {
    const { driver } = page("e1");
    const ids = createPageObjectIds(driver);

    expect(await ids.rootOf("po1")).toBeUndefined();
  });

  it("never gives the id of a root that left to another root", async () => {
    const { driver, remove, add } = page("e1", "e2");
    const ids = createPageObjectIds(driver);
    await idsOf(ids, ["e1", "e2"]);

    remove("e1");
    add("e3");

    expect(await idsOf(ids, ["e3", "e2"])).toEqual(["po3", "po2"]);
    // Not even to an element that takes the ref of the one that left.
    add("e1");
    expect(await idsOf(ids, ["e1"])).toEqual(["po4"]);
    expect(await ids.rootOf("po1")).toBeUndefined();
  });

  it("gives each class rooted at one element an id of its own", async () => {
    const { driver } = page("e1");
    const ids = createPageObjectIds(driver);

    const roots = await ids.idsOf([
      { className: "A", ref: "e1" },
      { className: "B", ref: "e1" },
    ]);

    expect(roots).toEqual(["po1", "po2"]);
    expect(await ids.rootOf("po2")).toEqual({ className: "B", ref: "e1" });
    expect(await idsOf(ids, ["e1"])).toEqual(["po1"]);
  });

  it("gives a root one id when two reads ask for it at once", async () => {
    const { driver } = page("e1");
    const ids = createPageObjectIds(driver);

    const reads = await Promise.all([idsOf(ids, ["e1"]), idsOf(ids, ["e1"])]);

    expect(reads).toEqual([["po1"], ["po1"]]);
    expect(await idsOf(ids, ["e1"])).toEqual(["po1"]);
  });
});

describe("Page Object ids from a source a Host gives", () => {
  it("never gives one id on two pages that share the source", async () => {
    const source = createPageObjectIdSource();
    const first = createPageObjectIds(page("e1", "e2").driver, source);
    const second = createPageObjectIds(page("e1", "e2").driver, source);

    expect(await idsOf(first, ["e1"])).toEqual(["po1"]);
    expect(await idsOf(second, ["e1", "e2"])).toEqual(["po2", "po3"]);
    expect(await idsOf(first, ["e2", "e1"])).toEqual(["po4", "po1"]);
    expect(await first.rootOf("po2")).toBeUndefined();
    expect(await second.rootOf("po2")).toEqual({ className: "A", ref: "e1" });
  });

  it("keeps an id while its element stays, never gives it to another Page Object, and gives two classes on one element two ids", async () => {
    const source = createPageObjectIdSource();
    const shown = page("e1");
    const first = createPageObjectIds(shown.driver, source);
    const second = createPageObjectIds(page("e1").driver, source);

    expect(
      await first.idsOf([
        { className: "A", ref: "e1" },
        { className: "B", ref: "e1" },
      ])
    ).toEqual(["po1", "po2"]);
    expect(await idsOf(second, ["e1"])).toEqual(["po3"]);

    expect(await idsOf(first, ["e1"])).toEqual(["po1"]);

    shown.remove("e1");
    shown.add("e1");
    expect(await idsOf(first, ["e1"])).toEqual(["po4"]);
    expect(await first.rootOf("po1")).toBeUndefined();
    expect(await idsOf(second, ["e1"])).toEqual(["po3"]);
  });

  it("tells its source each id it forgets, once a read finds its element gone, and no other", async () => {
    const released: string[] = [];
    const numbered = createPageObjectIdSource();
    const source = {
      next: (className: string) => numbered.next(className),
      released: (id: string) => released.push(id),
    };
    const shown = page("e1", "e2");
    const ids = createPageObjectIds(shown.driver, source);
    expect(await idsOf(ids, ["e1", "e2"])).toEqual(["po1", "po2"]);

    shown.remove("e1");
    expect(released).toEqual([]);
    expect(await idsOf(ids, ["e2"])).toEqual(["po2"]);
    expect(released).toEqual(["po1"]);

    await idsOf(ids, ["e2"]);
    expect(released).toEqual(["po1"]);
  });

  it("tells its source the class of each Page Object it gives an id", async () => {
    const asked: string[] = [];
    const numbered = createPageObjectIdSource();
    const source = {
      next: (className: string) => {
        asked.push(className);
        return numbered.next(className);
      },
    };
    const ids = createPageObjectIds(page("e1").driver, source);

    await ids.idsOf([
      { className: "A", ref: "e1" },
      { className: "B", ref: "e1" },
    ]);

    expect(asked).toEqual(["A", "B"]);
  });
});
