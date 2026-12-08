import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const CONTRACT = "docs/framework-integrations.md";

const read = (file) => fs.readFileSync(path.join(repoRoot, file), "utf8");

/** The row ids of the behaviour contract table. */
const rows = [...read(CONTRACT).matchAll(/^\| (C\d+) +\|/gm)].map(
  ([, id]) => id
);

// A framework integration is an adapter package with an absent entry; the
// build plugin is an adapter too, and `@ayme-dev/ayme` has an absent entry.
const integrations = fs
  .readdirSync(path.join(repoRoot, "packages"))
  .map((dir) => `packages/${dir}`)
  .filter((dir) => fs.existsSync(path.join(repoRoot, dir, "src/absent.ts")))
  .filter((dir) => {
    const turbo = path.join(repoRoot, dir, "turbo.json");
    return (
      fs.existsSync(turbo) &&
      JSON.parse(fs.readFileSync(turbo, "utf8")).tags?.includes("adapter")
    );
  });

/** The row ids the test files of a package name, a row marked n/a included. */
function cited(dir) {
  const ids = new Set();
  const tests = fs
    .readdirSync(path.join(repoRoot, dir, "src"), { recursive: true })
    .filter((file) => /\.test\.[^.]+$/.test(file));
  for (const file of tests)
    for (const [id] of read(`${dir}/src/${file}`).matchAll(/\bC\d+\b/g))
      ids.add(id);
  return ids;
}

test("the contract table and the integrations are found", () => {
  assert.ok(rows.length > 0, `no row id found in ${CONTRACT}`);
  assert.ok(integrations.length > 0, "no framework integration found");
});

for (const dir of integrations)
  test(`${dir}'s tests cite every row of the behaviour contract`, () => {
    const ids = cited(dir);
    assert.deepEqual(
      rows.filter((id) => !ids.has(id)),
      [],
      `Cite each row in a test's name, or mark it n/a there with the reason, as ${CONTRACT} asks.`
    );
  });
