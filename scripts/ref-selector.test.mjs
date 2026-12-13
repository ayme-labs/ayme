import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

// The Structural Ref grammar: the one place that writes and reads the
// selector (ADR-0080), so a change to it reaches every user at once.
const OWNER = "packages/core/src/tree/StructuralRef.ts";
const PREFIX = "ayme-ref=";
const SOURCE = /\.[cm]?[jt]sx?$/;
// A test may spell a selector out, to say what it expects.
const TEST =
  /\.(?:test|spec|e2e|testSupport)\.[cm]?[jt]sx?$|^(?:packages|apps)\/[^/]+\/(?:tests|testing)\//;

/** Whether a string or a template in `file` holds the prefix: a comment that
 * names the selector builds nothing, and a prefix kept in a constant does. */
function writesTheSelector(file) {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(path.join(repoRoot, file), "utf8"),
    ts.ScriptTarget.Latest
  );
  const holds = (node) =>
    ((ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) &&
      node.text.includes(PREFIX)) ||
    ts.forEachChild(node, holds) === true;
  return holds(source);
}

test("only the Structural Ref grammar writes an ayme-ref selector", () => {
  const writers = execFileSync("git", ["ls-files", "packages", "apps"], {
    cwd: repoRoot,
    encoding: "utf8",
  })
    .split("\n")
    .filter((file) => SOURCE.test(file) && !TEST.test(file) && file !== OWNER)
    .filter(writesTheSelector);
  assert.deepEqual(
    writers,
    [],
    "Build the selector with selectorForRef from @ayme-dev/core/structural-observation (ADR-0080)."
  );
});
