import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { STAMP, stampOf } from "./lifecycle-stamp.mjs";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

const lines = (text) => text.split(/\r?\n/).filter(Boolean);

test("the lifecycle model's stamp holds the covered files as they are", () => {
  assert.deepEqual(
    lines(fs.readFileSync(path.join(repoRoot, STAMP), "utf8")),
    lines(stampOf(repoRoot)),
    "A covered file changed, or joined or left the skill's coverage, after the stamp was written. " +
      "Decide by .agents/skills/verify-recorder-lifecycle/SKILL.md whether the change touches the lifecycle model, " +
      "update the model if it does, then run `pnpm -w run lifecycle:stamp`."
  );
});
