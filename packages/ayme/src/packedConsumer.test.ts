/**
 * Packed-consumer regression for the publishable ayme packages.
 *
 * Each package is built into an isolated staging directory, so the shared
 * workspace `dist` that parallel tests read is never mutated, and is packed
 * with the real `pnpm pack`, so consumers get pnpm's own `workspace:`
 * publication conversion. The tests then check that:
 *
 * 1. Packed manifests carry no `workspace:`, `link:` or `file:` specifiers,
 *    and internal `@ayme-dev/*` dependencies pin the sibling's version.
 * 2. Packed files contain no absolute local paths.
 * 3. A clean consumer installs all packages together and imports every
 *    declared export subpath.
 * 4. The packed @ayme-dev/ayme does not expose private workspace packages.
 * 5. Consumers type-check with and without Playwright, and the packed
 *    compiler compiles a Page Object Model against each Playwright.
 * 6. The packed `@ayme-dev/cli` carries the recorder engine and window
 *    and nothing of Playwright, and a clean project that installs it
 *    records a flow once and lists its Page Objects in a Session.
 * 7. A clean project that installs only the packed `@ayme-dev/mcp` gets
 *    the CLI's `ayme` command.
 * 8. Every complete TypeScript or JavaScript block of the consumer guide
 *    type-checks against the packed packages.
 *
 * With `AYME_PACKED_DIR` set, the tarballs are packed into that empty
 * directory and kept, so the release workflow publishes exactly the
 * artefacts these tests checked. A private package in the list is held
 * back: it is packed and checked here, but its tarball goes elsewhere, so
 * that nothing publishes it until its manifest stops being private.
 *
 * `AYME_PACKED_ONLY=cli` (names, comma-separated) packs only those packages,
 * for running one test with `-t`; the tests that look at every package then
 * fail.
 */
