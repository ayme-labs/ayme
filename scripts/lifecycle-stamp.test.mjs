import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { covered, STAMP, stampOf } from "./lifecycle-stamp.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

const lines = (text) => text.split(/\r?\n/).filter(Boolean);
const fileOf = (line) => line.split("  ")[1];

test("the lifecycle model's stamp holds the covered files as they are", () => {
  // A coverage section the script cannot read would stamp nothing, and pass.
  assert.notEqual(covered(repoRoot).length, 0, "The skill names no file.");

  const stamp = lines(fs.readFileSync(path.join(repoRoot, STAMP), "utf8"));
  const now = lines(stampOf(repoRoot));
  const differing = [
    ...now.filter((line) => !stamp.includes(line)),
    ...stamp.filter((line) => !now.includes(line)),
  ].map(fileOf);
  assert.deepEqual(
    [...new Set(differing)],
    [],
    "These files changed, or joined or left the skill's coverage, after the stamp was written. " +
      "Decide by .agents/skills/verify-recorder-lifecycle/SKILL.md whether the change touches the lifecycle model, " +
      "update the model if it does, then run `pnpm -w run lifecycle:stamp`."
  );
});
