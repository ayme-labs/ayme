/**
 * Test support: builds of a project's Page Objects, compiled from source by
 * the built compiler and loaded over real Chromium against the built
 * package, as a Session builds and loads them. Each build compiles the
 * project's sources as they stand with a compiler of its own, and its
 * modules import `@ayme-dev/ayme/internal` through a module of that build,
 * whose `registerCompiledPom` is a `buildRegistration()`, as the Session's
 * bundler makes them do; a build loaded `shared`, as code loads Page Objects
 * without a Session, and an installed package, which a Session leaves out of
 * its bundle, register with the shared registration instead.
 */
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { chromium, selectors, type Browser, type Page } from "@playwright/test";
import { afterAll, beforeAll, onTestFinished, vi } from "vitest";

import type * as Compiler from "../../src/compiler";
import type * as Internal from "../../src/internal";

const ayme = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dist = (file: string) => pathToFileURL(join(ayme, "dist", file)).href;

let browser: Browser | undefined;
let compiler: typeof Compiler;
/** The built package's internal entry, which the builds register with. */
export let internal: typeof Internal;

/** Loads the built package and launches Chromium for this test file. */
export function useBuilds(): void {
  vi.setConfig({ testTimeout: 60_000 });
  beforeAll(async () => {
    // The runtime Lane loads what ships, by path, as builtEntries.check.test.ts reads it.
    // eslint-disable-next-line no-restricted-syntax
    compiler = (await import(dist("compiler.mjs"))) as typeof Compiler;
    // eslint-disable-next-line no-restricted-syntax
    internal = (await import(dist("internal.mjs"))) as typeof Internal;
    browser = await chromium.launch();
  }, 120_000);
  afterAll(async () => {
    await browser?.close();
    browser = undefined;
  });
}

const signals = new Map<string, { done: Promise<void>; give(): void }>();
function signalNamed(name: string) {
  let signal = signals.get(name);
  if (!signal) {
    let give!: () => void;
    const done = new Promise<void>((resolve) => (give = resolve));
    signals.set(name, (signal = { done, give }));
  }
  return signal;
}
// What a source calls: `await aymeTest.wait(name)` waits until the test
// gives `name`; `aymeTest.signal(name)` tells the test it got there.
Object.assign(globalThis, {
  aymeTest: {
    wait: (name: string) => signalNamed(name).done,
    signal: (name: string) => signalNamed(name).give(),
  },
});
/** Lets a source waiting at `aymeTest.wait(name)` go on. */
export const give = (name: string) => signalNamed(name).give();
/** Settles once a source called `aymeTest.signal(name)`. */
export const signalled = (name: string) => signalNamed(name).done;

/** A source's code that waits until the test gives `name`. */
export const waitFor = (name: string) =>
  `await (globalThis as any).aymeTest.wait(${JSON.stringify(name)});`;
/** A source's code that tells the test it got to `name`. */
export const tell = (name: string) =>
  `(globalThis as any).aymeTest.signal(${JSON.stringify(name)});`;

const packageDir = (name: string) => {
  const require = createRequire(join(ayme, "package.json"));
  return dirname(require.resolve(`${name}/package.json`));
};

/** A Node module of the project's: each import of the package goes to the
 * built one, and of its internal entry to `internalEntry`. */
