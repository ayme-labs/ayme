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
 * 5. Consumers type-check and load config with and without Playwright, and
 *    each quickstart's Page Object Model type-checks under create-vite's
 *    TypeScript template options.
 * 6. A Vite config type-checks the library declarations with only Vite
 *    installed beside the packages.
 * 7. An Angular consumer type-checks at Angular's and TypeScript's floor.
 * 8. React, Vue and Svelte consumers type-check the published declarations
 *    at each adapter's framework floor.
 * 9. A fresh Vite app from the React quickstart loads once on its first dev
 *    server start, without the optimizer finding a dependency late.
 * 10. A Next.js app configured as the build plugin reference shows compiles
 *     its Page Object Model with the packed Turbopack loader, and the
 *     production build runs it.
 *
 * 11. The packed `@ayme-dev/cli` carries the recorder engine and window
 *     and nothing of Playwright, and a clean project that installs it
 *     records a flow once and lists its Page Objects in a Session.
 * 12. A clean project that installs only the packed `@ayme-dev/mcp` gets
 *     the CLI's `ayme` command.
 * 13. Every complete TypeScript or JavaScript block of the consumer guide
 *     type-checks against the packed packages.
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
// playwright-range.json: the types floor, the config loader's floor and the
// last supported minor, each installed at its first release.
const { typesFloor, configLoaderFloor, lastSupported } = playwrightRange;
const minorOf = (version: string) => Number(version.split(".")[1]);
const playwrightPeerRange = `>=${typesFloor} <1.${minorOf(lastSupported) + 1}`;
const floorPlaywright = `${typesFloor}.0`;
const loaderFloorPlaywright = `${configLoaderFloor}.0`;
const lastPlaywright = `${lastSupported}.0`;
// Whether a consumer's Playwright can load a config through the build plugin.
const loadsConfig = (version: string) =>
  minorOf(version) >= minorOf(configLoaderFloor) &&
  minorOf(version) <= minorOf(lastSupported);

