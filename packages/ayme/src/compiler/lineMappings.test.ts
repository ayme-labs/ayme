import { expect, it } from "vitest";

import { remapSourceLines } from "./lineMappings";

// Unit tests: the lines of a source map's segments, from hand-written
// mappings. "AAAA" is generated column 0, source 0, line 0, column 0; the
// third letter is the source line, relative to the segment before.

it("leaves the mappings as they are when each line stays", () => {
  expect(remapSourceLines("AAAA;AACA,EAAE;;AACA", (line) => line)).toBe(
    "AAAA;AACA,EAAE;;AACA"
  );
});

it("replaces each source line, relative to the segment before it, across lines", () => {
  // Lines 0, 1 and 2 become 5, 6 and 7: "K" is 5, and "C" is 1.
  expect(remapSourceLines("AAAA;AACA;AACA", (line) => line + 5)).toBe(
    "AAKA;AACA;AACA"
  );
  // Lines 0, 1 and 2 become 0, 0 and 4: the step back down to 0 is "D", -1.
  expect(remapSourceLines("AAAA;AACA;AACA", (line) => [0, 0, 4][line]!)).toBe(
    "AAAA;AAAA;AAIA"
  );
});

it("keeps a segment that names no source, and an empty line", () => {
  expect(remapSourceLines("AAAA,C;;AACA", (line) => line + 1)).toBe(
    "AACA,C;;AACA"
  );
});

it("keeps the name of a segment that has one, and a column of more than one digit", () => {
  // Generated column 40 ("w", "B" carries into the next digit), then a name.
  expect(remapSourceLines("wCAAAA", (line) => line + 1)).toBe("wCACAA");
});
