import type { Locator } from "@playwright/test";
import { expect, it } from "vitest";

import type { InPage } from "../../in-page";
import { inPageDriver } from "./inPageDriver";

// When one read pins a collection, and what it reads an item through then.
// The stand-in module answers every probe with one element.

function reading(pin: () => Promise<string[]>) {
  const probed: string[] = [];
  const pins: string[] = [];
  const counted: string[] = [];
  const frame = { locator: (selector: string) => locator(selector) };
  const locator = (selector: string) =>
    ({
      _selector: selector,
      _frame: frame,
      count: async () => counted.push(selector),
    }) as unknown as Locator;
  const inPage = {
    probe: async (root: Locator) => {
      probed.push((root as unknown as { _selector: string })._selector);
      return { count: 1 };
    },
    pin: (target: Locator) => {
      pins.push((target as unknown as { _selector: string })._selector);
      return pin();
    },
  } as unknown as InPage;
  const driver = inPageDriver(() => inPage).reading();
  const read = (selector: string) => driver.probe(locator(selector), "row");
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
