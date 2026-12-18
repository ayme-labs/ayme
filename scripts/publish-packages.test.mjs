import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const script = fileURLToPath(
  new URL("./publish-packages.mjs", import.meta.url)
);

const roots = [];
after(() => {
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

// Records its arguments, and fails for the tarball NPM_FAILS names.
const FAKE_NPM = `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.NPM_CALLS, JSON.stringify(args) + "\\n");
if (args.includes(process.env.NPM_FAILS)) process.exit(1);
`;

/** Packs each manifest the way `pnpm pack` lays a tarball out. */
function packTarballs(root, packages) {
  const directory = path.join(root, "tarballs");
  fs.mkdirSync(directory);
  for (const manifest of packages) {
    const source = path.join(root, "source", manifest.name);
    fs.mkdirSync(path.join(source, "package"), { recursive: true });
    fs.writeFileSync(
      path.join(source, "package/package.json"),
      JSON.stringify(manifest)
    );
    const file = `${manifest.name.replace("@", "").replace("/", "-")}.tgz`;
    execFileSync("tar", [
      "-czf",
      path.join(directory, file),
      "-C",
      source,
      "package",
    ]);
  }
  return directory;
}

/**
 * Answers a path, such as `<name>/<version>`, with the status `answers` holds
 * for it, or with 200 and the body it holds; else 404.
 */
async function startRegistry(t, answers) {
  const server = http.createServer((request, response) => {
    const answer = answers[decodeURIComponent(request.url.slice(1))] ?? 404;
    response.statusCode = typeof answer === "number" ? answer : 200;
    response.end(typeof answer === "number" ? "{}" : JSON.stringify(answer));
  });
  await new Promise((listening) => server.listen(0, "127.0.0.1", listening));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

/**
 * Runs the script on tarballs of `packages`, against a fake registry and a
 * fake `npm`. Returns its exit code, its output and the packages `npm publish`
 * received, in order.
 */
async function run(
  t,
  packages,
  { answers = {}, npmFails, version, tag, commit = "" } = {}
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "publish-packages-"));
  roots.push(root);
  const directory = packTarballs(root, packages);
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, "npm"), FAKE_NPM, { mode: 0o755 });
  const calls = path.join(root, "npm-calls");
  fs.writeFileSync(calls, "");

  const result = await promisify(execFile)(
    process.execPath,
    [script, directory, version ?? packages[0].version, ...(tag ? [tag] : [])],
    {
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        NPM_CALLS: calls,
        NPM_FAILS: npmFails ? path.join(directory, npmFails) : "",
        GITHUB_SHA: commit,
        npm_config_registry: await startRegistry(t, answers),
      },
    }
  ).then(
    ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
    (failure) => failure
  );

  const published = fs
    .readFileSync(calls, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  return { ...result, directory, published };
}

// The published set.
const RELEASE = ["@ayme-dev/ayme", "@ayme-dev/cli", "@ayme-dev/mcp"].map(
  (name) => ({ name, version: "0.2.0" })
);

const tarballNames = ({ published }) =>
  published.map(([, tarball]) => path.basename(tarball, ".tgz"));

test("publishes the main package first, then the rest by name", async (t) => {
  const result = await run(t, RELEASE);
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(tarballNames(result), [
    "ayme-dev-ayme",
    "ayme-dev-cli",
    "ayme-dev-mcp",
  ]);
});

test("publishes public packages without running their scripts and without a dist-tag", async (t) => {
  const result = await run(t, [{ name: "lib", version: "1.0.0" }]);
  assert.deepEqual(result.published, [
    [
      "publish",
      path.join(result.directory, "lib.tgz"),
      "--access",
      "public",
      "--ignore-scripts",
    ],
  ]);
});

test("publishes under the dist-tag it is given", async (t) => {
  const result = await run(t, [{ name: "lib", version: "1.1.0-next.3" }], {
    tag: "next",
  });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.published, [
    [
      "publish",
      path.join(result.directory, "lib.tgz"),
      "--access",
      "public",
      "--ignore-scripts",
      "--tag",
      "next",
    ],
  ]);
});

const NEXT = ["@ayme-dev/ayme", "@ayme-dev/cli"].map((name) => ({
  name,
  version: "0.2.1-next.7",
}));
const nextTagAt = (version) => ({
  "-/package/@ayme-dev/ayme/dist-tags": { latest: "0.2.0", next: version },
});

test("publishes nothing when the dist-tag already names a later build", async (t) => {
  const result = await run(t, NEXT, {
    tag: "next",
    answers: nextTagAt("0.2.1-next.9"),
  });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.published, []);
  assert.match(
    result.stdout,
    /next already names @ayme-dev\/ayme@0\.2\.1-next\.9/
  );
});

test("finishes the build the dist-tag already names", async (t) => {
  const result = await run(t, NEXT, {
    tag: "next",
    answers: {
      ...nextTagAt("0.2.1-next.7"),
      "@ayme-dev/ayme/0.2.1-next.7": 200,
    },
  });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(tarballNames(result), ["ayme-dev-cli"]);
});

