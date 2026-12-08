import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

/** Whether commit lint accepts `message`. */
const accepts = (message) =>
  spawnSync("pnpm", ["exec", "commitlint"], {
    cwd: repoRoot,
    input: `${message}\n`,
  }).status === 0;

const subject = (length) => `docs: ${"a".repeat(length - "docs: ".length)}`;

test("a title may be 100 characters before the pull request number GitHub adds", () => {
  assert.equal(accepts(subject(100)), true);
  assert.equal(accepts(`${subject(100)} (#1614)`), true);
});

test("a title over 100 characters is refused, with or without the number", () => {
  assert.equal(accepts(subject(101)), false);
  assert.equal(accepts(`${subject(101)} (#1614)`), false);
});
