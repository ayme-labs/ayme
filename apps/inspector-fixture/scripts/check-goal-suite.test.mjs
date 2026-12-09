// check-goal-suite on goal files held in memory: a file that reads the panel
// with its own locators passes, and each edit below fails for its own reason.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { check } from "./check-goal-suite.mjs";

const root = "/project";
const path = join(root, "tests", "goals", "pair.goal.ts");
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

/** The problems of the pair's goal file with `from` replaced by `to`. */
function problemsWith(from, to) {
  assert.ok(passing.includes(from), `"${from}" is not in the goal file`);
  return check({
    root,
    paths: [path],
    read: () => passing.replace(from, to),
  }).join("\n");
}

test("a goal file that reads the panel with its own locators passes", () => {
  assert.equal(problemsWith("", ""), "");
});

for (const [name, from, to, reason] of [
  [
    "an import from tests/e2e/pom/",
    'import { panelTexts } from "../e2e/panel";',
    'import { panelTexts } from "../e2e/panel";\nimport type { Inspector } from "../e2e/pom/Inspector";',
    /^goals\/pair\.goal\.ts:5: imports \.\.\/e2e\/pom\/Inspector, the Page Object suite's Page Objects$/,
  ],
  [
    "a re-export from tests/e2e/pom/",
    'const test = testIn("/");',
    'export * from "../e2e/pom/fixtures";\nconst test = testIn("/");',
    /imports \.\.\/e2e\/pom\/fixtures/,
  ],
  [
    "agent.assert",
    "await confirmGoalRecordings(browser);\n});\n\ntest(",
    'await agent.assert("one item shows");\n  await confirmGoalRecordings(browser);\n});\n\ntest(',
    /calls agent\.assert, an agentic check/,
  ],
  [
    "agent.waitFor",
    "await confirmGoalRecordings(browser);\n});\n\ntest(",
    'await agent.waitFor("one item shows");\n  await confirmGoalRecordings(browser);\n});\n\ntest(',
    /calls agent\.waitFor, an agentic check/,
  ],
  [
    'agent["extract"]',
    "await confirmGoalRecordings(browser);\n});\n\ntest(",
    'await agent["extract"]("the items");\n  await confirmGoalRecordings(browser);\n});\n\ntest(',
    /calls agent\.extract, an agentic check/,
  ],
  [
    "a test with a goal that does not end with confirmGoalRecordings",
    "  await confirmGoalRecordings(browser);\n",
    "",
    /pair\.goal\.ts:8: its last statement must be await confirmGoalRecordings\(browser\);/,
  ],
  [
    "a test with a goal that returns before confirmGoalRecordings",
    "    .toBe(1);\n",
    "    .toBe(1);\n  if (browser) return;\n",
    /its last statement must be await confirmGoalRecordings/,
  ],
  [
    "a confirmGoalRecordings of its own",
    "import { confirmGoalRecordings, testIn } from",
    "import { testIn } from",
    /confirmGoalRecordings must be the one \.\.\/e2e\/fixtures exports/,
  ],
])
  test(`rejects ${name}`, () => {
    assert.match(problemsWith(from, to), reason);
  });

test("fails with no goal files", () => {
  assert.match(check({ root, paths: [] }).join("\n"), /no goal files/);
});