// Every package that is packed and checked: the ones that are not private,
// which are published, and the private ones listed here, which are held back
// (docs/releasing.md).
const PACKED_PACKAGES = [
  "ayme",
  "cli",
  "mcp",
  "inspector",
  "webmcp",
  "vue",
  "react",
  "angular",
  "svelte",
  "unplugin-ayme",
];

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
    // Published files other than the build, such as Angular's schematics.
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
      peerDependencies: { "@ayme-dev/vue": "^0.0.1" },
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
      ["@ayme-dev/vue", "0.1.0"],
    ])
  );
  expect(leaks).toEqual([
    "dependencies.@ayme-dev/ayme: workspace:*",
    "dependencies.a: link:../a",
    "devDependencies.b: file:../b",
    "peerDependencies.@ayme-dev/vue: ^0.0.1 is not the sibling version 0.1.0",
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
          react: "19.2.8",
          svelte: "5.57.1",
          vue: "3.5.42",
          "@angular/core": "22.2.1",
          rxjs: "7.8.2",
          // The compiler entry and the build plugin run on the project's
          // TypeScript.
          typescript: "6.0.3",
        },
      })
    );
    fs.writeFileSync(path.join(consumer, "pnpm-workspace.yaml"), workspaceYaml);
    exec("pnpm", ["install", "--ignore-scripts", "--no-lockfile"], consumer);
    const specifiers = Object.entries(packed).flatMap(([name, { dir }]) =>
      Object.entries(readManifest(dir).exports ?? {})
        // A manifest export, for tools like the Angular CLI, is not a module,
        // and neither is an export of types only.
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
    expect(specifiers).toEqual(
      expect.arrayContaining([
        "@ayme-dev/angular",
        "@ayme-dev/unplugin-ayme/vite",
        "@ayme-dev/unplugin-ayme/turbopack-loader",
        "@ayme-dev/unplugin-ayme/angular",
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
  for (const name of [
    "ayme",
    "vue",
    "react",
    "svelte",
    "angular",
    "inspector",
    "unplugin-ayme",
    "webmcp",
  ]) {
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
  loaderFloorPlaywright,
  lastPlaywright,
  canaryPlaywright,
]))
  it.concurrent(
    `packed packages support consumer Playwright types and conditional config loading ${
      version ? `with Playwright ${version}` : "without Playwright"
    }`,
    { timeout: 150_000 },
    async () => {
      const canary = version !== undefined && version === canaryPlaywright;
      const { tarballs, workspaceYaml } = tarballDependencies([
        "@ayme-dev/ayme",
        "@ayme-dev/vue",
        "@ayme-dev/svelte",
        "@ayme-dev/inspector",
        "@ayme-dev/unplugin-ayme",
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
            vue: "3.5.42",
            svelte: "5.57.1",
            vite: "8.0.0",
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
import { createAyme, type ActionResult } from '@ayme-dev/ayme';
import type { PageObjectConstructor } from '@ayme-dev/ayme/internal';
import { usePageObject } from '@ayme-dev/vue';
import { usePageObject as useSveltePageObject } from '@ayme-dev/svelte';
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
const instance: Pom = usePageObject(ctor);
const svelteInstance: Pom = useSveltePageObject(ctor);
const session = createAyme();
const registered: Pom = session.pom.register(ctor);
// A Page Object Tool resolves with its action's answer, typed unknown.
const acted: Promise<unknown> = session.tools.run('Pom.act', { value: 'Ada' });
const answer: ActionResult = { settled: true, result: 'done' };
void [instance, svelteInstance, registered, acted, answer];
`
    : ""
}
`
      );
      await execAsync("pnpm", ["exec", "tsc", "--pretty", "false"], consumer);
      if (version === lastPlaywright && !canary) {
        // Each quickstart's Page Object Model, under create-vite's TypeScript
        // template options, so an example only plain tsc accepts fails here.
        const quickstarts = path.join(repoRoot, "docs/guide/start");
        const models: string[] = [];
        fs.mkdirSync(path.join(consumer, "quickstart"));
        for (const page of fs.readdirSync(quickstarts)) {
          if (!page.startsWith("quickstart-")) continue;
          const model = /^```ts\n(\/\/ \S*\/pom\/[^\n]*\n[\s\S]*?)^```$/m.exec(
            fs.readFileSync(path.join(quickstarts, page), "utf8")
          );
          expect(
            model,
            `${page} has no Page Object Model block`
          ).not.toBeNull();
          const file = `quickstart/${path.basename(page, ".md")}.ts`;
          fs.writeFileSync(path.join(consumer, file), model![1]!);
          models.push(file);
        }
        fs.writeFileSync(
          path.join(consumer, "tsconfig.vite.json"),
          JSON.stringify({
            // create-vite's react-ts tsconfig.app.json, without jsx and types.
            compilerOptions: {
              target: "ES2022",
              useDefineForClassFields: true,
              lib: ["ES2022", "DOM", "DOM.Iterable"],
              module: "ESNext",
              skipLibCheck: true,
              moduleResolution: "bundler",
              allowImportingTsExtensions: true,
              verbatimModuleSyntax: true,
              moduleDetection: "force",
              noEmit: true,
              strict: true,
              noUnusedLocals: true,
              noUnusedParameters: true,
              erasableSyntaxOnly: true,
              noFallthroughCasesInSwitch: true,
              noUncheckedSideEffectImports: true,
              experimentalDecorators: true,
            },
            files: models,
          })
        );
        await execAsync(
          "pnpm",
          ["exec", "tsc", "-p", "tsconfig.vite.json", "--pretty", "false"],
          consumer
        );
      }
      fs.writeFileSync(
        path.join(consumer, "playwright.config.ts"),
        "export default { use: { testIdAttribute: 'data-config', actionTimeout: 17 } };\n"
      );
      fs.writeFileSync(
        path.join(consumer, "check.mjs"),
        `
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ayme } from '@ayme-dev/unplugin-ayme/vite';
const resolveSettings = async (playwright) =>
  ayme({ playwright }).config({ root: process.cwd() });
const defaults = await resolveSettings(undefined);
assert.equal(defaults.define.__AYME_PLAYWRIGHT_TEST_ID_ATTRIBUTE__, '"data-testid"');
const direct = await resolveSettings({ use: { testIdAttribute: 'data-direct', actionTimeout: 9 } });
assert.equal(direct.define.__AYME_PLAYWRIGHT_ACTION_TIMEOUT__, '9');
${
  version
    ? `
const sourcePath = resolve('consumer.ts');
// Vite calls the hook with a plugin context that carries the environment and the watch-file method.
const context = { environment: { config: { consumer: 'client' } }, addWatchFile() {} };
const transformed = await ayme({ include: true }).transform.handler.call(context, readFileSync(sourcePath, 'utf8'), sourcePath);
assert.ok(transformed, 'Decorated POM must produce registration metadata');
const registration = transformed.code.split('\\n').find(line => line.startsWith('registerCompiledPom(Pom, '));
assert.ok(registration, 'Transformed POM must register its compiled manifest');
const manifest = JSON.parse(registration.slice('registerCompiledPom(Pom, '.length, -2));
assert.deepEqual(manifest.members, [{ memberName: 'input', kind: 'locator', access: 'getter', collection: false }]);
assert.deepEqual(manifest.tools, [{
  methodName: 'act',
  toolName: 'Pom.act',
  description: 'Fill and submit the input.',
  parameters: [{ name: 'value', optional: false, schema: { type: 'string' } }],
}]);
`
    : ""
}
${
  (version && loadsConfig(version)) || canary
    ? `
const loaded = await resolveSettings({ config: './playwright.config.ts' });
assert.equal(loaded.define.__AYME_PLAYWRIGHT_TEST_ID_ATTRIBUTE__, '"data-config"');
assert.equal(loaded.define.__AYME_PLAYWRIGHT_ACTION_TIMEOUT__, '17');
`
    : version
      ? `
await assert.rejects(resolveSettings({ config: './playwright.config.ts' }), /could not resolve the consumer's playwright package/);
`
      : `
assert.throws(() => createRequire(import.meta.url).resolve('@playwright/test/package.json'), /Cannot find module/);
`
}
`
      );
      await execAsync(process.execPath, ["check.mjs"], consumer);
    }
  );

// The floors of the plugin's Vite peer range.
for (const vite of ["7.0.0", "8.0.0"])
  it(
    `a packed Vite config type-checks its library declarations with Vite ${vite} alone`,
    { timeout: 120_000 },
    () => {
      const consumer = path.join(tmp, `vite-${vite}-consumer`);
      fs.mkdirSync(consumer);
      const { tarballs, workspaceYaml } = tarballDependencies([
        "@ayme-dev/ayme",
        "@ayme-dev/inspector",
        "@ayme-dev/unplugin-ayme",
      ]);
      fs.writeFileSync(
        path.join(consumer, "package.json"),
        JSON.stringify({
          name: "ayme-vite-consumer",
          private: true,
          type: "module",
          dependencies: tarballs,
          // Vite's own declarations import Node's.
          devDependencies: {
            typescript: "6.0.3",
            "@types/node": "24.13.3",
            vite,
          },
        })
      );
      fs.writeFileSync(
        path.join(consumer, "pnpm-workspace.yaml"),
        workspaceYaml
      );
      exec(
        "pnpm",
        [
          "install",
          "--ignore-scripts",
          "--no-lockfile",
          "--strict-peer-dependencies",
        ],
        consumer
      );
      fs.writeFileSync(
        path.join(consumer, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: {
            strict: true,
            skipLibCheck: false,
            noEmit: true,
            target: "ES2022",
            module: "NodeNext",
            moduleResolution: "NodeNext",
            types: ["node"],
          },
          files: ["vite.config.ts"],
        })
      );
      fs.writeFileSync(
        path.join(consumer, "vite.config.ts"),
        `
import { defineConfig, type Plugin } from 'vite';
import aymeDefault, { ayme, type AymeOptions } from '@ayme-dev/unplugin-ayme/vite';
import type { AymePlaywrightOptions } from '@ayme-dev/unplugin-ayme';
import turbopackLoader from '@ayme-dev/unplugin-ayme/turbopack-loader';
import {
  createPomCompiler,
  type PomCompilerOptions,
} from '@ayme-dev/ayme/compiler';
const options: AymeOptions = { playwright: { use: { testIdAttribute: 'data-id' } } };
const plugin: Plugin = ayme(options);
const playwright: AymePlaywrightOptions | undefined = options.playwright;
const compilerOptions: PomCompilerOptions = {};
void [turbopackLoader, createPomCompiler, playwright, compilerOptions];
export default defineConfig({ plugins: [plugin, aymeDefault()] });
`
      );
      exec("pnpm", ["exec", "tsc", "--pretty", "false"], consumer);
      for (const entry of ["index.d.mts", "vite.d.mts"])
        expect(
          fs.readFileSync(
            path.join(packed["@ayme-dev/unplugin-ayme"]!.dir, "dist", entry),
            "utf8"
          )
        ).not.toContain("unplugin");
    }
  );

it(
  "packed Angular packages type-check in a consumer on Angular 19.0 and TypeScript 5.5",
  { timeout: 120_000 },
  () => {
    const consumer = path.join(tmp, "angular-consumer");
    fs.mkdirSync(consumer);
    const { tarballs, workspaceYaml } = tarballDependencies([
      "@ayme-dev/ayme",
      "@ayme-dev/angular",
      "@ayme-dev/inspector",
      "@ayme-dev/unplugin-ayme",
    ]);
    fs.writeFileSync(
      path.join(consumer, "package.json"),
      JSON.stringify({
        name: "ayme-angular-consumer",
        private: true,
        type: "module",
        dependencies: {
          ...tarballs,
          "@angular/core": "19.0.0",
          rxjs: "7.8.2",
        },
        devDependencies: {
          // The lowest TypeScript and esbuild Angular 19.0 supports.
          typescript: "5.5.4",
          esbuild: "0.24.0",
          // What the Angular CLI provides when it runs ng add.
          "@angular-devkit/schematics": "19.0.0",
          "@schematics/angular": "19.0.0",
          "@types/node": "22.10.10",
        },
      })
    );
    fs.writeFileSync(path.join(consumer, "pnpm-workspace.yaml"), workspaceYaml);
    exec(
      "pnpm",
      [
        "install",
        "--ignore-scripts",
        "--no-lockfile",
        "--strict-peer-dependencies",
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
          lib: ["ES2022", "ESNext.Disposable", "DOM"],
          module: "preserve",
          moduleResolution: "bundler",
          types: ["node"],
        },
        files: ["consumer.ts"],
      })
    );
    fs.writeFileSync(
      path.join(consumer, "consumer.ts"),
      `
import type { ApplicationConfig } from '@angular/core';
import { ayme } from '@ayme-dev/ayme';
import {
  injectAyme,
  injectPageObject,
  provideAyme,
  type AymeOptions,
  type AymeSetup,
  type AymeWebMcpPublicationStatus,
} from '@ayme-dev/angular';
import aymeAngularPlugin, { aymeAngular, type AymeAngularOptions } from '@ayme-dev/unplugin-ayme/angular';
@ayme
class Pom {
  @ayme.action({ description: 'Act.' })
  act() {}
}
const options: AymeOptions = { webMCP: { enabled: true, toolNamePrefix: 'demo_' } };
export const appConfig: ApplicationConfig = { providers: [provideAyme(options)] };
export function inComponent() {
  const setup: AymeSetup = injectAyme();
  const status: AymeWebMcpPublicationStatus = setup.webMCP.publicationStatus();
  const retried: Promise<void> = setup.webMCP.retryPublication();
  const pom: Pom = injectPageObject(Pom);
  void [setup.ayme.tools.run, status.state, retried, pom.act()];
}
const pluginOptions: AymeAngularOptions = { tsconfigPath: 'tsconfig.app.json' };
const name: string = aymeAngularPlugin(pluginOptions).name + aymeAngular().name;
void name;
`
    );
    exec("pnpm", ["exec", "tsc", "--pretty", "false"], consumer);

    // `ng add` reads the collection the installed manifest names, then
    // requires its factory beside the CLI's schematics packages.
    fs.writeFileSync(
      path.join(consumer, "load-ng-add.cjs"),
      `const fs = require("node:fs");
const path = require("node:path");
const manifestPath = require.resolve("@ayme-dev/angular/package.json");
const collectionPath = path.resolve(path.dirname(manifestPath), require(manifestPath).schematics);
const ngAdd = JSON.parse(fs.readFileSync(collectionPath, "utf8")).schematics["ng-add"];
const [factory, name] = ngAdd.factory.split("#");
if (!fs.existsSync(path.resolve(path.dirname(collectionPath), ngAdd.schema))) throw new Error("ng-add schema missing");
if (typeof require(path.resolve(path.dirname(collectionPath), factory))[name] !== "function") throw new Error("ng-add factory missing");
console.log("ok");
`
    );
    expect(exec(process.execPath, ["load-ng-add.cjs"], consumer).trim()).toBe(
      "ok"
    );
  }
);

const POM_SOURCE = `
import type { Locator, Page } from '@playwright/test';
import { ayme } from '@ayme-dev/ayme';
@ayme
export class Pom {
  constructor(private readonly page: Page) {}
  get button(): Locator { return this.page.getByRole('button', { name: 'Count' }); }
  @ayme.action({ description: 'Count once.' })
  async count() { await this.button.click(); }
}
`;

// Floors from the adapters' peer ranges. Vue 3.2.0–3.2.38 declarations fail
// under skipLibCheck: false in Vue's own runtime-core.d.ts, so its declaration
// floor is 3.2.39; the Vue compatibility lane covers the 3.2.0 runtime.
const FRAMEWORK_FLOORS = [
  {
    adapter: "@ayme-dev/react",
    framework: "React 18.0.0",
    dependencies: {
      react: "18.0.0",
      "react-dom": "18.0.0",
      "@types/react": "18.3.31",
      "@types/react-dom": "18.3.7",
    },
    source: `
import { createElement } from 'react';
import { AymeProvider, useAyme, usePageObject } from '@ayme-dev/react';
import { Pom } from './pom.js';
function Counter() {
  const pom: Pom = usePageObject(Pom);
  const { webMCP } = useAyme();
  return createElement('button', { onClick: () => void pom.count() }, webMCP.publicationStatus.state);
}
export const app = createElement(AymeProvider, { webMCP: { enabled: true } }, createElement(Counter));
// @ts-expect-error pageFactory must return a Page.
createElement(AymeProvider, { pageFactory: () => 42 });
`,
  },
  {
    adapter: "@ayme-dev/vue",
    framework: "Vue 3.2.39",
    dependencies: { vue: "3.2.39", "@vue/server-renderer": "3.2.39" },
    source: `
import { defineComponent, h } from 'vue';
import { AymeProvider, useAyme, usePageObject } from '@ayme-dev/vue';
import { Pom } from './pom.js';
const Counter = defineComponent({
  setup() {
    const pom: Pom = usePageObject(Pom);
    const { webMCP } = useAyme();
    return () => h('button', { onClick: () => void pom.count() }, webMCP.publicationStatus.state);
  },
});
export const app = h(AymeProvider, { webMCP: { enabled: true } }, () => h(Counter));
// @ts-expect-error webMCP is an options object.
h(AymeProvider, { webMCP: 'on' });
`,
  },
  {
    adapter: "@ayme-dev/svelte",
    framework: "Svelte 3.54.0",
    dependencies: { svelte: "3.54.0" },
    source: `
import { get } from 'svelte/store';
import { useAyme, usePageObject } from '@ayme-dev/svelte';
import { Pom } from './pom.js';
export function root() {
  const { webMCP } = useAyme({ webMCP: { enabled: true } });
  return get(webMCP.publicationStatus).state;
}
export function counter() {
  const pom: Pom = usePageObject(Pom);
  return () => pom.count();
}
`,
  },
];

for (const floor of FRAMEWORK_FLOORS)
  it(
    `packed ${floor.adapter} type-checks in a consumer on ${floor.framework}`,
    { timeout: 120_000 },
    () => {
      const consumer = path.join(
        tmp,
        `${floor.adapter.replace("@ayme-dev/", "")}-floor-consumer`
      );
      fs.mkdirSync(consumer);
      const { tarballs, workspaceYaml } = tarballDependencies([
        "@ayme-dev/ayme",
        floor.adapter,
      ]);
      fs.writeFileSync(
        path.join(consumer, "package.json"),
        JSON.stringify({
          name: "ayme-floor-consumer",
          private: true,
          type: "module",
          dependencies: { ...tarballs, ...floor.dependencies },
          devDependencies: {
            typescript: "6.0.3",
            "@playwright/test": lastPlaywright,
            "@types/node": "24.13.3",
          },
        })
      );
      fs.writeFileSync(
        path.join(consumer, "pnpm-workspace.yaml"),
        workspaceYaml
      );
      exec(
        "pnpm",
        [
          "install",
          "--ignore-scripts",
          "--no-lockfile",
          "--strict-peer-dependencies",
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
            lib: ["ES2022", "DOM"],
            module: "preserve",
            moduleResolution: "bundler",
            types: ["node"],
          },
          files: ["pom.ts", "consumer.ts"],
        })
      );
      fs.writeFileSync(path.join(consumer, "pom.ts"), POM_SOURCE);
      fs.writeFileSync(path.join(consumer, "consumer.ts"), floor.source);
      exec("pnpm", ["exec", "tsc", "--pretty", "false"], consumer);
    }
  );