const linked = (code: string, internalEntry: string) =>
  code
    .replaceAll(
      /(["'])@ayme-dev\/ayme\/internal\1/g,
      JSON.stringify(internalEntry)
    )
    .replaceAll(/(["'])@ayme-dev\/ayme\1/g, JSON.stringify(dist("index.mjs")));

/** The module a build's modules import `@ayme-dev/ayme/internal` through,
 * as the Session's bundler writes it. */
const BUILD_REGISTRATION = [
  `export * from ${JSON.stringify(dist("internal.mjs"))};`,
  `import { buildRegistration } from ${JSON.stringify(dist("internal.mjs"))};`,
  "export const registerCompiledPom = buildRegistration();",
].join("\n");

/**
 * A project of the test's own, removed when the test ends, whose `src`
 * folder holds its Page Object sources. `build(files)` writes `files` there,
 * each a TypeScript source by its name in `src`, compiles every file it
 * wrote into a build folder of its own, and returns that folder;
 * `installPackage(name, files)` installs a package of compiled `files`, its
 * sources in `vendor/<name>/src`, that the project imports as
 * `name/<file>.js`, and `src/` sources import each other as `./<file>.js`.
 * A name of `files` may leave `src`, such as `../vendor/<name>/src/Card.ts`,
 * to build an installed package's source as the project's: its compiled
 * module leaves the build folder as far, so `src/` sources import it by the
 * same relative path.
 */
export async function compiledProject() {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "ayme-builds-")));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  onTestFinished(() => signals.clear());
  // A name of the project's own, so its classes share no file key with
  // another test's, whose registrations outlive it in this process.
  const name = basename(dir).toLowerCase();
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({ name, version: "1.0.0", type: "module" })
  );
  await writeFile(
    join(dir, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2024",
        module: "ESNext",
        moduleResolution: "Bundler",
        lib: ["ES2024", "DOM"],
        experimentalDecorators: true,
        strict: true,
        skipLibCheck: true,
        types: [],
      },
      include: ["src/**/*.ts", "vendor/*/src/**/*.ts"],
    })
  );
  await mkdir(join(dir, "node_modules", "@ayme-dev"), { recursive: true });
  await mkdir(join(dir, "node_modules", "@playwright"), { recursive: true });
  await symlink(ayme, join(dir, "node_modules", "@ayme-dev", "ayme"));
  await symlink(
    packageDir("@playwright/test"),
    join(dir, "node_modules", "@playwright", "test")
  );
  let builds = 0;

  /** Compiles each of `files`, written into `sources`, into `out`. */
  async function compile(
    sources: string,
    files: Record<string, string>,
    out: string,
    internalEntry: string
  ) {
    const pomCompiler = compiler.createPomCompiler({
      tsconfigPath: join(dir, "tsconfig.json"),
    });
    for (const [name, text] of Object.entries(files))
      await writeFile(join(sources, name), text);
    await mkdir(out, { recursive: true });
    for (const [name, text] of Object.entries(files)) {
      const fileName = join(sources, name);
      const code =
        pomCompiler.compile(fileName, text, { emit: "js" })?.code ??
        pomCompiler.transpile(fileName, text);
      const target = join(out, name.replace(/\.ts$/, ".js"));
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, linked(code, internalEntry));
    }
  }

  return {
    dir,
    async build(
      files: Record<string, string>,
      { shared = false }: { shared?: boolean } = {}
    ) {
      await mkdir(join(dir, "src"), { recursive: true });
      const out = join(dir, "builds", String(++builds));
      await mkdir(out, { recursive: true });
      await writeFile(join(out, "registration.js"), BUILD_REGISTRATION);
      await compile(
        join(dir, "src"),
        files,
        out,
        shared
          ? dist("internal.mjs")
          : pathToFileURL(join(out, "registration.js")).href
      );
      return out;
    },
    async installPackage(name: string, files: Record<string, string>) {
      // A workspace package, linked into node_modules from a folder of its
      // own, as pnpm links one; Vitest would load a module under
      // node_modules with a copy of the built package of its own.
      const installed = join(dir, "vendor", name);
      await mkdir(join(installed, "src"), { recursive: true });
      await symlink(installed, join(dir, "node_modules", name)).catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code !== "EEXIST") throw error;
        }
      );
      await writeFile(
        join(installed, "package.json"),
        JSON.stringify({
          name,
          version: "1.0.0",
          type: "module",
          // The compiler reads a Page Object's source for its types, as it
          // reads a workspace package's.
          exports: Object.fromEntries(
            Object.keys(files).map((file) => {
              const js = file.replace(/\.ts$/, ".js");
              return [
                `./${js}`,
                { types: `./src/${file}`, default: `./${js}` },
              ];
            })
          ),
        })
      );
      await compile(
        join(installed, "src"),
        files,
        installed,
        dist("internal.mjs")
      );
    },
  };
}

export type CompiledProject = Awaited<ReturnType<typeof compiledProject>>;

/** A Page Object class a build exports. */
export type PageObjectClass = Internal.PageObjectConstructor;

/** Imports `file` of the build folder `build`. */
export const imported = <T = Record<string, unknown>>(
  build: string,
  file = "entry.js"
): Promise<T> =>
  // eslint-disable-next-line no-restricted-syntax
  import(pathToFileURL(join(build, file)).href) as Promise<T>;

/** A page showing Card's section: its button sets the output to "opened". */
export async function cardPage(): Promise<Page> {
  if (!browser) throw new Error("Call useBuilds() in the test file.");
  const context = await browser.newContext();
  onTestFinished(() => context.close());
  const page = await context.newPage();
  await page.setContent(
    `<main><section id="card"><button onclick="this.nextElementSibling.textContent = 'opened'">Open</button><output></output></section></main>`
  );
  return page;
}

/** A started Node Host over `page` with `pageObjects`, stopped when the
 * test ends. */
export async function hostOn(
  page: Page,
  pageObjects: readonly PageObjectClass[]
) {
  const host = internal.createNodeHost({ page, pageObjects }, selectors);
  onTestFinished(await host.start());
  return host;
}

export type Host = Awaited<ReturnType<typeof hostOn>>;

/** What `host` says of Card.open after a read of the page: whether it takes
 * a Page Object Id, whether the listing gives Card one, and whether its
 * listed input requires one. */
export async function cardTool(host: Host) {
  const { pageObjectTree, tools } = await internal
    .pageObjectCallerOf(host, "ayme-command")
    .listing();
  const takesId = internal.pageObjectToolTakesId(host, "Card.open");
  const open = tools.find(({ name }) => name === "Card.open");
  const required = (open?.inputSchema as { required?: string[] } | undefined)
    ?.required;
  return {
    takesId,
    listsId: /Card po\d+/.test(pageObjectTree),
    requiresId: required?.includes("id") ?? false,
  };
}

/** Card's id in `host`'s listing. */
export async function cardId(host: Host) {
  const { pageObjectTree } = await internal
    .pageObjectCallerOf(host, "ayme-command")
    .listing();
  return /Card (po\d+)/.exec(pageObjectTree)?.[1];
}

/** The sources of Card, declaring a root when `rooted`. */
export const cardSource = (rooted: boolean, before = "") => `${before}
@ayme${rooted ? "({ root: (self: Card) => self.root })" : ""}
export class Card {
  constructor(private readonly page: Page) {}

  get root(): Locator {
    return this.page.locator("#card");
  }

  @ayme.action({ description: "Open the card." })
  async open() {
    await this.root.getByRole("button").click();
  }
}
`;

/** The source of Board, which reaches the Card in its scope. */
export const boardSource = (before = "") => `${before}
@ayme
export class Board {
  constructor(private readonly page: Page) {}

  @ayme.child
  get card() {
    return new Card(this.page);
  }
}
`;

/** The imports a source of Card or Board needs. */
export const IMPORTS = `import { ayme } from "@ayme-dev/ayme";
import type { Locator, Page } from "@playwright/test";
`;
