import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("..", import.meta.url));

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(repoRoot, file), "utf8"));
}

const config = readJson("release-please-config.json");
const manifest = readJson(".release-please-manifest.json");
const linked = config.plugins.find(({ type }) => type === "linked-versions");

const isPrivate = (dir) => readJson(`${dir}/package.json`).private === true;
const publishedPaths = fs
  .readdirSync(path.join(repoRoot, "packages"))
  .map((dir) => `packages/${dir}`)
  .filter((dir) => fs.existsSync(path.join(repoRoot, dir, "package.json")))
  .filter((dir) => !isPrivate(dir));

// List bundled packages explicitly because workspace dev dependencies also include repo-only tooling.
const BUNDLED_PRIVATE = [
  "packages/browser",
  "packages/core",
  "packages/design-system",
  "packages/inspector",
  "packages/recorder",
  "packages/recorder-window",
  "packages/session",
];

// Keep held-back packages out of the release until their first publish is approved.
const HELD_BACK = [];

test("Release Please releases exactly the public and bundled private packages", () => {
  for (const dir of BUNDLED_PRIVATE) {
    assert.equal(isPrivate(dir), true, `${dir} must stay private`);
  }
  const releasePaths = [...publishedPaths, ...BUNDLED_PRIVATE].sort();
  assert.deepEqual(Object.keys(config.packages).sort(), releasePaths);
  assert.deepEqual(Object.keys(manifest).sort(), releasePaths);
});

test("a held-back package is private and absent from the release configuration", () => {
  for (const dir of HELD_BACK) {
    assert.equal(isPrivate(dir), true, `${dir} must stay private`);
    assert.equal(config.packages[dir], undefined, `${dir} in packages`);
    assert.equal(manifest[dir], undefined, `${dir} in the manifest`);
    assert.ok(
      !linked.components.includes(path.basename(dir)),
      `${dir} in the linked group`
    );
  }
});

test("every released package is in the linked group", () => {
  const components = Object.values(config.packages).map(
    ({ component }) => component
  );
  assert.deepEqual([...linked.components].sort(), components.sort());
});

test("the release pull request title passes commit lint", () => {
  // With its own merge on, the plugin names the pull request chore(main): ...,
  // and main is not a commit scope.
  assert.equal(linked.merge, false);
  const title = config["group-pull-request-title-pattern"].replace(
    "${branch}",
    "main"
  );
  assert.equal(title, "chore: release main");
  execFileSync("pnpm", ["exec", "commitlint"], {
    cwd: repoRoot,
    input: `${title}\n`,
    stdio: ["pipe", "pipe", "pipe"],
  });
});