// The guide blocks that stand on their own: they import something, and nothing
// from the reader's own project. `vue` and `svelte` blocks are left out because
// tsc cannot read single-file components.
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

// What the guide's blocks import besides the packed packages, at the versions
// the example apps use.
const GUIDE_DEPENDENCIES = {
  "@angular/core": "22.2.1",
  rxjs: "7.8.2",
  "@sveltejs/kit": "2.70.3",
  "@sveltejs/vite-plugin-svelte": "7.3.1",
  svelte: "5.57.1",
  "@vitejs/plugin-react": "6.1.1",
  "@vitejs/plugin-vue": "6.0.8",
  vue: "3.5.42",
  react: "19.2.8",
  "@types/react": "19.2.18",
  next: "16.3.4",
  nuxt: "4.5.2",
  vite: "8.2.2",
};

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
          ...GUIDE_DEPENDENCIES,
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
          jsx: "react-jsx",
          target: "ES2022",
          lib: ["ES2022", "DOM", "DOM.Iterable"],
          module: "preserve",
          moduleResolution: "bundler",
          // SvelteKit declares `$app/*` as ambient modules.
          types: ["node", "@sveltejs/kit"],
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

it(
  "a fresh Vite app from the quickstart loads once, without re-optimizing",
  { timeout: 180_000 },
  async () => {
    const consumer = path.join(tmp, "vite-dev-consumer");
    fs.mkdirSync(path.join(consumer, "src"), { recursive: true });
    fs.mkdirSync(path.join(consumer, "ayme", "pom"), { recursive: true });
    const { tarballs, workspaceYaml } = tarballDependencies([
      "@ayme-dev/ayme",
      "@ayme-dev/react",
      "@ayme-dev/unplugin-ayme",
      "@ayme-dev/inspector",
    ]);
    fs.writeFileSync(
      path.join(consumer, "package.json"),
      JSON.stringify({
        name: "ayme-vite-dev-consumer",
        private: true,
        type: "module",
        imports: { "#pom/*": "./ayme/pom/*.ts" },
        dependencies: { ...tarballs, react: "19.2.8", "react-dom": "19.2.8" },
        devDependencies: {
          "@playwright/test": lastPlaywright,
          "@vitejs/plugin-react": "6.1.1",
          // create-vite's React template installs TypeScript 7, so the
          // compiler needs the compatibility package, as the quickstart says.
          "@typescript/typescript6": "6.0.2",
          typescript: "7.0.2",
          vite: "8.3.4",
        },
      })
    );
    fs.writeFileSync(path.join(consumer, "pnpm-workspace.yaml"), workspaceYaml);
    await execAsync(
      "pnpm",
      ["install", "--ignore-scripts", "--no-lockfile"],
      consumer
    );
    // The quickstart's app, with its Page Object Model in `ayme/pom/`, the
    // folder's tsconfig, the `#pom/*` alias and AymeProvider. The tsconfigs
    // are split as Vite's template splits them: the options are in
    // `tsconfig.app.json`, which the folder's tsconfig extends.
    const files: Record<string, string> = {
      "tsconfig.json": JSON.stringify({
        files: [],
        references: [{ path: "./tsconfig.app.json" }],
      }),
      "tsconfig.app.json": JSON.stringify({
        compilerOptions: {
          experimentalDecorators: true,
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "bundler",
          jsx: "react-jsx",
        },
        include: ["src"],
      }),
      "ayme/tsconfig.json": JSON.stringify({
        extends: "../tsconfig.app.json",
        include: ["**/*.ts"],
      }),
      "vite.config.ts": `
import react from '@vitejs/plugin-react';
import { ayme } from '@ayme-dev/unplugin-ayme/vite';
import { defineConfig } from 'vite';
export default defineConfig(({ command }) => ({ plugins: [react(), ayme({ include: command === 'serve' })] }));
`,
      "index.html": `<!doctype html>
<html><body><div id="root"></div><script type="module" src="/src/main.tsx"></script></body></html>
`,
      "ayme/pom/ProjectsPage.ts": `
import { ayme } from '@ayme-dev/ayme';
import type { Page } from '@playwright/test';
@ayme
export class ProjectsPage {
  private readonly page: Page;
  constructor(page: Page) { this.page = page; }
  @ayme.action({ description: 'Create a project with the given name.' })
  async createProject(name: string) {
    await this.page.getByRole('button', { name: 'New project' }).click();
  }
}
`,
      "src/main.tsx": `
import { createRoot } from 'react-dom/client';
import { AymeProvider, usePageObject } from '@ayme-dev/react';
import { ProjectsPage } from '#pom/ProjectsPage';
function Projects() {
  const pom = usePageObject(ProjectsPage);
  return <button onClick={() => void pom.createProject('x')}>New project</button>;
}
createRoot(document.getElementById('root')!).render(
  <AymeProvider inspector={import.meta.env.DEV}>
    <Projects />
  </AymeProvider>
);
`,
    };
    for (const [file, contents] of Object.entries(files))
      fs.writeFileSync(path.join(consumer, file), contents);

    const { chromium } = await import("playwright");
    const browser = await chromium.launch();
    // A fresh install has no optimizer cache, as on a first `npm run dev`.
    const server = spawn(
      process.execPath,
      ["node_modules/vite/bin/vite.js", "--port", "0", "--strictPort"],
      // Vite colours its output under CI, which would split the URL it logs.
      { cwd: consumer, env: { ...process.env, NODE_PATH: "", NO_COLOR: "1" } }
    );
    let log = "";
    const url = new Promise<string>((resolveUrl, reject) => {
      server.on("exit", (code) =>
        reject(new Error(`vite exited with ${code}\n${log}`))
      );
      const onData = (chunk: Buffer) => {
        log += chunk;
        const match = /Local:\s+(http:\/\/\S+)/.exec(log);
        if (match) resolveUrl(match[1]!);
      };
      server.stdout.on("data", onData);
      server.stderr.on("data", onData);
    });
    try {
      const appUrl = await url;
      // A user opens the page after the server's first optimizer run, which
      // only sees the dependencies its scan found.
      await expect
        .poll(
          () =>
            fs.existsSync(
              path.join(consumer, "node_modules/.vite/deps/_metadata.json")
            ),
          { timeout: 30_000 }
        )
        .toBe(true);
      const page = await browser.newPage();
      let documentLoads = 0;
      page.on("request", (request) => {
        if (
          request.isNavigationRequest() &&
          request.frame() === page.mainFrame()
        )
          documentLoads++;
      });
      await page.goto(appUrl);
      // A dependency found late reruns the optimizer, which then reloads the
      // page, so wait past the lazily loaded Inspector until it settles.
      await page.locator("[data-ayme-inspector-host]").waitFor({
        state: "attached",
      });
      await new Promise((settle) => setTimeout(settle, 2_000));
      await page.waitForLoadState("networkidle");
      expect(log).not.toContain("optimized dependencies changed");
      expect(documentLoads, log).toBe(1);
    } finally {
      await browser.close();
      server.kill();
    }
  }
);

