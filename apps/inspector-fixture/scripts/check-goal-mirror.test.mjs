// check-goal-mirror against goal-mirror-fixture/: the pair's spec and e2e
// file hold one test list, and each edit below, made in memory, fails for
// its own reason.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";

import { checkSpecs } from "./check-goal-mirror.mjs";

const root = fileURLToPath(new URL("goal-mirror-fixture", import.meta.url));
const spec = join(root, "tests", "pair.spec.ts");

/** The spec problems with `edits` ([path, from, to]) made to the pair. */
function specProblemsWith(specOnly, ...edits) {
  const read = (path) =>
    edits.reduce(
      (text, [file, from, to]) =>
        file === path ? text.replace(from, to) : text,
      readFileSync(path, "utf8")
    );
  return checkSpecs({ root, read, specOnly }).join("\n");
}

test("the pair's Playwright spec holds its e2e twin's tests", () => {
  assert.equal(specProblemsWith(new Map()), "");
});

test("counts a test with an expression body, and not an empty describe", () => {
  assert.match(
    specProblemsWith(new Map(), [
      spec,
      'test("adds an item", async () => {});',
      'test("adds an item", async () => {});\ntest("extra", async () => Promise.resolve());\ntest.describe("empty suite", () => {});',
    ]),
    /^pair\.spec\.ts has "extra", and pair\.e2e\.ts does not$/
  );
});

test("rejects a spec title its e2e twin lacks", () => {
  assert.match(
    specProblemsWith(new Map(), [spec, "adds an item", "adds a loaf"]),
    /pair\.spec\.ts has "adds a loaf", and pair\.e2e\.ts does not/
  );
});

test("rejects a spec title twice where its e2e twin has it once", () => {
  assert.match(
    specProblemsWith(new Map(), [
      spec,
      'test("adds an item", async () => {});',
      'test("adds an item", async () => {});\ntest.describe("again", () => {\n  test("adds an item", async () => {});\n});',
    ]),
    /^pair\.spec\.ts has "adds an item", and pair\.e2e\.ts does not$/
  );
});
