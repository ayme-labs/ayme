import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./next-version.mjs", import.meta.url));

/** A repository whose release group last released `released`. */
function repository(t, released) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "next-version-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const group = { "packages/ayme": released, "packages/cli": released };
  fs.writeFileSync(
    path.join(root, ".release-please-manifest.json"),
    JSON.stringify(group)
  );
  for (const dir of Object.keys(group)) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
    fs.writeFileSync(
      path.join(root, dir, "package.json"),
      JSON.stringify({
        name: `@ayme-dev/${path.basename(dir)}`,
        version: released,
      })
    );
  }
  return root;
}

const readManifest = (root, dir) =>
  JSON.parse(fs.readFileSync(path.join(root, dir, "package.json"), "utf8"));

test("versions a next build as the minor after the last release, numbered by the run", (t) => {
  const root = repository(t, "0.9.3");
  const printed = execFileSync(process.execPath, [script, "42"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(printed, "0.10.0-next.42\n");
});

test("stamps every package of the release group and keeps the rest of each manifest", (t) => {
  const root = repository(t, "0.5.0");
  execFileSync(process.execPath, [script, "7"], { cwd: root });
  assert.deepEqual(readManifest(root, "packages/ayme"), {
    name: "@ayme-dev/ayme",
    version: "0.6.0-next.7",
  });
  assert.deepEqual(readManifest(root, "packages/cli"), {
    name: "@ayme-dev/cli",
    version: "0.6.0-next.7",
  });
});