it(
  "a Next.js app compiles its Page Object Model with the packed Turbopack loader",
  { timeout: 300_000 },
  async () => {
    const consumer = path.join(tmp, "next-consumer");
    fs.mkdirSync(path.join(consumer, "app"), { recursive: true });
    fs.mkdirSync(path.join(consumer, "ayme", "pom"), { recursive: true });
    const { tarballs, workspaceYaml } = tarballDependencies([
      "@ayme-dev/ayme",
      "@ayme-dev/react",
      "@ayme-dev/unplugin-ayme",
    ]);
    fs.writeFileSync(
      path.join(consumer, "package.json"),
      JSON.stringify({
        name: "ayme-next-consumer",
        private: true,
        type: "module",
        imports: { "#pom/*": "./ayme/pom/*.ts" },
        dependencies: {
          ...tarballs,
          next: "16.3.4",
          react: "19.2.8",
          "react-dom": "19.2.8",
        },
        devDependencies: {
          "@playwright/test": lastPlaywright,
          "@types/node": "24.0.0",
          "@types/react": "19.2.0",
          typescript: "6.0.3",
        },
      })
    );
    fs.writeFileSync(path.join(consumer, "pnpm-workspace.yaml"), workspaceYaml);
    await execAsync(
      "pnpm",
      ["install", "--ignore-scripts", "--no-lockfile"],
      consumer
    );
    // create-next-app's tsconfig with decorators, the `ayme` folder's
    // tsconfig as its guide page shows for Next.js, and the build plugin
    // reference's Next.js config as written there.
    const files: Record<string, string> = {
      "tsconfig.json": JSON.stringify({
        compilerOptions: {
          target: "ES2017",
          lib: ["dom", "dom.iterable", "esnext"],
          skipLibCheck: true,
          strict: true,
          noEmit: true,
          esModuleInterop: true,
          module: "esnext",
          moduleResolution: "bundler",
          resolveJsonModule: true,
          isolatedModules: true,
          jsx: "react-jsx",
          incremental: true,
          experimentalDecorators: true,
          plugins: [{ name: "next" }],
        },
        include: ["next-env.d.ts", "**/*.ts", "**/*.tsx"],
        exclude: ["node_modules"],
      }),
      "ayme/tsconfig.json": JSON.stringify({
        extends: "../tsconfig.json",
        compilerOptions: { incremental: false },
        include: ["**/*.ts"],
      }),
      "next.config.mjs": `
import { fileURLToPath } from "node:url";

export default {
  turbopack: {
    rules: {
      "*.ts": {
        condition: {
          all: ["browser", { not: "foreign" }, { content: /@ayme|extends/ }],
        },
        loaders: [
          {
            loader: "@ayme-dev/unplugin-ayme/turbopack-loader",
            options: {
              include: true,
              tsconfigPath: fileURLToPath(
                new URL("./ayme/tsconfig.json", import.meta.url)
              ),
            },
          },
        ],
        as: "*.js",
      },
    },
  },
};
`,
      "ayme/pom/CounterPage.ts": `
import { ayme } from '@ayme-dev/ayme';
import type { Page } from '@playwright/test';
@ayme
export class CounterPage {
  private readonly page: Page;
  constructor(page: Page) { this.page = page; }
  @ayme.action({ description: 'Increment the counter.' })
  async increment() {
    await this.page.getByRole('button', { name: 'Increment' }).click();
  }
}
`,
      "app/layout.tsx": `
import type { ReactNode } from 'react';
import Runtime from './runtime';
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><Runtime>{children}</Runtime></body></html>;
}
`,
      "app/runtime.tsx": `
'use client';
import type { ReactNode } from 'react';
import { AymeProvider } from '@ayme-dev/react';
export default function Runtime({ children }: { children: ReactNode }) {
  return <AymeProvider>{children}</AymeProvider>;
}
`,
      "app/counter.tsx": `
'use client';
import { useState } from 'react';
import { usePageObject } from '@ayme-dev/react';
import { CounterPage } from '#pom/CounterPage';
export default function Counter() {
  const [count, setCount] = useState(0);
  const pom = usePageObject(CounterPage);
  return (
    <>
      <output>{count}</output>
      <button onClick={() => setCount((value) => value + 1)}>Increment</button>
      <button onClick={() => void pom.increment()}>Call Page Object</button>
    </>
  );
}
`,
      "app/page.tsx": `
import Counter from './counter';
export default function Home() {
  return <main><Counter /></main>;
}
`,
    };
    for (const [file, contents] of Object.entries(files))
      fs.writeFileSync(path.join(consumer, file), contents);

    const env = { ...process.env, NODE_PATH: "", NEXT_TELEMETRY_DISABLED: "1" };
    const next = path.join(consumer, "node_modules/next/dist/bin/next");
    try {
      await promisify(execFile)(process.execPath, [next, "build"], {
        cwd: consumer,
        env,
      });
    } catch (error) {
      throw execFailure(error);
    }

    // The loader ran on the browser graph: a client chunk registers the
    // compiled Page Object Model with its tool.
    const chunks = path.join(consumer, ".next/static/chunks");
    const registrations = fs
      .readdirSync(chunks, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".js"))
      .map((file) => fs.readFileSync(path.join(chunks, file), "utf8"))
      .filter((code) => /toolName"?:\s*"CounterPage\.increment"/.test(code));
    expect(registrations).toHaveLength(1);

    // The production app hydrates and runs the compiled Page Object Model.
    const { chromium } = await import("playwright");
    const browser = await chromium.launch();
    const server = spawn(
      process.execPath,
      [next, "start", "--hostname", "127.0.0.1", "--port", "0"],
      { cwd: consumer, env: { ...env, NO_COLOR: "1" } }
    );
    try {
      let log = "";
      // Awaited at once, so an early exit is never an unhandled rejection.
      const appUrl = await new Promise<string>((resolveUrl, reject) => {
        server.on("exit", (code) =>
          reject(new Error(`next start exited with ${code}\n${log}`))
        );
        const onData = (chunk: Buffer) => {
          log += chunk;
          const match = /Local:\s+(http:\/\/\S+)/.exec(log);
          if (match) resolveUrl(match[1]!);
        };
        server.stdout.on("data", onData);
        server.stderr.on("data", onData);
      });
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(appUrl);
      await page.getByRole("button", { name: "Call Page Object" }).click();
      await expect
        .poll(() => page.locator("output").textContent(), { timeout: 10_000 })
        .toBe("1");
      expect(errors).toEqual([]);
    } finally {
      server.kill();
      await browser.close();
    }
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