test("publishes a build later than the one the dist-tag names", async (t) => {
  const result = await run(t, NEXT, {
    tag: "next",
    answers: nextTagAt("0.2.0-next.5"),
  });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(tarballNames(result), ["ayme-dev-ayme", "ayme-dev-cli"]);
});

/** npm's attestations of a version built from `commit`, as GitHub Actions makes them. */
const provenanceOf = (commit) => ({
  attestations: [
    {
      predicateType:
        "https://github.com/npm/attestation/tree/main/specs/publish/v0.1",
      bundle: { dsseEnvelope: { payload: "" } },
    },
    {
      predicateType: "https://slsa.dev/provenance/v1",
      bundle: {
        dsseEnvelope: {
          payload: Buffer.from(
            JSON.stringify({
              predicate: {
                buildDefinition: {
                  resolvedDependencies: [
                    {
                      uri: "git+https://github.com/ayme-labs/ayme@refs/heads/dev",
                      digest: { gitCommit: commit },
                    },
                  ],
                },
              },
            })
          ).toString("base64"),
        },
      },
    },
  ],
});

test("publishes nothing when the dist-tag names an earlier build of the same commit", async (t) => {
  const result = await run(t, NEXT, {
    tag: "next",
    commit: "c0ffee",
    answers: {
      ...nextTagAt("0.2.1-next.5"),
      "-/package/@ayme-dev/cli/dist-tags": { next: "0.2.1-next.5" },
      "-/npm/v1/attestations/@ayme-dev/ayme@0.2.1-next.5":
        provenanceOf("c0ffee"),
    },
  });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.published, []);
  assert.match(result.stdout, /built from c0ffee/);
});

test("publishes a new build of the same commit when another package's dist-tag names another build", async (t) => {
  const result = await run(t, NEXT, {
    tag: "next",
    commit: "c0ffee",
    answers: {
      ...nextTagAt("0.2.1-next.5"),
      "-/package/@ayme-dev/cli/dist-tags": { next: "0.2.1-next.3" },
      "-/npm/v1/attestations/@ayme-dev/ayme@0.2.1-next.5":
        provenanceOf("c0ffee"),
    },
  });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(tarballNames(result), ["ayme-dev-ayme", "ayme-dev-cli"]);
});

test("fails and publishes nothing when the provenance cannot be read", async (t) => {
  const result = await run(t, NEXT, {
    tag: "next",
    commit: "c0ffee",
    answers: {
      ...nextTagAt("0.2.1-next.5"),
      "-/npm/v1/attestations/@ayme-dev/ayme@0.2.1-next.5": 500,
    },
  });
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /answered 500 for the provenance/);
  assert.deepEqual(result.published, []);
});

test("publishes when the dist-tag names an earlier build of another commit", async (t) => {
  const result = await run(t, NEXT, {
    tag: "next",
    commit: "c0ffee",
    answers: {
      ...nextTagAt("0.2.1-next.5"),
      "-/npm/v1/attestations/@ayme-dev/ayme@0.2.1-next.5":
        provenanceOf("decade"),
    },
  });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(tarballNames(result), ["ayme-dev-ayme", "ayme-dev-cli"]);
});

test("skips versions the registry already has and publishes the others", async (t) => {
  const result = await run(t, RELEASE, {
    answers: {
      "@ayme-dev/ayme/0.2.0": 200,
      "@ayme-dev/mcp/0.2.0": 200,
    },
  });
  assert.equal(result.code, 0, result.stderr);
  const names = tarballNames(result);
  assert.equal(names.length, RELEASE.length - 2);
  assert.ok(!names.includes("ayme-dev-ayme"));
  assert.ok(!names.includes("ayme-dev-mcp"));
  assert.match(result.stdout, /Skipping @ayme-dev\/ayme@0\.2\.0/);
});

test("succeeds without publishing when the registry has every version", async (t) => {
  const answers = Object.fromEntries(
    RELEASE.map(({ name, version }) => [`${name}/${version}`, 200])
  );
  const result = await run(t, RELEASE, { answers });
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(result.published, []);
});

test("fails on any other registry answer and publishes nothing further", async (t) => {
  const result = await run(t, RELEASE, {
    answers: { "@ayme-dev/cli/0.2.0": 500 },
  });
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /answered 500 for @ayme-dev\/cli@0\.2\.0/);
  assert.deepEqual(tarballNames(result), ["ayme-dev-ayme"]);
});

test("fails when a publish fails and stops there", async (t) => {
  const result = await run(t, RELEASE, { npmFails: "ayme-dev-cli.tgz" });
  assert.notEqual(result.code, 0);
  assert.deepEqual(tarballNames(result), ["ayme-dev-ayme", "ayme-dev-cli"]);
});

test("refuses tarballs at another version before publishing anything", async (t) => {
  const result = await run(t, RELEASE, { version: "0.3.0" });
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /Expected every tarball at 0\.3\.0/);
  assert.deepEqual(result.published, []);
});

test("refuses one package left at another version", async (t) => {
  const stale = { name: "@ayme-dev/mcp", version: "0.1.0" };
  const result = await run(t, [...RELEASE.slice(0, -1), stale], {
    version: "0.2.0",
  });
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, /@ayme-dev\/mcp@0\.1\.0/);
  assert.deepEqual(result.published, []);
});
