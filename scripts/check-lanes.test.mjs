import assert from "node:assert/strict";
import { test } from "node:test";

import { laneFiles } from "../packages/test-config/lanes.js";
import { filesInNoLane } from "./check-lanes.mjs";

const noLane = (...files) => filesInNoLane(files, {}).map(({ file }) => file);

test("passes a file whose name is one word and a Lane's ending", () => {
  assert.deepEqual(
    noLane(
      "packages/a/src/plan.test.ts",
      "packages/a/src/view/Panel.test.tsx",
      "packages/a/src/store.integration.test.ts",
      "packages/a/src/Panel.component.test.tsx",
      "packages/a/src/start.runtime.test.ts",
      "packages/a/src/live/browser.compat.test.ts",
      "packages/a/src/packedConsumer.package.test.ts",
      "packages/a/src/layout.check.test.ts",
      "apps/a/tests/runs.spec.ts",
      "apps/a/tests/window.scripted.spec.ts",
      "apps/a/tests/runs.e2e.ts"
    ),
    []
  );
});

test("fails a second word that is no Lane, a misspelt Lane included", () => {
  const files = [
    "packages/a/src/timeline.rules.test.ts",
    "packages/a/src/store.intergration.test.ts",
    "packages/a/src/start.node.test.ts",
    "packages/a/src/store.integration.slow.test.ts",
  ];
  assert.deepEqual(noLane(...files), files);
});

test("fails a test file where its Lane's runner does not look", () => {
  const files = [
    "packages/a/src/runs.spec.ts",
    "apps/a/tests/plan.test.ts",
    "packages/a/testing/builders.test.ts",
    "packages/a/plan.test.ts",
    "packages/a/tests/runs.spec.ts",
    "packages/a/tests/runs.e2e.ts",
  ];
  assert.deepEqual(noLane(...files), files);
});

test("reads only test files, and only those of the product's workspaces", () => {
  assert.deepEqual(
    noLane(
      "packages/a/src/plan.ts",
      "packages/a/testing/liteFrame.testSupport.ts",
      "packages/a/src/timeline.rules.ts",
      "scripts/check-name.rules.test.mjs",
      "packages/eslint-config/base.rules.test.js",
      "apps/eval-formbricks/src/mission.rules.test.ts"
    ),
    []
  );
});

test("leaves an area that is not sorted yet alone, and names nothing else by it", () => {
  const notSorted = { "packages/a/": 1 };
  const files = [
    "packages/a/src/x.node.test.ts",
    "packages/ab/src/x.node.test.ts",
  ];
  assert.deepEqual(
    filesInNoLane(files, notSorted).map(({ file }) => file),
    ["packages/ab/src/x.node.test.ts"]
  );
});

test("says which ending it read", () => {
  assert.deepEqual(
    filesInNoLane(["packages/a/src/timeline.rules.test.ts"], {}),
    [
      {
        file: "packages/a/src/timeline.rules.test.ts",
        ending: ".rules.test.ts",
      },
    ]
  );
});

test("a config that runs some Lanes leaves out the other Lanes' files its globs match", () => {
  const { include, exclude } = laneFiles("unit", "check");
  assert.deepEqual(include, [
    "src/**/*.test.ts",
    "src/**/*.test.tsx",
    "src/**/*.check.test.ts",
  ]);
  assert.ok(exclude.includes("src/**/*.integration.test.tsx"));
  assert.ok(!exclude.includes("src/**/*.check.test.ts"));
  assert.deepEqual(laneFiles("e2e").exclude, ["tests/**/*.scripted.spec.ts"]);
});

test("leaves nothing out for Lanes whose globs match no other Lane's files", () => {
  // Unit's `*.test.ts` matches every component file: excluding it would
  // leave a component project with no tests.
  assert.deepEqual(laneFiles("component").exclude, []);
  assert.deepEqual(laneFiles("integration", "check").exclude, []);
});
