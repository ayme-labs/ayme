import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));
const CONTRACT = "docs/framework-integrations.md";

const read = (file) => fs.readFileSync(path.join(repoRoot, file), "utf8");

const table = read(CONTRACT)
  .split(/^## /m)
  .find((section) => section.startsWith("Behaviour contract\n"));
const rows = (table ?? "")
  .split("\n")
  .filter((line) => line.startsWith("|"))
  .map((line) => line.split("|")[1].replaceAll("`", "").trim())
  // The header row and the rule under it.
  .filter((cell) => cell !== "Id" && !/^-+$/.test(cell));

// The build plugin is an adapter too, and no framework integration.
const NOT_AN_INTEGRATION = ["packages/unplugin-ayme"];
const integrations = fs
  .readdirSync(path.join(repoRoot, "packages"))
  .map((dir) => `packages/${dir}`)
  .filter((dir) => !NOT_AN_INTEGRATION.includes(dir))
  .filter((dir) => {
    const turbo = path.join(repoRoot, dir, "turbo.json");
    return (
      fs.existsSync(turbo) &&
      JSON.parse(fs.readFileSync(turbo, "utf8")).tags?.includes("adapter")
    );
  });

// A test's name cites rows by starting with their ids, as "C9, C10: renders …".
// A comment that names a row does not count: it tests nothing.
const TITLE = /(["'`])((?:C\d+, )*C\d+): (.*?)\1/g;

function titles(dir) {
  return fs
    .readdirSync(path.join(repoRoot, dir, "src"), { recursive: true })
    .filter((file) => /\.test\.[^.]+$/.test(file))
    .flatMap((file) => [...read(`${dir}/src/${file}`).matchAll(TITLE)])
    .map(([, , ids, rest]) => ({ ids: ids.split(", "), rest }));
}

test("the contract table and the integrations are found", () => {
  assert.ok(rows.length > 0, `no row found in ${CONTRACT}`);
  assert.deepEqual(
    rows.filter((id) => !/^C\d+$/.test(id)),
    [],
    `a row of the contract table in ${CONTRACT} has no id like C1`
  );
  assert.ok(integrations.length > 0, "no framework integration found");
});

for (const dir of integrations) {
  test(`${dir}'s tests cite every row of the behaviour contract`, () => {
    const cited = new Set(titles(dir).flatMap(({ ids }) => ids));
    assert.deepEqual(
      rows.filter((id) => !cited.has(id)),
      [],
      `Start a test's name with each row it covers, as "C1: …", or mark the row n/a there with the reason, as ${CONTRACT} asks.`
    );
  });

  test(`${dir}'s tests give a reason for each row marked n/a`, () => {
    assert.deepEqual(
      titles(dir)
        .filter(({ rest }) => /^n\/a(?!, \S)/.test(rest))
        .map(({ ids }) => ids.join(", ")),
      [],
      'Write a row an integration skips as "C4: n/a, <the reason>".'
    );
  });
}
