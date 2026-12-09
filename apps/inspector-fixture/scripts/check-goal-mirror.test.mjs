// check-goal-mirror against goal-mirror-fixture/: the pair holds one test
// list, and each edit below, made in memory, fails for its own reason.
import assert from "node:assert/strict";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";

import { check, checkSpecs } from "./check-goal-mirror.mjs";

const root = fileURLToPath(new URL("goal-mirror-fixture", import.meta.url));
const twin = join(root, "tests", "pair.e2e.ts");
const goal = join(root, "tests", "goals", "pair.goal.ts");
const spec = join(root, "tests", "pair.spec.ts");

/** The goal problems with `edits` ([path, from, to]) made to the pair. */
function problemsWith(...edits) {
  const read = (path) =>
    edits.reduce(
      (text, [file, from, to]) => {
        if (file !== path) return text;
        assert.ok(text.includes(from), `"${from}" is not in ${file}`);
        return text.replace(from, to);
      },
      readFileSync(path, "utf8")
    );
  return check({ root, read }).problems.join("\n");
}

test("the goal file holds its twin's test titles", () => {
  assert.equal(problemsWith(), "");
});

test("a goal file's checks may differ from its twin's", () => {
  assert.equal(
    problemsWith([
      goal,
      'expect(expected).toEqual(["Milk"]);',
      'await expect(page.on((s) => s.getByRole("list"))).toHaveCount(1);',
    ]),
    ""
  );
});

test("rejects a goal title its twin lacks", () => {
  assert.match(
    problemsWith([goal, "adds an item", "adds a loaf"]),
    /^goals\/pair\.goal\.ts has "adds a loaf", and pair\.e2e\.ts does not$/m
  );
});

test("rejects a goal file with a test its twin lacks", () => {
  assert.match(
    problemsWith([
      goal,
      'const test = testIn("/");',
      'const test = testIn("/");\n\ntest("extra", async () => {});',
    ]),
    /^goals\/pair\.goal\.ts has "extra", and pair\.e2e\.ts does not$/m
  );
});

test("rejects a goal test moved out of its describe", () => {
  assert.match(
    problemsWith([
      goal,
      'test("adds an item", async ({ browser, agent }) => {',
      'describe("in a group", () => {});\n\ntest("adds an item", async ({ browser, agent }) => {',
    ]),
    /^$/
  );
  const moved = problemsWith(
    [
      goal,
      'test("adds an item", async ({ browser, agent }) => {',
      'describe("in a group", () => {\ntest("adds an item", async ({ browser, agent }) => {',
    ],
    [
      goal,
      "await confirmGoalRecordings(browser);\n});",
      "await confirmGoalRecordings(browser);\n});\n});",
    ]
  );
  assert.match(
    moved,
    /^goals\/pair\.goal\.ts has "in a group › adds an item", and pair\.e2e\.ts does not$/m
  );
  assert.match(
    moved,
    /^pair\.e2e\.ts has "adds an item", and goals\/pair\.goal\.ts does not$/m
  );
});

test("reads a describe titled by a constant, and rejects one it cannot read", () => {
  const nested = (title) => [
    [
      goal,
      'test("adds an item", async ({ browser, agent }) => {',
      `const group = "group";\nconst named = () => "group";\ndescribe(${title}, () => {\ntest("adds an item", async ({ browser, agent }) => {`,
    ],
    [
      goal,
      "await confirmGoalRecordings(browser);\n});",
      "await confirmGoalRecordings(browser);\n});\n});",
    ],
  ];
  assert.match(
    problemsWith(...nested("group")),
    /^goals\/pair\.goal\.ts has "group › adds an item", and pair\.e2e\.ts does not$/m
  );
  assert.match(
    problemsWith(...nested("`${group}`")),
    /^goals\/pair\.goal\.ts has "group › adds an item", and pair\.e2e\.ts does not$/m
  );
  assert.match(
    problemsWith(...nested("named()")),
    /^goals\/pair\.goal\.ts:9: a test or describe whose title cannot be read$/m
  );
});

test("tells a title holding the separator from a describe and a title", () => {
  const nested = [
    twin,
    'test("adds an item", async ({ browser, inspector }) => {',
    'describe("group", () => {\ntest("adds an item", async ({ browser, inspector }) => {',
  ];
  const closed = [
    twin,
    "await confirmGoalRecordings(browser);\n});",
    "await confirmGoalRecordings(browser);\n});\n});",
  ];
  const flat = [goal, '"adds an item"', '"group › adds an item"'];
  assert.match(
    problemsWith(nested, closed, flat),
    /^goals\/pair\.goal\.ts has "group › adds an item", and pair\.e2e\.ts does not$/m
  );
});

test("rejects an e2e file with no goal file", () => {
  const copy = mkdtempSync(join(tmpdir(), "goal-mirror-"));
  try {
    cpSync(root, copy, { recursive: true });
    writeFileSync(
      join(copy, "tests", "other.e2e.ts"),
      'import { testIn } from "./e2e/fixtures";\n\ntestIn("/")("reads", async () => {});\n'
    );
    assert.match(
      check({ root: copy }).problems.join("\n"),
      /^other\.e2e\.ts: has no goal file$/m
    );
  } finally {
    rmSync(copy, { recursive: true });
  }
});

test("rejects a goal file with no twin", () => {
  const copy = mkdtempSync(join(tmpdir(), "goal-mirror-"));
  try {
    cpSync(root, copy, { recursive: true });
    writeFileSync(
      join(copy, "tests", "goals", "other.goal.ts"),
      'import { testIn } from "../e2e/fixtures";\n\ntestIn("/")("reads", async () => {});\n'
    );
    assert.match(
      check({ root: copy }).problems.join("\n"),
      /^goals\/other\.goal\.ts: no twin at other\.e2e\.ts$/m
    );
  } finally {
    rmSync(copy, { recursive: true });
  }
});

test("fails with no goal files", () => {
  const empty = mkdtempSync(join(tmpdir(), "goal-mirror-"));
  try {
    assert.match(check({ root: empty }).problems.join("\n"), /no goal files/);
  } finally {
    rmSync(empty, { recursive: true });
  }
});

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
