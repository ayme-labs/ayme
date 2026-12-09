// check-goal-suite on a goal file held in memory beside this fixture's real
// tests/e2e/, so names resolve as in a goal file: a file that reads the panel
// with its own locators passes, and each edit below fails for its own reason.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";

import { check } from "./check-goal-suite.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const path = join(root, "tests", "goals", "lint-case.goal.ts");
const passing = `import { expect } from "e2e";

import { confirmGoalRecordings, testIn } from "../e2e/fixtures";
import { panelTexts } from "../e2e/panel";

const test = testIn("/");

test("adds an item", async ({ browser, agent, page }) => {
  await agent.act("run it with {text}", { params: { text: "Milk" } });
  await expect
    .poll(async () => {
      const texts = await panelTexts(page, "li");
      return texts.length;
    })
    .toBe(1);
  await confirmGoalRecordings(browser);
});

test("reads", async ({ page }) => {
  expect(page).toBeTruthy();
});
`;

/** The problems of the goal file with each `from` replaced by its `to`. */
function problemsWith(...edits) {
  const text = edits.reduce((text, [from, to]) => {
    assert.ok(text.includes(from), `"${from}" is not in the goal file`);
    return text.replace(from, to);
  }, passing);
  return check({ root, paths: [path], read: () => text }).join("\n");
}

const beforeConfirm = "  await confirmGoalRecordings(browser);\n});\n\ntest(";
/** An edit that puts `lines` before the first test's confirmation. */
const before = (lines) => [beforeConfirm, `${lines}\n${beforeConfirm}`];

test("a goal file that reads the panel with its own locators passes", () => {
  assert.equal(problemsWith(), "");
});

for (const [name, edits, reason] of [
  [
    "an import from tests/e2e/pom/",
    [
      [
        'import { panelTexts } from "../e2e/panel";',
        'import { panelTexts } from "../e2e/panel";\nimport type { Inspector } from "../e2e/pom/Inspector";',
      ],
    ],
    /^goals\/lint-case\.goal\.ts:5: imports \.\.\/e2e\/pom\/Inspector, the Page Object suite's Page Objects$/m,
  ],
  [
    "a re-export from tests/e2e/pom/",
    [
      [
        'const test = testIn("/");',
        'export * from "../e2e/pom/fixtures";\nconst test = testIn("/");',
      ],
    ],
    /imports \.\.\/e2e\/pom\/fixtures/,
  ],
  [
    "agent.assert",
    [before('  await agent.assert("one item shows");')],
    /reads agent\.assert, an agentic check/,
  ],
  [
    "assert on an alias of the agent",
    [
      before(
        '  const checker = agent;\n  await checker.assert("one item shows");'
      ),
    ],
    /reads agent\.assert, an agentic check/,
  ],
  [
    "waitFor destructured from the agent",
    [
      before(
        '  const { waitFor } = agent;\n  await waitFor("one item shows");'
      ),
    ],
    /reads agent\.waitFor, an agentic check/,
  ],
  [
    'agent["extract"]',
    [
      before(
        '  await agent["extract"]("the items", { schema: undefined as never });'
      ),
    ],
    /reads agent\.extract, an agentic check/,
  ],
  [
    "assert by a computed name",
    [
      before(
        '  const method = "assert";\n  await agent[method]("one item shows");'
      ),
    ],
    /reads agent\.assert, an agentic check/,
  ],
  [
    "assert destructured under a string name",
    [
      before(
        '  const { "assert": checkIt } = agent;\n  await checkIt("one item shows");'
      ),
    ],
    /reads agent\.assert, an agentic check/,
  ],
  [
    "a test with an expression body that holds a goal",
    [
      [
        'test("reads", async ({ page }) => {\n  expect(page).toBeTruthy();\n});',
        'test("acts", async ({ agent }) => void (await agent.act("run it")));',
      ],
    ],
    /lint-case\.goal\.ts:\d+: its goals need a block body whose last statement is await confirmGoalRecordings/,
  ],
  [
    "a test with a title the lint cannot read, and no confirmation",
    [
      ['test("adds an item",', 'const title = "adds an item";\ntest(title,'],
      ["  await confirmGoalRecordings(browser);\n", ""],
    ],
    /its last statement must be await confirmGoalRecordings/,
  ],
  [
    "a test with a goal that does not end with confirmGoalRecordings",
    [["  await confirmGoalRecordings(browser);\n", ""]],
    /lint-case\.goal\.ts:8: its last statement must be await confirmGoalRecordings\(browser\);/,
  ],
  [
    'a test whose only goal is agent["act"], with no confirmation',
    [
      ['await agent.act("run it', 'await agent["act"]("run it'],
      ["  await confirmGoalRecordings(browser);\n", ""],
    ],
    /lint-case\.goal\.ts:8: its last statement must be await confirmGoalRecordings/,
  ],
  [
    "a test whose only goal is act on an alias, with no confirmation",
    [
      [
        'await agent.act("run it',
        'const { act } = agent;\n  await act("run it',
      ],
      ["  await confirmGoalRecordings(browser);\n", ""],
    ],
    /lint-case\.goal\.ts:8: its last statement must be await confirmGoalRecordings/,
  ],
  [
    "a test with a goal that returns before confirmGoalRecordings",
    [["    .toBe(1);\n", "    .toBe(1);\n  if (browser) return;\n"]],
    /its last statement must be await confirmGoalRecordings/,
  ],
  [
    "a local confirmGoalRecordings that shadows the fixtures'",
    [
      [
        'const test = testIn("/");',
        'const test = testIn("/");\nconst confirmGoalRecordings = async (browser: unknown) => browser;',
      ],
      [
        "import { confirmGoalRecordings, testIn } from",
        "import { testIn } from",
      ],
    ],
    /lint-case\.goal\.ts:9: its last statement must be await confirmGoalRecordings\(browser\);, of \.\.\/e2e\/fixtures/,
  ],
  [
    "a confirmGoalRecordings shadowed inside the test",
    [
      [
        'await agent.act("run it',
        'const confirmGoalRecordings = async (b: unknown) => b;\n  await agent.act("run it',
      ],
    ],
    /its last statement must be await confirmGoalRecordings\(browser\);, of \.\.\/e2e\/fixtures/,
  ],
])
  test(`rejects ${name}`, () => {
    assert.match(problemsWith(...edits), reason);
  });

test("fails with no goal files", () => {
  assert.match(check({ root, paths: [] }).join("\n"), /no goal files/);
});
