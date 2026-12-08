import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

// The Structural Ref grammar: the one place that writes and reads the
// selector (ADR-0038), so a change to it reaches every user at once.
const OWNER = "packages/core/src/tree/StructuralRef.ts";
// A selector put together from a ref: `ayme-ref=${ref}` or "ayme-ref=" + ref.
const BUILT = /ayme-ref=(?:\$\{|["'`]\s*\+)/;
const SOURCE = /\.(?:[cm]?[jt]sx?|vue|svelte)$/;
// A test may spell a selector out, to say what it expects.
const TEST =
  /\.(?:test|spec|e2e)\.tsx?$|testSupport\.ts$|(?:^|\/)(?:tests|testing)\//;

test("only the Structural Ref grammar builds an ayme-ref selector", () => {
  const builders = execFileSync("git", ["ls-files", "packages", "apps"], {
    cwd: repoRoot,
    encoding: "utf8",
  })
    .split("\n")
    .filter((file) => SOURCE.test(file) && !TEST.test(file) && file !== OWNER)
    .filter((file) =>
      BUILT.test(fs.readFileSync(path.join(repoRoot, file), "utf8"))
    );
  assert.deepEqual(
    builders,
    [],
    "Build the selector with selectorForRef from @ayme-dev/core/structural-observation (ADR-0038)."
  );
});