import { execFile, execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import { createServer as createHttpServer } from "node:http";
import { createServer as createNetServer, type AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, it } from "vitest";

// @boundaries-ignore The supported Playwright range is repo-wide data (playwright-range.json).
import playwrightRange from "../../../playwright-range.json";
// @boundaries-ignore The recorder's range is data the browser package states once (playwright-range.json); the packed CLI declares the same range.
import recorderRange from "../../browser/playwright-range.json";

const aymeRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const packagesRoot = path.dirname(aymeRoot);
const repoRoot = path.dirname(packagesRoot);

// The supported @playwright/test range, from the repo root's
// playwright-range.json: the types floor and the last supported minor, each
// installed at its first release.
const { typesFloor, lastSupported } = playwrightRange;
const minorOf = (version: string) => Number(version.split(".")[1]);
const playwrightPeerRange = `>=${typesFloor} <1.${minorOf(lastSupported) + 1}`;
const floorPlaywright = `${typesFloor}.0`;
const lastPlaywright = `${lastSupported}.0`;

// Every package that is packed and checked: the ones that are not private,
// which are published, and the private ones listed here, which are held back
// (docs/releasing.md).
const PACKED_PACKAGES = ["ayme", "cli", "mcp", "inspector", "webmcp"];

const PRIVATE_PACKAGES = ["@ayme-dev/playwright-lite", "@ayme-dev/core"];

const SHARED_KEYWORDS = [
  "ai-agent",
  "coding-agent",
  "mcp",
  "webmcp",
  "browser-automation",
  "playwright",
  "page-object-model",
  "testing",
  "e2e",
];

const DEPENDENCY_SECTIONS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;

type Manifest = {
  name: string;
  version: string;
  bin?: Record<string, string>;
  private?: boolean;
  description?: string;
  keywords?: string[];
  homepage?: string;
  repository?: Record<string, string>;
  exports?: Record<string, unknown>;
} & Partial<
  Record<(typeof DEPENDENCY_SECTIONS)[number], Record<string, string>>
>;

function execFailure(error: unknown) {
  const failure = error as Error & { stdout?: string; stderr?: string };
  return new Error(
    `${failure.message}\n${failure.stdout ?? ""}\n${failure.stderr ?? ""}`,
    { cause: error }
  );
}

function exec(file: string, args: string[], cwd: string) {
  try {
    return execFileSync(file, args, {
      cwd,
      encoding: "utf-8",
      stdio: "pipe",
      env: { ...process.env, NODE_PATH: "" },
    });
  } catch (error) {
    throw execFailure(error);
  }
}

/** `exec` that leaves the event loop free, so concurrent tests overlap. */
async function execAsync(file: string, args: string[], cwd: string) {
  try {
    const { stdout } = await promisify(execFile)(file, args, {
      cwd,
      encoding: "utf-8",
      env: { ...process.env, NODE_PATH: "" },
    });
    return stdout;
  } catch (error) {
    throw execFailure(error);
  }
}

function readManifest(dir: string): Manifest {
  return JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
}

/** Whether a workspace package is held back: built and checked here, but
 * private, so that its tarball is not among those the release publishes. */
const isHeldBack = (dir: string) =>
  readManifest(path.join(packagesRoot, dir)).private === true;

/** Directories of the workspace packages that are not private. */
function publishableDirs() {
  return fs
    .readdirSync(packagesRoot)
    .filter(
      (dir) =>
        fs.existsSync(path.join(packagesRoot, dir, "package.json")) &&
        !readManifest(path.join(packagesRoot, dir)).private
    );
}

/** The directory the tarballs are packed into; kept when set by the caller. */
function tarballsDir() {
  const retained = process.env.AYME_PACKED_DIR;
  if (!retained) return path.join(tmp, "tarballs");
  const dir = path.resolve(retained);
  fs.mkdirSync(dir, { recursive: true });
  if (fs.readdirSync(dir).length > 0)
    throw new Error(`AYME_PACKED_DIR must be empty: ${dir}`);
  return dir;
}

function workspaceVersions() {
  const versions = new Map<string, string>();
  for (const dir of fs.readdirSync(packagesRoot)) {
    if (!fs.existsSync(path.join(packagesRoot, dir, "package.json"))) continue;
    const { name, version } = readManifest(path.join(packagesRoot, dir));
    versions.set(name, version);
  }
  return versions;
}

function localPathPatterns() {
  const escape = (value: string) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tmp = os.tmpdir();
  return [
    ...[...new Set([repoRoot, tmp, fs.realpathSync(tmp)])].map(
      (value) => new RegExp(`${escape(value)}(?![\\w.-])`)
    ),
    /\/Users\//,
    /\/home\//,
    // A drive letter must not follow an identifier character, so URL
    // protocols such as `file:` pass.
    /(?<![\w$])[A-Za-z]:\\{1,2}[\w .-]+\\/,
    // A forward-slash drive path must start a string or word, so object keys
    // such as `{a:/re/}` pass.
    /(?<=^|["'`\s])[A-Za-z]:\/[^\s/"'`]+\//m,
  ];
}

/**
 * Reports publication leaks in an extracted package: non-registry
 * dependency specifiers, internal dependencies that do not pin the sibling's
 * version, and absolute local paths in any packed file.
 */
function findPublicationLeaks(
  packageDir: string,
  versions: Map<string, string>
): string[] {
  const leaks: string[] = [];
  const manifest = readManifest(packageDir);
  for (const section of DEPENDENCY_SECTIONS) {
    for (const [name, specifier] of Object.entries(manifest[section] ?? {})) {
      const sibling = versions.get(name);
      if (/^(workspace|link|file):/.test(specifier))
        leaks.push(`${section}.${name}: ${specifier}`);
      else if (sibling !== undefined && specifier !== sibling)
        leaks.push(
          `${section}.${name}: ${specifier} is not the sibling version ${sibling}`
        );
    }
  }
  const patterns = localPathPatterns();
  for (const entry of fs.readdirSync(packageDir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    // `C:\fakepath\` is the path every browser shows for a chosen file: the
    // recorder reads it in a page. It names no folder of the machine.
    const contents = fs
      .readFileSync(file, "utf8")
      .replace(/C:\\{1,2}fakepath\\{1,2}/g, "");
    for (const pattern of patterns) {
      const match = pattern.exec(contents);
      if (match)
        leaks.push(
          `${path.relative(packageDir, file)}: local path ${match[0]}`
        );
    }
  }
  return leaks;
}

let tmp = "";
const packed: Record<string, { tarball: string; dir: string }> = {};

beforeAll(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ayme-packed-"));
  const tarballs = tarballsDir();
  fs.mkdirSync(path.join(tmp, "held-back"));
  const only = process.env.AYME_PACKED_ONLY?.split(",");
  for (const name of PACKED_PACKAGES.filter(
    (name) => !only || only.includes(name)
  )) {
    const root = path.join(packagesRoot, name);
    const staging = path.join(tmp, "staging", name);
    fs.mkdirSync(staging, { recursive: true });
    for (const file of ["package.json", "README.md", "LICENSE"])
      fs.copyFileSync(path.join(root, file), path.join(staging, file));
    // Published files other than the build.
    const { files = [] } = readManifest(root) as { files?: string[] };
    for (const entry of files.filter((entry) => entry !== "dist"))
      fs.cpSync(path.join(root, entry), path.join(staging, entry), {
        recursive: true,
      });
    // pnpm pack reads the versions for `workspace:` from linked siblings.
    fs.symlinkSync(
      path.join(root, "node_modules"),
      path.join(staging, "node_modules"),
      "junction"
    );
    exec(
      "pnpm",
      ["exec", "tsdown", "--out-dir", path.join(staging, "dist")],
      root
    );
    const { filename } = JSON.parse(
      exec(
        "pnpm",
        [
          "pack",
          "--json",
          "--pack-destination",
          // A held-back package is checked, never published.
          isHeldBack(name) ? path.join(tmp, "held-back") : tarballs,
        ],
        staging
      )
    ) as { filename: string };
    const extracted = path.join(tmp, "extracted", name);
    fs.mkdirSync(extracted, { recursive: true });
    exec("tar", ["xzf", filename, "-C", extracted], tmp);
    packed[readManifest(root).name] = {
      tarball: filename,
      dir: path.join(extracted, "package"),
    };
  }
}, 240_000);

afterAll(() => {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
}, 60_000);

/** Consumer dependencies and overrides that resolve to the packed tarballs. */
function tarballDependencies(names: string[]) {
  const tarballs = Object.fromEntries(
    names.map((name) => [name, `file:${packed[name]!.tarball}`])
  );
  const workspaceYaml = `overrides:\n${Object.entries(tarballs)
    .map(([name, tarball]) => `  '${name}': '${tarball}'`)
    .join("\n")}\n`;
  return { tarballs, workspaceYaml };
}

it("every publishable package is packed, all with one shared version", () => {
  expect(PACKED_PACKAGES.filter((dir) => !isHeldBack(dir)).sort()).toEqual(
    publishableDirs().sort()
  );
  const versions = Object.values(packed).map(
    ({ dir }) => readManifest(dir).version
  );
  expect(versions).toHaveLength(PACKED_PACKAGES.length);
  expect(new Set(versions).size).toBe(1);
});

it("packed manifests name this repository, as npm provenance requires", () => {
  for (const name of PACKED_PACKAGES)
    expect(readManifest(packed[`@ayme-dev/${name}`]!.dir).repository).toEqual({
      type: "git",
      url: "git+https://github.com/ayme-labs/ayme.git",
      directory: `packages/${name}`,
    });
});

it("packed manifests carry the keywords, homepage and description npm shows", () => {
  for (const name of PACKED_PACKAGES) {
    const { description, homepage, keywords } = readManifest(
      packed[`@ayme-dev/${name}`]!.dir
    );
    // The recorder serves no MCP and no WebMCP, so it would mislead searches
    // for them.
    const expected =
      name === "cli"
        ? SHARED_KEYWORDS.filter((k) => k !== "mcp" && k !== "webmcp")
        : SHARED_KEYWORDS;
    expect(keywords, name).toEqual(expect.arrayContaining(expected));
    if (name === "cli")
      for (const k of ["mcp", "webmcp"])
        expect(keywords, name).not.toContain(k);
    expect(homepage, name).toBe("https://ayme.dev");
    expect(description?.trim(), name).toBeTruthy();
  }
});

// The README rules live in the repository's docs check (`pnpm docs:check`),
// which reads each package's own README.md; npm must show that file as is.
it("packed READMEs are the ones the docs check approved", () => {
  for (const name of PACKED_PACKAGES)
    expect(
      fs.readFileSync(
        path.join(packed[`@ayme-dev/${name}`]!.dir, "README.md"),
        "utf8"
      ),
      name
    ).toBe(fs.readFileSync(path.join(packagesRoot, name, "README.md"), "utf8"));
});

it("packed packages contain no workspace references or local paths", () => {
  const versions = workspaceVersions();
  for (const [name, { dir }] of Object.entries(packed))
    expect(findPublicationLeaks(dir, versions), name).toEqual([]);
});

it("the leak check reports non-registry specifiers and local paths", () => {
  const fixture = path.join(tmp, "leaky");
  fs.mkdirSync(path.join(fixture, "dist"), { recursive: true });
  fs.writeFileSync(
    path.join(fixture, "package.json"),
    JSON.stringify({
      name: "@ayme-dev/leaky",
      version: "0.1.0",
      dependencies: { "@ayme-dev/ayme": "workspace:*", a: "link:../a" },
      devDependencies: { b: "file:../b" },
      peerDependencies: { "@ayme-dev/webmcp": "^0.0.1" },
    })
  );
  fs.writeFileSync(
    path.join(fixture, "dist", "index.mjs"),
    'const url = "file:///x"; const re = {a:/b/}; export const p = "/home/ci";\n' +
      'export const q = "D:/agent/_work/pkg";\n'
  );
  fs.writeFileSync(
    path.join(fixture, "dist", "fakepath.mjs"),
    'export const a = "C:\\\\fakepath\\\\"; export const b = `C:\\fakepath\\`;\n'
  );
  fs.writeFileSync(
    path.join(fixture, "dist", "win.mjs"),
    'export const p = "C:\\\\Users\\\\ci";\n'
  );
  const leaks = findPublicationLeaks(
    fixture,
    new Map([
      ["@ayme-dev/ayme", "0.1.0"],
      ["@ayme-dev/webmcp", "0.1.0"],
    ])
  );
  expect(leaks).toEqual([
    "dependencies.@ayme-dev/ayme: workspace:*",
    "dependencies.a: link:../a",
    "devDependencies.b: file:../b",
    "peerDependencies.@ayme-dev/webmcp: ^0.0.1 is not the sibling version 0.1.0",
    "dist/index.mjs: local path /home/",
    "dist/index.mjs: local path D:/agent/",
    expect.stringMatching(/^dist\/win\.mjs: local path C:/),
  ]);
});

it(
  "a clean consumer installs every packed package and imports every export",
  { timeout: 120_000 },
  () => {
    const consumer = path.join(tmp, "all-exports");
    fs.mkdirSync(consumer);
    const { tarballs, workspaceYaml } = tarballDependencies(
      Object.keys(packed)
    );
    fs.writeFileSync(
      path.join(consumer, "package.json"),
      JSON.stringify({
        name: "ayme-all-exports-consumer",
        private: true,
        type: "module",
        dependencies: {
          ...tarballs,
          // The compiler entry runs on the project's TypeScript.
          typescript: "6.0.3",
        },
      })
    );
    fs.writeFileSync(path.join(consumer, "pnpm-workspace.yaml"), workspaceYaml);
    exec("pnpm", ["install", "--ignore-scripts", "--no-lockfile"], consumer);
    const specifiers = Object.entries(packed).flatMap(([name, { dir }]) =>
      Object.entries(readManifest(dir).exports ?? {})
        // A manifest export is not a module, and neither is an export of
        // types only.
        .filter(
          ([subpath, target]) =>
            subpath !== "./package.json" &&
            !(
              typeof target === "object" &&
              Object.keys(target as object).every((key) => key === "types")
            )
        )
        .map(([subpath]) => path.posix.join(name, subpath))
    );
    // The filter above must keep module exports, or nothing here would import
    // them: the compiler, which a Session loads from the project, and the
    // public Playwright entry.
    expect(specifiers).toEqual(
      expect.arrayContaining([
        "@ayme-dev/ayme/compiler",
        "@ayme-dev/ayme/playwright",
      ])
    );
    fs.writeFileSync(
      path.join(consumer, "check.mjs"),
      `for (const specifier of ${JSON.stringify(specifiers)}) {
  const module = await import(specifier);
  if (Object.keys(module).length === 0) throw new Error(specifier + " exports nothing");
}
console.log("ok");
`
    );
    expect(exec(process.execPath, ["check.mjs"], consumer).trim()).toBe("ok");
  }
);

it("the Playwright peer is optional in ayme and required by the inspector", () => {
  // ayme's types name Playwright's, and the Inspector requires the peer, so
  // a project with the Inspector has them installed. No other package names
  // Playwright outside its test support, which is not published (ADR-0057).
  for (const name of ["ayme", "inspector", "webmcp"]) {
    const manifest = readManifest(path.join(packagesRoot, name));
    expect(manifest.peerDependencies?.["@playwright/test"], name).toBe(
      ["ayme", "inspector"].includes(name) ? playwrightPeerRange : undefined
    );
    expect(
      (
        manifest as {
          peerDependenciesMeta?: Record<string, { optional?: boolean }>;
        }
      ).peerDependenciesMeta?.["@playwright/test"]?.optional
    ).toBe(name === "ayme" ? true : undefined);
  }
});

it("no packed package carries test support (ADR-0057)", () => {
  for (const [name, { dir }] of Object.entries(packed)) {
    const manifest = readManifest(dir) as Manifest & {
      exports?: Record<string, unknown>;
    };
    expect(Object.keys(manifest.exports ?? {}), name).not.toContain(
      "./testing"
    );
    expect(
      filesOf(dir).filter((file) =>
        /testing|test-utils|testSupport/.test(file)
      ),
      name
    ).toEqual([]);
  }
});

it("a package with test support publishes its exports without the testing entry", () => {
  // pnpm replaces `exports` whole with `publishConfig.exports` when it
  // packs, so the manifest states the map twice: the two must agree.
  type Exports = Record<string, unknown>;
  const withTestSupport = PACKED_PACKAGES.map(
    (name) =>
      readManifest(path.join(packagesRoot, name)) as Manifest & {
        exports?: Exports;
        publishConfig?: { exports?: Exports };
      }
  ).filter((manifest) => manifest.exports?.["./testing"]);
  expect(withTestSupport).not.toHaveLength(0);
  for (const { name, exports, publishConfig } of withTestSupport) {
    const published = Object.fromEntries(
      Object.entries(exports!).filter(([entry]) => entry !== "./testing")
    );
    expect(publishConfig?.exports, name).toEqual(published);
    expect(
      (readManifest(packed[name]!.dir) as { exports?: Exports }).exports,
      name
    ).toEqual(published);
  }
});

// The weekly Playwright canary adds the version it checks, installed outside
// the peer range; see .github/workflows/playwright-canary.yml.
const canaryPlaywright = process.env.AYME_CANARY_PLAYWRIGHT || undefined;

// Each consumer installs from scratch, so they run concurrently.
for (const version of new Set([
  undefined,
  floorPlaywright,
  lastPlaywright,
  canaryPlaywright,
]))
  it.concurrent(
    `packed packages support consumer Playwright types and compile a Page Object Model ${
      version ? `with Playwright ${version}` : "without Playwright"
    }`,
    { timeout: 150_000 },
    async () => {
      const canary = version !== undefined && version === canaryPlaywright;
      const { tarballs, workspaceYaml } = tarballDependencies([
        "@ayme-dev/ayme",
        "@ayme-dev/inspector",
        "@ayme-dev/webmcp",
      ]);
      const consumer = path.join(tmp, version ?? "without-playwright");
      fs.mkdirSync(consumer);
      fs.writeFileSync(
        path.join(consumer, "package.json"),
        JSON.stringify({
          name: "ayme-peer-consumer",
          private: true,
          type: "module",
          dependencies: tarballs,
          devDependencies: {
            // Playwright 1.29 uses namespace syntax removed in TypeScript 6.
            typescript: version === floorPlaywright ? "5.9.3" : "6.0.3",
            "@types/node": "24.13.3",
            ...(version ? { "@playwright/test": version } : {}),
          },
        })
      );
      fs.writeFileSync(
        path.join(consumer, "pnpm-workspace.yaml"),
        workspaceYaml
      );
      await execAsync(
        "pnpm",
        [
          "install",
          "--ignore-scripts",
          "--no-lockfile",
          ...(canary ? [] : ["--strict-peer-dependencies"]),
        ],
        consumer
      );
      fs.writeFileSync(
        path.join(consumer, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            strict: true,
            experimentalDecorators: true,
            skipLibCheck: false,
            noEmit: true,
            target: "ES2022",
            module: "NodeNext",
            moduleResolution: "NodeNext",
            types: ["node"],
          },
          files: ["consumer.ts"],
        })
      );
      fs.writeFileSync(
        path.join(consumer, "consumer.ts"),
        `
import { ayme } from '@ayme-dev/ayme';
import { mountInspector } from '@ayme-dev/inspector';
void [ayme, mountInspector];
@ayme({ description: 'A described page.' })
class DescribedPom {
  @ayme.action
  open() {}
}
@ayme
class BarePom {
  @ayme.action({ description: 'Close the page.' })
  close() {}
}
void [DescribedPom, BarePom];
${
  version
    ? `
import type { Page, Locator } from '@playwright/test';
import { createAyme, type ActionResult, type PageObjectToolAnswer } from '@ayme-dev/ayme';
import type { PageObjectConstructor } from '@ayme-dev/ayme/internal';
@ayme
class Pom {
  constructor(private readonly page: Page) {}
  @ayme.child
  get input(): Locator { return this.page.getByRole('textbox', { name: 'Name' }); }
  // Not declared, so no Page Object Child.
  get helper(): Locator { return this.page.getByRole('status'); }
  @ayme.action({ description: 'Fill and submit the input.' })
  async act(value: string) {
    await this.input.fill(value, { timeout: 10 });
    await this.input.press('Enter');
    const items: Locator[] = await this.input.all();
    await items[0]?.waitFor({ state: 'hidden', timeout: 10 });
  }
}
@ayme({ root: (self: ItemPom) => self.root })
class ItemPom {
  constructor(readonly root: Locator) {}
}
@ayme
class ChildrenPom {
  constructor(readonly page: Page) {}
  @ayme.child
  get heading(): Locator { return this.page.getByRole('heading'); }
  @ayme.collection
  get rows(): Locator { return this.page.getByRole('row'); }
  @ayme.child({ description: 'The first item.' })
  get first(): ItemPom { return new ItemPom(this.page.getByRole('listitem').first()); }
  @ayme.collection({ description: 'Every cell.' })
  get cells(): Locator { return this.page.getByRole('cell'); }
  @ayme.collection({ description: 'The items.' })
  async items(): Promise<ItemPom[]> {
    return (await this.page.getByRole('listitem').all()).map((item) => new ItemPom(item));
  }
}
void ChildrenPom;
const ctor: PageObjectConstructor<Pom> = Pom;
const session = createAyme();
const registered: Pom = session.pom.register(ctor);
// A Page Object Tool resolves with its answer, page_objects with its text.
const acted: Promise<PageObjectToolAnswer> = session.tools.run('Pom.act', { value: 'Ada' });
const listed: Promise<string> = session.tools.run('page_objects', {});
// A name known only as a string may be page_objects, so it resolves with either.
const named: string = 'Pom.act';
const either: Promise<string | PageObjectToolAnswer> = session.tools.run(named, {});
// @ts-expect-error a name known only as a string may name page_objects
const narrowed: Promise<PageObjectToolAnswer> = session.tools.run(named, {});
const answer: ActionResult = { settled: true, result: 'done' };
void [registered, acted, listed, either, narrowed, answer];
`
    : ""
}
`
      );
      await execAsync("pnpm", ["exec", "tsc", "--pretty", "false"], consumer);
      fs.writeFileSync(
        path.join(consumer, "check.mjs"),
        `
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPomCompiler } from '@ayme-dev/ayme/compiler';
${
  version
    ? `
const sourcePath = resolve('consumer.ts');
const compiled = createPomCompiler().compile(sourcePath, readFileSync(sourcePath, 'utf8'), { emit: 'ts' });
assert.ok(compiled, 'Decorated POM must produce registration metadata');
const registration = compiled.code.split('\\n').find(line => line.startsWith('registerCompiledPom(Pom, '));
assert.ok(registration, 'Compiled POM must register its compiled manifest');
const manifest = JSON.parse(registration.slice('registerCompiledPom(Pom, '.length, -2));
assert.deepEqual(manifest.members, [{ memberName: 'input', kind: 'locator', access: 'getter', collection: false }]);
assert.deepEqual(manifest.tools, [{
  methodName: 'act',
  toolName: 'Pom.act',
  description: 'Fill and submit the input.',
  parameters: [{ name: 'value', optional: false, schema: { type: 'string' } }],
}]);
`
    : `
assert.equal(typeof createPomCompiler, 'function');
assert.throws(() => createRequire(import.meta.url).resolve('@playwright/test/package.json'), /Cannot find module/);
`
}
`
      );
      await execAsync(process.execPath, ["check.mjs"], consumer);
    }
  );

// The guide blocks that stand on their own: they import something, and nothing
// from the reader's own project.
function completeGuideBlocks(ts: {
  preProcessFile(
    code: string,
    readImportFiles: boolean,
    detectJavaScriptImports: boolean
  ): { importedFiles: { fileName: string }[] };
}) {
  const guide = path.join(repoRoot, "docs/guide");
  const blocks: { page: string; line: number; lang: string; code: string }[] =
    [];
  for (const page of fs.readdirSync(guide, {
    recursive: true,
    encoding: "utf8",
  })) {
    if (!page.endsWith(".md")) continue;
    const markdown = fs.readFileSync(path.join(guide, page), "utf8");
    // A whole fence at a time, so a block shown inside a longer fence is not one.
    for (const match of markdown.matchAll(
      /^([ \t]*)(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)^[ \t]*\2[`~]*[ \t]*$/gm
    )) {
      const [, indent, , info, body] = match as unknown as string[];
      const lang = info!.trim().split(/[\s{]/)[0]!;
      if (!["ts", "tsx", "js"].includes(lang)) continue;
      const code = body!.replace(new RegExp(`^${indent}`, "gm"), "");
      const imports = ts
        .preProcessFile(code, true, true)
        .importedFiles.map(({ fileName }) => fileName);
      if (imports.length === 0 || imports.some((s) => /^(\.|#|@\/)/.test(s)))
        continue;
      const line = markdown.slice(0, match.index).split("\n").length;
      blocks.push({ page, line, lang, code });
    }
  }
  return blocks;
}

it(
  "the consumer guide's complete code blocks type-check against the packed packages",
  { timeout: 240_000 },
  () => {
    const consumer = path.join(tmp, "guide-consumer");
    fs.mkdirSync(consumer);
    const { tarballs, workspaceYaml } = tarballDependencies(
      Object.keys(packed)
    );
    fs.writeFileSync(
      path.join(consumer, "package.json"),
      JSON.stringify({
        name: "ayme-guide-consumer",
        private: true,
        type: "module",
        dependencies: {
          ...tarballs,
          "@playwright/test": lastPlaywright,
          "@types/node": "24.13.3",
          typescript: "6.0.3",
        },
      })
    );
    fs.writeFileSync(path.join(consumer, "pnpm-workspace.yaml"), workspaceYaml);
    exec("pnpm", ["install", "--ignore-scripts", "--no-lockfile"], consumer);

    // Each block's path names its page and line, so tsc's errors do too.
    // The consumer's TypeScript finds each block's imports, dynamic ones too.
    const files = completeGuideBlocks(
      createRequire(path.join(consumer, "package.json"))("typescript")
    ).map(({ page, line, lang, code }) => {
      const file = `docs/guide/${page}/line-${line}.${lang}`;
      fs.mkdirSync(path.dirname(path.join(consumer, file)), {
        recursive: true,
      });
      fs.writeFileSync(path.join(consumer, file), code);
      return file;
    });
    expect(files).not.toHaveLength(0);
    fs.writeFileSync(
      path.join(consumer, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          // A block with only a dynamic import is still a module of its own.
          moduleDetection: "force",
          experimentalDecorators: true,
          // The tests above check the published declarations.
          skipLibCheck: true,
          noEmit: true,
          allowJs: true,
          checkJs: true,
          target: "ES2022",
          lib: ["ES2022", "DOM", "DOM.Iterable"],
          module: "preserve",
          moduleResolution: "bundler",
          types: ["node"],
        },
        files,
      })
    );
    exec("pnpm", ["exec", "tsc", "--pretty", "false"], consumer);
  }
);

it(
  "packed @ayme-dev/ayme contains no private workspace leaks and is importable",
  { timeout: 60_000 },
  () => {
    const packageDir = packed["@ayme-dev/ayme"]!.dir;
    const packedPkg = readManifest(packageDir);
    const distDir = path.join(packageDir, "dist");
    const notices = fs.readFileSync(
      path.join(distDir, "THIRD_PARTY_NOTICES.txt"),
      "utf8"
    );
    expect(notices).toBe(
      fs.readFileSync(path.join(aymeRoot, "THIRD_PARTY_NOTICES.txt"), "utf8")
    );
    expect(notices).toContain("Apache License");
    expect(notices).toContain("Version 2.0, January 2004");
    expect(notices).toContain("Microsoft");

    // ── Assert: manifest has no private deps ────────────────────────
    const exposed: string[] = [];
    for (const section of [
      "dependencies",
      "optionalDependencies",
      "peerDependencies",
    ] as const) {
      for (const name of Object.keys(packedPkg[section] ?? {})) {
        if (PRIVATE_PACKAGES.includes(name)) {
          exposed.push(`${section}: ${name}`);
        }
      }
    }
    expect(exposed, "private packages leaked into packed manifest").toEqual([]);

    // ── Assert: dist artifacts contain no private package references ──
    const textualFiles = fs
      .readdirSync(distDir, { recursive: true, withFileTypes: true })
      .filter(
        (entry) =>
          entry.isFile() &&
          (entry.name.endsWith(".mjs") || entry.name.endsWith(".d.mts"))
      )
      .map((entry) =>
        path.relative(distDir, path.join(entry.parentPath, entry.name))
      );
    const hits: string[] = [];
    for (const relPath of textualFiles) {
      const contents = fs.readFileSync(path.join(distDir, relPath), "utf-8");
      for (const pkg of PRIVATE_PACKAGES) {
        if (contents.includes(pkg)) {
          hits.push(`${relPath}: ${pkg}`);
        }
      }
    }
    expect(hits, "private package references in dist artifacts").toEqual([]);

    // ── Assert: consumer can install and import ─────────────────────
    const consumerDir = path.join(tmp, "webmcp-consumer");
    fs.mkdirSync(consumerDir, { recursive: true });
    fs.writeFileSync(
      path.join(consumerDir, "package.json"),
      JSON.stringify({
        name: "consumer",
        type: "module",
        version: "0.0.0",
        dependencies: tarballDependencies([
          "@ayme-dev/ayme",
          "@ayme-dev/webmcp",
        ]).tarballs,
      })
    );
    exec("pnpm", ["install", "--ignore-scripts", "--no-lockfile"], consumerDir);

    const checkFile = path.join(consumerDir, "check.mjs");
    fs.writeFileSync(
      checkFile,
      [
        'const main = await import("@ayme-dev/ayme");',
        'const internal = await import("@ayme-dev/ayme/internal");',
        'if (typeof main.ayme !== "function" || typeof main.ayme.action !== "function" || typeof main.ayme.child !== "function" || typeof main.ayme.collection !== "function") throw new Error("missing the ayme decorators");',
        'if ("default" in main || "getPageState" in main.ayme) throw new Error("the helper object must not be on the main entry");',
        'if (typeof main.createPage !== "function") throw new Error("missing createPage");',
        'if (typeof main.createAyme !== "function") throw new Error("missing createAyme");',
        'if ("createAyme" in internal) throw new Error("createAyme must not be on /internal");',
        'const webmcp = await import("@ayme-dev/webmcp");',
        'if (JSON.stringify(Object.keys(webmcp)) !== JSON.stringify(["startWebMcpPublication"])) throw new Error("unexpected @ayme-dev/webmcp exports: " + Object.keys(webmcp));',
        'const testing = await import("@ayme-dev/webmcp/testing").catch((error) => error.code);',
        'if (testing !== "ERR_PACKAGE_PATH_NOT_EXPORTED") throw new Error("test support must not be published: " + testing);',
        'if ([main, internal, webmcp].some((entry) => "recordPublishedTools" in entry)) throw new Error("the recording driver is test support, which is not published");',
        'console.log("ok");',
      ].join("\n")
    );

    const result = exec(process.execPath, [checkFile], consumerDir);
    expect(result.trim()).toBe("ok");
  }
);

it.skipIf(!process.env.AYME_PACKED_DIR)(
  "the tarballs kept for the release are those of packages that are not private",
  () => {
    const kept = fs
      .readdirSync(path.resolve(process.env.AYME_PACKED_DIR!))
      .filter((file) => file.endsWith(".tgz"));
    expect(kept.length).toBeGreaterThan(0);
    for (const file of kept)
      expect(
        JSON.parse(
          exec(
            "tar",
            ["-xzOf", file, "package/package.json"],
            path.resolve(process.env.AYME_PACKED_DIR!)
          )
        ).private,
        file
      ).not.toBe(true);
  }
);

/** Every file of an extracted package, relative to it, sorted. */
function filesOf(dir: string) {
  return fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path
        .relative(dir, path.join(entry.parentPath, entry.name))
        .split(path.sep)
        .join("/")
    )
    .sort();
}

const CLI = "@ayme-dev/cli";

/** The names of the tools the MCP server `command` with `args` lists over
 * stdio, as an Agent App asks for them; the server ends with its input. */
async function mcpTools(
  command: string,
  args: readonly string[],
  options: { cwd: string; env: NodeJS.ProcessEnv }
): Promise<string[]> {
  const server = spawn(command, args, { ...options, stdio: "pipe" });
  const send = (message: object) =>
    server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  let read = "";
  const answer = (id: number) =>
    new Promise<{ result?: { tools?: { name: string }[] } }>(
      (resolve, reject) => {
        const look = () => {
          const line = read
            .split("\n")
            .find((candidate) => candidate.includes(`"id":${id}`));
          if (line) resolve(JSON.parse(line));
        };
        server.stdout.on("data", (chunk: Buffer) => {
          read += chunk;
          look();
        });
        server.once("close", () =>
          reject(new Error(`ayme mcp ended: ${read}`))
        );
        look();
      }
    );
  try {
    send({
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "packed-consumer", version: "0.0.0" },
      },
    });
    await answer(1);
    send({ method: "notifications/initialized" });
    send({ id: 2, method: "tools/list", params: {} });
    const { result } = await answer(2);
    return (result?.tools ?? []).map(({ name }) => name);
  } finally {
    server.stdin.end();
    server.kill();
  }
}

it("the packed CLI carries its engine, its window, its toolbar, its Inspector and their notices, and declares Playwright as the project's own", () => {
  const { dir } = packed[CLI]!;
  const manifest = readManifest(dir) as ReturnType<typeof readManifest> & {
    bin?: Record<string, string>;
    peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  };

  const files = filesOf(dir);
  const chunks = files.filter((file) => file.startsWith("dist/chunks/"));
  expect(chunks).toContainEqual(
    expect.stringMatching(/^dist\/chunks\/mcp-[\w-]+\.mjs$/)
  );
  for (const chunk of chunks) expect(chunk).toMatch(/\.mjs$/);
  expect(files.filter((file) => !chunks.includes(file))).toEqual([
    "LICENSE",
    "README.md",
    "dist/THIRD_PARTY_NOTICES.txt",
    "dist/TRADEMARKS.md",
    "dist/cli.mjs",
    "dist/inspector/THIRD_PARTY_NOTICES.txt",
    "dist/inspector/external.mjs",
    "dist/toolbar/toolbar.js",
    "dist/window/index.html",
    "dist/window/mark-small.svg",
    "dist/window/window.js",
    "package.json",
  ]);
  expect(manifest.bin).toEqual({ ayme: "./dist/cli.mjs" });
  // Only `ayme mcp` loads its MCP server.
  expect(fs.readFileSync(path.join(dir, "dist/cli.mjs"), "utf8")).not.toContain(
    "ayme_inspect"
  );
  // The engine and the window are inside the command: nothing to install
  // beside it but the Playwright the project has, and esbuild, which builds
  // the project's Page Objects for a Session and ships a binary per
  // platform, so it cannot be bundled.
  expect(manifest.dependencies).toEqual({
    esbuild: readManifest(path.join(packagesRoot, "cli")).dependencies!.esbuild,
  });
  expect(manifest.peerDependencies).toEqual({
    "@playwright/test": `>=${recorderRange.floor}`,
  });
  expect(manifest.peerDependenciesMeta?.["@playwright/test"]?.optional).toBe(
    true
  );
});

it("the packed CLI contains nothing of Playwright", () => {
  const { dir } = packed[CLI]!;
  const loadsPlaywright =
    /(?:\bfrom|\bimport\(|\brequire\()\s*["'](?:@playwright\/|playwright)/;

  for (const file of filesOf(dir)) {
    expect(file, file).not.toMatch(/playwright/i);
    if (file.endsWith(".mjs") || file.endsWith(".js"))
      expect(fs.readFileSync(path.join(dir, file), "utf8"), file).not.toMatch(
        loadsPlaywright
      );
  }
});

it("the packed CLI's notices name the third-party code bundled into it, with its licence", () => {
  const notices = fs.readFileSync(
    path.join(packed[CLI]!.dir, "dist/THIRD_PARTY_NOTICES.txt"),
    "utf8"
  );

  // The engine's and the window's third-party packages, which are inside the
  // command's file and the window's script.
  for (const name of [
    "effect",
    "zod",
    "yaml",
    "@trpc/server",
    "ws",
    "react",
    "react-dom",
    "lucide-react",
  ])
    expect(notices, name).toMatch(new RegExp(`^${name}@\\d`, "m"));
  expect(notices).toContain("Permission is hereby granted, free of charge");
  // The window's components, copied from shadcn/ui into the design system.
  expect(notices).toContain("Copyright (c) 2023 shadcn");
  // The Inspector's build, which the command serves to a Session's window.
  expect(notices).toContain(
    fs.readFileSync(
      path.join(packagesRoot, "inspector/THIRD_PARTY_NOTICES.txt"),
      "utf8"
    )
  );
});

it("the packed Inspector carries the notice that reserves the ayme name and logos", () => {
  expect(filesOf(packed["@ayme-dev/inspector"]!.dir)).toContain(
    "dist/TRADEMARKS.md"
  );
});

it("the packed Inspector carries the shadcn/ui MIT notice", () => {
  const notices = fs.readFileSync(
    path.join(
      packed["@ayme-dev/inspector"]!.dir,
      "dist/THIRD_PARTY_NOTICES.txt"
    ),
    "utf8"
  );

  expect(notices).toContain("Copyright (c) 2023 shadcn");
});

it(
  "a clean project installs the packed CLI, records one flow with ayme capture, lists its Page Objects in a Session, whose Inspector window it serves, and starts ayme mcp",
  { timeout: 150_000 },
  async () => {
    const project = path.join(tmp, "recorder-project");
    fs.mkdirSync(project);
    // The project's own Playwright, which the recorder and a Session use:
    // the CLI brings none. A Session runs the project's Page Objects with
    // the project's own @ayme-dev/ayme and TypeScript.
    fs.writeFileSync(
      path.join(project, "package.json"),
      JSON.stringify({
        name: "ayme-capture-consumer",
        private: true,
        devDependencies: {
          [CLI]: `file:${packed[CLI]!.tarball}`,
          "@ayme-dev/ayme": `file:${packed["@ayme-dev/ayme"]!.tarball}`,
          "@playwright/test": lastPlaywright,
          typescript: "6.0.3",
        },
      })
    );
    exec("pnpm", ["install", "--ignore-scripts", "--no-lockfile"], project);
    fs.mkdirSync(path.join(project, "ayme", "pom"), { recursive: true });
    fs.writeFileSync(
      path.join(project, "ayme", "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          strict: true,
          experimentalDecorators: true,
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          skipLibCheck: true,
        },
      })
    );
    fs.writeFileSync(
      path.join(project, "ayme", "pom", "ShopPage.ts"),
      `import { ayme } from "@ayme-dev/ayme";
import type { Page } from "@playwright/test";

@ayme
export class ShopPage {
  constructor(private readonly page: Page) {}

  @ayme.action({ description: "Add an item." })
  async addItem() {
    await this.page.getByRole("button", { name: "Add item" }).click();
  }
}
`
    );
    fs.writeFileSync(
      path.join(project, "ayme", "page-objects.ts"),
      `import { ShopPage } from "./pom/ShopPage";\n\nexport default [ShopPage];\n`
    );

    const app = createHttpServer((_request, response) => {
      response.setHeader("content-type", "text/html");
      response.end(
        "<!doctype html><title>Shop</title><button>Add item</button>"
      );
    });
    await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
    const pageUrl = `http://127.0.0.1:${(app.address() as AddressInfo).port}/`;
    // The test's own way into the recorder's browser, as a connection of
    // its own: the port is free until the browser binds it.
    const debugPort = await new Promise<number>((resolve) => {
      const probe = createNetServer().listen(0, "127.0.0.1", () => {
        const { port } = probe.address() as AddressInfo;
        probe.close(() => resolve(port));
      });
    });

    // The installed package's `ayme` command, as its manifest names it.
    const installed = path.join(project, "node_modules/@ayme-dev/cli");
    const ayme = (readManifest(installed) as { bin?: Record<string, string> })
      .bin?.ayme;
    expect(ayme).toBeDefined();
    const command = spawn(
      process.execPath,
      [path.join(installed, ayme!), "capture", pageUrl, "--headless"],
      {
        cwd: project,
        env: {
          ...process.env,
          NODE_PATH: "",
          AYME_RECORDER_DEBUG_PORT: String(debugPort),
        },
      }
    );
    // A command of the folder's Session, with a cache folder of the
    // project's own.
    const session = (...args: string[]) =>
      new Promise<{ code: number; stdout: string; stderr: string }>((resolve) =>
        execFile(
          process.execPath,
          [path.join(installed, ayme!), ...args],
          {
            cwd: project,
            env: {
              ...process.env,
              NODE_PATH: "",
              AYME_CACHE_DIR: path.join(project, ".cache"),
            },
          },
          (error, stdout, stderr) =>
            resolve({
              code: error ? Number(error.code ?? 1) : 0,
              stdout,
              stderr,
            })
        )
      );
    let opened: Awaited<ReturnType<typeof session>> | undefined;
    let stdout = "";
    let stderr = "";
    command.stdout.on("data", (chunk: Buffer) => (stdout += chunk));
    command.stderr.on("data", (chunk: Buffer) => (stderr += chunk));
    const exit = new Promise<number | null>((resolve) =>
      command.on("close", resolve)
    );
    const { chromium } = await import("playwright");
    try {
      await expect
        .poll(() => /Recorder UI: \S+\n/.test(stdout), { timeout: 30_000 })
        .toBe(true);
      const windowUrl = /Recorder UI: (\S+)/.exec(stdout)![1]!;
      // The address is printed as soon as the recorder has started, which
      // does not wait for the browser: it may not listen yet.
      let connection: Awaited<ReturnType<typeof chromium.connectOverCDP>>;
      await expect
        .poll(
          async () => {
            connection = await chromium
              .connectOverCDP(`http://127.0.0.1:${debugPort}`)
              .catch(() => undefined as never);
            return connection;
          },
          { timeout: 30_000 }
        )
        .toBeDefined();
      const browser = connection!;
      // The recorded page is the browser's one page at that address.
      const recorded = () =>
        browser
          .contexts()
          .flatMap((context) => context.pages())
          .find((candidate) => candidate.url() === pageUrl);
      await expect.poll(recorded, { timeout: 30_000 }).toBeDefined();
      const page = recorded()!;
      // The test opens the window itself, from the printed address, in a
      // context of its own. The engine also opens it in the browser it
      // launched, but without waiting for it: that page may not be there
      // yet, and the address works either way.
      const window = await (await browser.newContext()).newPage();
      await window.goto(windowUrl);

      // The in-page toolbar, which the packed command carries and puts in
      // the recorded page: its host element is in the page, its contents in
      // a closed shadow root.
      await expect
        .poll(() => page.locator("ayme-recorder-toolbar").count(), {
          timeout: 30_000,
        })
        .toBe(1);

      await window.getByRole("button", { name: "Record", exact: true }).click();
      // Stop is offered once the pages hold inputs back.
      await expect
        .poll(() =>
          window.getByRole("button", { name: "Stop", exact: true }).isEnabled()
        )
        .toBe(true);
      await page.getByRole("button", { name: "Add item" }).click();
      await expect
        .poll(() => window.getByRole("main").textContent())
        .toContain("Add item");
      await window.getByRole("button", { name: "Finish", exact: true }).click();

      expect(await exit, stderr).toBe(0);
      const saved = /Recording package: (.+package\.yaml)/.exec(stdout)?.[1];
      expect(saved, stdout).toBeDefined();
      const text = fs.readFileSync(saved!, "utf8");
      expect(text).toContain("type: click");
      expect(text).toContain('internal:role=button[name="Add item"i]');
      expect(fs.existsSync(path.join(path.dirname(saved!), "trace.zip"))).toBe(
        true
      );
      await browser.close().catch(() => {});

      // A Session builds the project's Page Objects with the esbuild the
      // CLI declares, and lists them.
      opened = await session("open", pageUrl);
      expect(opened, opened.stderr).toMatchObject({ code: 0 });
      expect(await session("page-objects")).toMatchObject({
        code: 0,
        stdout: expect.stringMatching(
          /^Tab t1: Shop \(.+\)\nShopPage\n[^]*This screen has 1 Page Object Tool: ayme -s=default tools lists it with its parameters\.\n$/
        ),
      });

      // The Session serves its Inspector window with the script the CLI
      // carries.
      const inspected = await session("inspect");
      expect(inspected, inspected.stderr).toMatchObject({ code: 0 });
      const address = /at (http:\/\/127\.0\.0\.1:\d+\/inspector)\./.exec(
        inspected.stdout
      )?.[1];
      expect(address, inspected.stdout).toBeDefined();
      const script = await fetch(new URL("/inspector/external.mjs", address));
      expect(script.status).toBe(200);
      expect(await script.text()).toBe(
        fs.readFileSync(
          path.join(installed, "dist/inspector/external.mjs"),
          "utf8"
        )
      );

      // `ayme mcp`, which the command loads apart, lists its one tool.
      expect(
        await mcpTools(process.execPath, [path.join(installed, ayme!), "mcp"], {
          cwd: project,
          env: { ...process.env, NODE_PATH: "" },
        })
      ).toEqual(["ayme_inspect"]);
    } catch (error) {
      // What the command printed is the first thing to look at.
      throw new Error(
        `${(error as Error).message}\n--- stdout ---\n${stdout}\n--- stderr ---\n${stderr}`,
        { cause: error }
      );
    } finally {
      command.kill();
      if (opened?.code === 0) await session("close");
      app.close();
    }
  }
);

it(
  "a clean project that installs only the packed @ayme-dev/mcp gets the CLI's ayme command: the same version, and an ayme mcp that lists ayme_inspect",
  { timeout: 120_000 },
  async () => {
    const MCP = "@ayme-dev/mcp";
    const project = path.join(tmp, "mcp-project");
    fs.mkdirSync(project);
    // The CLI comes as the package's own dependency, from its tarball.
    const { tarballs, workspaceYaml } = tarballDependencies([MCP, CLI]);
    fs.writeFileSync(
      path.join(project, "package.json"),
      JSON.stringify({
        name: "ayme-mcp-consumer",
        private: true,
        devDependencies: { [MCP]: tarballs[MCP] },
      })
    );
    fs.writeFileSync(path.join(project, "pnpm-workspace.yaml"), workspaceYaml);
    exec("pnpm", ["install", "--ignore-scripts", "--no-lockfile"], project);

    // The installed package's `ayme` command, as its manifest names it.
    const installed = path.join(project, "node_modules", MCP);
    const ayme = path.join(installed, readManifest(installed).bin!.ayme!);
    const options = { cwd: project, env: { ...process.env, NODE_PATH: "" } };

    expect(
      execFileSync(process.execPath, [ayme, "--version"], {
        ...options,
        encoding: "utf8",
      }).trim()
    ).toBe(readManifest(packed[CLI]!.dir).version);
    expect(await mcpTools(process.execPath, [ayme, "mcp"], options)).toEqual([
      "ayme_inspect",
    ]);
  }
);
