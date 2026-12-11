import { expect, it } from "vitest";

import { lineOriginsAfter } from "./lineOrigins";

// Unit tests: which line of the file as written each line of the compiler's
// text came from, from hand-written text and replacements.

it("is each line itself when nothing is replaced", () => {
  expect(lineOriginsAfter("a\nb\nc", [])).toEqual([0, 1, 2]);
});

it("skips the lines of an import the compiler dropped", () => {
  const code = "import {\n  a,\n} from './a';\nconst b = 1;\n";
  const end = code.indexOf(";") + 1;

  expect(lineOriginsAfter(code, [{ start: 0, end, text: "" }])).toEqual([
    0, 3, 4,
  ]);
});

it("gives each line a replacement adds the line its replaced text starts on", () => {
  const code = "import a from './a';\nx;";
  const end = code.indexOf(";") + 1;

  expect(
    lineOriginsAfter(code, [
      { start: 0, end, text: "import b from './b';\nimport c from './c';" },
    ])
  ).toEqual([0, 0, 1]);
});

it("reads replacements in any order", () => {
  const code = "a;\nb;\nc;";

  expect(
    lineOriginsAfter(code, [
      { start: 6, end: 8, text: "c2;\nc3;" },
      { start: 0, end: 2, text: "" },
    ])
  ).toEqual([0, 1, 2, 2]);
});
