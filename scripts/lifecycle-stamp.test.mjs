import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { hashOf, stamped } from "./lifecycle-stamp.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

test("the lifecycle model was confirmed against the covered files as they are", () => {
  const changed = stamped(repoRoot)
    .filter(({ hash, file }) => hashOf(repoRoot, file) !== hash)
    .map(({ file }) => file);
  assert.deepEqual(
    changed,
    [],
    "These files changed after the Recorder's lifecycle model was last confirmed against them. " +
      "Decide by .agents/skills/verify-recorder-lifecycle/SKILL.md whether the change touches the model, " +
      "update the model if it does, then run `pnpm lifecycle:stamp`."
  );
});
