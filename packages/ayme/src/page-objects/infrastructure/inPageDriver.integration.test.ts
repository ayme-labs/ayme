import type { Locator } from "@playwright/test";
import { expect, it } from "vitest";

import type { InPage } from "../../in-page";
import { noteLocatorOrigin, type LocatorOrigin } from "../../runs/domain";
import { inPageDriver } from "./inPageDriver";

// When one read pins a collection, and what it reads an item through then.
// The stand-in module answers every probe with one element.

function reading(pin: () => Promise<string[]>) {
  const probed: string[] = [];
  const pins: string[] = [];
  const counted: string[] = [];
  // A Locator as a wrapped Page hands it out: noted with the call that made it.
  const made = (selector: string, origin: Omit<LocatorOrigin, "locator">) => {
    const locator = {
      selector,
      page: () => page,
      count: async () => counted.push(selector),
      locator: (part: string) =>
        made(`${selector} >> ${part}`, {
          from: locator,
          method: "locator",
          args: [part],
        }),
      nth: (index: number) =>
        made(`${selector} >> nth=${index}`, {
          from: locator,
          method: "nth",
          args: [index],
        }),
    };
    noteLocatorOrigin(locator, { ...origin, locator });
    return locator;
  };
  const page = {
    locator: (selector: string) =>
      made(selector, { from: page, method: "locator", args: [selector] }),
  };
  const selectorOf = (locator: Locator) =>
    (locator as unknown as { selector: string }).selector;
  const inPage = {
    probe: async (root: Locator) => {
      probed.push(selectorOf(root));
      return { count: 1 };
    },
    pin: (target: Locator) => {
      pins.push(selectorOf(target));
      return pin();
    },
  } as unknown as InPage;
  const driver = inPageDriver(() => inPage).reading();
  // Made by the same calls on every read, as a getter makes its Locator.
  const read = (selector: string) => {
    const [first, ...parts] = selector.split(" >> ");
    const locator = parts.reduce((at, part) => {
      const nth = /^nth=(\d+)$/.exec(part);
      return nth ? at.nth(Number(nth[1])) : at.locator(part);
    }, page.locator(first!));
    return driver.probe(locator as unknown as Locator, "row");
  };
  return { read, probed, pins, counted };
}

it("pins a collection once its read reaches a second item, not when it reads one item again", async () => {
  const { read, pins } = reading(async () => ["s_1", "s_2", "s_3"]);

  await read("li >> nth=0");
  await read("li >> nth=0 >> b");
  expect(pins).toEqual([]);

  await read("li >> nth=1");
  await read("li >> nth=2");
  expect(pins).toEqual(["li"]);
});

it("reads an item the pin has no ref for through its own Locator", async () => {
  const { read, probed } = reading(async () => ["s_1", "s_2"]);

  await read("li >> nth=0");
  await read("li >> nth=1");
  // A row added after the pin.
  await read("li >> nth=2 >> b");

  expect(probed).toEqual(["li >> nth=0", "ayme-ref=s_2", "li >> nth=2 >> b"]);
});

it("reads an item its collection does not hold through the pin of the collection around it", async () => {
  const { read, probed } = reading(async () => ["s_1", "s_2"]);

  await read("tr >> nth=0");
  await read("tr >> nth=1");
  await read("tr >> nth=1 >> td >> nth=0");
  // A row without this cell.
  await read("tr >> nth=1 >> td >> nth=2");

  expect(probed.at(-1)).toBe("ayme-ref=s_2 >> td >> nth=2");
});

it("pins a collection whose items it reaches only through one item of a collection in each", async () => {
  const { read, probed, pins } = reading(async () => ["s_1", "s_2"]);

  await read("tr >> nth=0 >> td >> nth=0");
  await read("tr >> nth=1 >> td >> nth=0");

  expect(pins).toEqual(["tr"]);
  expect(probed.at(-1)).toBe("ayme-ref=s_2 >> td >> nth=0");
});

it("checks once per read that the page can resolve a ref", async () => {
  const { read, pins, counted } = reading(async () => ["s_1", "s_2"]);

  for (const items of ["li", "tr", "dt"])
    for (const index of [0, 1]) await read(`${items} >> nth=${index}`);

  expect(pins).toEqual(["li", "tr", "dt"]);
  expect(counted).toEqual(["ayme-ref=s_1"]);
});

it("reads every item through its own Locator when the pin fails", async () => {
  const { read, probed } = reading(() => Promise.reject(new Error("gone")));

  await read("li >> nth=0");
  await read("li >> nth=1");
  await read("li >> nth=0 >> b");

  expect(probed).toEqual(["li >> nth=0", "li >> nth=1", "li >> nth=0 >> b"]);
});
