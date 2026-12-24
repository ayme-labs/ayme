import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { SourceMap } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Effect, Fiber, Stream } from "effect";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";

import { PageObjectsBuild } from "../../session/application";
import type { NodePageObjects } from "./nodeBuild";
import { projectPageObjects } from "./nodeBuild";

afterEach(() => void vi.unstubAllEnvs());

/** A folder of the test's own, outside the repository, so no
 * @ayme-dev/ayme resolves from above it. */
async function folder(name: string): Promise<string> {
  const made = await realpath(await mkdtemp(join(tmpdir(), `ayme-${name}-`)));
  onTestFinished(() => rm(made, { recursive: true, force: true }));
  return made;
}

/**
 * Installs a stand-in for @ayme-dev/ayme in `root`. Its compiler compiles a
 * module that marks a class `@pom`: the class registers with the copy the
 * compiled module imports, as the real compiler's output does, and every
 * other module is left to esbuild. A module that says `// types from
 * <file>` reads the types of its tools from that file, which esbuild never
 * loads, as an `import type` does. A module that says `// broken`, or
 * whose types file does, does not compile. With `skipIndexFiles`, an import
 * of one class from "./index" is of the file named after the class instead.
 */
async function installAyme(root: string): Promise<string> {
  return aymePackage(join(root, "node_modules", "@ayme-dev", "ayme"));
}

/** Writes the stand-in for @ayme-dev/ayme into the folder `installed`. */
async function aymePackage(installed: string): Promise<string> {
  await mkdir(installed, { recursive: true });
  const files = {
    "package.json": JSON.stringify({
      name: "@ayme-dev/ayme",
      version: "0.3.0",
      type: "module",
      exports: {
        "./compiler": "./compiler.mjs",
        "./internal": "./internal.mjs",
      },
    }),
    // Each registration a build makes records the classes it registers.
    "internal.mjs": `export const registered = [];
export const registerCompiledPom = (pom) => registered.push(pom);
export const builds = [];
export const buildRegistration = () => {
  const build = [];
  builds.push(build);
  return (pom) => (registered.push(pom), build.push(pom));
};
export const entryName = "the installed internal entry";
`,
    "compiler.mjs": `
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
export class PomCompileError extends Error {
  constructor(diagnostics) {
    super("The module did not compile.");
    this.diagnostics = diagnostics;
  }
}
export const createPomCompiler = () => ({
  compile(fileName, source, { onDependencies, skipIndexFiles } = {}) {
    const types = [...source.matchAll(/[/][/] types from ([^ \\n]+)/g)].map(
      (match) => join(dirname(fileName), match[1])
    );
    onDependencies?.(types);
    if (
      [source, ...types.map((file) => readFileSync(file, "utf8"))].some(
        (text) => text.includes("// broken")
      )
    )
      throw new PomCompileError([{ text: "This Page Object does not compile." }]);
    const pom = /@pom\\s+export class (\\w+)/.exec(source);
    if (!pom) return null;
    // The generated import shifts every line by one, as the real compiler's
    // does, and an inline source map says so.
    const lines = source.split("\\n").length;
    const map = {
      version: 3,
      sources: [basename(fileName)],
      names: [],
      mappings: ";" + Array.from({ length: lines }, (_, line) => (line === 0 ? "AAAA" : "AACA")).join(";"),
    };
    return {
      code: 'import { registerCompiledPom } from "@ayme-dev/ayme/internal";\\n' +
        source
          .replace("@pom", "")
          .replace(/import { (\\w+) } from "[.][/]index"/g, (written, name) =>
            skipIndexFiles ? 'import { ' + name + ' } from "./' + name + '"' : written) +
        "\\nregisterCompiledPom(" + pom[1] + ");\\n" +
        "//# sourceMappingURL=data:application/json;base64," +
        Buffer.from(JSON.stringify(map)).toString("base64") + "\\n",
    };
  },
});
`,
  };
  for (const [name, text] of Object.entries(files))
    await writeFile(join(installed, name), text);
  return installed;
}

/** Writes `files` into `root`, each at its path. */
async function write(root: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(join(root, name, ".."), { recursive: true });
    await writeFile(join(root, name), text);
  }
}

/** A project with @ayme-dev/ayme installed and `files` in it. */
async function project(files: Record<string, string>) {
  const dir = await folder("project");
  const installed = await installAyme(dir);
  await write(dir, files);
  return { dir, installed };
}

const build = (projectDir: string) =>
  Effect.runPromise(
    Effect.scoped(
      PageObjectsBuild.use(({ build }) => build).pipe(
        Effect.provide(projectPageObjects(projectDir, "0.3.0"))
      )
    )
  ) as Promise<NodePageObjects>;

/** Why the project's files failed as written, when they load only past its
 * index files. */
const skippedIn = (projectDir: string) =>
  Effect.runPromise(
    Effect.scoped(
      PageObjectsBuild.use(({ build, indexFilesSkipped }) =>
        Effect.map(build, indexFilesSkipped)
      ).pipe(Effect.provide(projectPageObjects(projectDir, "0.3.0")))
    )
  );

const refused = (projectDir: string) =>
  Effect.runPromise(
    Effect.scoped(
      PageObjectsBuild.use(({ build }) => Effect.flip(build)).pipe(
        Effect.provide(projectPageObjects(projectDir, "0.3.0"))
      )
    )
  );
const refusal = (projectDir: string) =>
  refused(projectDir).then((error) => error.message);

/** The internal entry of the copy of @ayme-dev/ayme at `installed`. */
const internalOf = async (installed: string) =>
  (await import(pathToFileURL(join(installed, "internal.mjs")).href)) as {
    registered: unknown[];
    builds: unknown[][];
  };

/** The classes registered with the copy of @ayme-dev/ayme at `installed`. */
const registeredWith = async (installed: string) =>
  (await internalOf(installed)).registered;

const BASKET = "@pom\nexport class Basket {}\n";

/** Code that reads the text of the built module it runs in, with `node:fs`. The
 * module is there only while it loads, in a temporary folder, here the test's
 * own. */
async function readBuiltModule() {
  vi.stubEnv("TMPDIR", await folder("tmp"));
  return `readFileSync(process.env.TMPDIR + "/" + readdirSync(process.env.TMPDIR).find((name) => name.startsWith("ayme-page-objects-")) + "/page-objects.mjs", "utf8")`;
}

it("builds the entry with the project's compiler, and loads the classes it lists, registered with the project's @ayme-dev/ayme", async () => {
  const { dir, installed } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": BASKET,
  });

  const built = await build(dir);

  expect(built.classes).toHaveLength(1);
  expect(built.nodeHost).toBe(join(installed, "internal.mjs"));
  expect(await registeredWith(installed)).toEqual(built.classes);
});

it("gives each build a registration of its own, which every class of the build registers through, one it imports lazily and one registered by hand included", async () => {
  const { dir, installed } = await project({
    "ayme/page-objects.ts": `import { Basket } from "./pom/Basket";
import { Shelf } from "./pom/Shelf";
const { Lazy } = await import("./pom/Lazy");
export default [Basket, Shelf, Lazy];
`,
    "ayme/pom/Basket.ts": BASKET,
    "ayme/pom/Lazy.ts": "@pom\nexport class Lazy {}\n",
    // The import the compiler's TypeScript output writes, in its quotes.
    "ayme/pom/Shelf.ts": `import { registerCompiledPom } from '@ayme-dev/ayme/internal';
export class Shelf {}
registerCompiledPom(Shelf);
`,
  });
  const { builds } = await internalOf(installed);
  const before = builds.length;

  const first = await build(dir);
  const second = await build(dir);

  expect(builds.slice(before)).toEqual([first.classes, second.classes]);
});

it("leaves the rest of the project's @ayme-dev/ayme/internal as the installed entry gives it", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts": `import { entryName } from "@ayme-dev/ayme/internal";
import { Basket } from "./pom/Basket";
Basket.entry = entryName;
export default [Basket];
`,
    "ayme/pom/Basket.ts": BASKET,
  });

  const [Basket] = (await build(dir)).classes as { entry: string }[];

  expect(Basket!.entry).toBe("the installed internal entry");
});

it("carries an inline source map that maps a throw in the project's own files, in a compiled model or a plain one, to the line it is written on", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    // A model, which the compiler shifts by a line and maps itself. Both files
    // ask for their own place, which the build adds without moving a line.
    "ayme/pom/Basket.ts": `import { Shelf } from "./Shelf";
@pom
export class Basket extends Shelf {
  folder = __dirname;
  present() {
    throw new Error("The basket threw.");
  }
}
`,
    // The built module's own text, read as it loads: the build removes its
    // file once it has.
    "ayme/pom/Shelf.ts": `import { readdirSync, readFileSync } from "node:fs";
export class Shelf {
  static text = ${await readBuiltModule()};
  static folder = __dirname;
  read() {
    throw new Error("The shelf threw.");
  }
}
`,
  });

  const [Basket] = (await build(dir)).classes as { text: string }[];

  const { text } = Basket!;
  const inline =
    /\/\/# sourceMappingURL=data:application\/json;base64,(\S+)/.exec(text);
  const map = new SourceMap(
    JSON.parse(Buffer.from(inline![1]!, "base64").toString())
  );
  const lines = text.split("\n");
  const mapped = (marker: string) => {
    const line = lines.findIndex((text) => text.includes(marker));
    const entry = map.findEntry(line, lines[line]!.indexOf("throw"));
    return "originalSource" in entry
      ? { file: entry.originalSource, line: entry.originalLine + 1 }
      : undefined;
  };
  // Node names a source by its source root, then its path from there, since
  // the module's own folder is gone once it has loaded.
  expect(map.payload.sourceRoot).toBe(`${pathToFileURL(dir).href}/`);
  expect(mapped("The basket threw")).toEqual({
    file: "ayme/pom/Basket.ts",
    line: 6,
  });
  expect(mapped("The shelf threw")).toEqual({
    file: "ayme/pom/Shelf.ts",
    line: 6,
  });
});

it("names each source of its map as the URL of the file, whatever characters its path has", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'import { Odd } from "./pom/100% #1?/Odd #2?.ts";\nexport default [Odd];\n',
    "ayme/pom/100% #1?/Odd #2?.ts": `import { readdirSync, readFileSync } from "node:fs";
export class Odd {
  static text = ${await readBuiltModule()};
}
`,
  });

  const [Odd] = (await build(dir)).classes as { text: string }[];

  const inline =
    /\/\/# sourceMappingURL=data:application\/json;base64,(\S+)/.exec(
      Odd!.text
    );
  const { sources, sourceRoot } = JSON.parse(
    Buffer.from(inline![1]!, "base64").toString()
  ) as { sources: string[]; sourceRoot: string };
  expect(sources.map((source) => new URL(source, sourceRoot).href)).toContain(
    pathToFileURL(join(dir, "ayme/pom/100% #1?/Odd #2?.ts")).href
  );
});

it("leaves an @ayme-dev/ayme linked into node_modules from elsewhere outside the build, as pnpm and npm link install it", async () => {
  const dir = await folder("project");
  // A workspace package, as a monorepo keeps it: no node_modules in its
  // path.
  const linked = await aymePackage(join(await folder("workspace"), "ayme"));
  await mkdir(join(dir, "node_modules", "@ayme-dev"), { recursive: true });
  await symlink(linked, join(dir, "node_modules", "@ayme-dev", "ayme"));
  await write(dir, {
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": BASKET,
  });

  const built = await build(dir);

  expect(await registeredWith(linked)).toEqual(built.classes);
});

it("compiles a model the project imports through a tsconfig path alias, which is the project's own source", async () => {
  const { dir, installed } = await project({
    "ayme/tsconfig.json": JSON.stringify({
      compilerOptions: { paths: { "@shop/*": ["./pom/*"] } },
    }),
    "ayme/page-objects.ts":
      'import { Basket } from "@shop/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": BASKET,
  });

  const built = await build(dir);

  expect(await registeredWith(installed)).toEqual(built.classes);
});

it("registers a model in a linked folder with its own install with the project's @ayme-dev/ayme, which runs it", async () => {
  const { dir, installed } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./shared/Basket";\nexport default [Basket];\n',
  });
  const elsewhere = await folder("linked");
  const theirs = await installAyme(elsewhere);
  await write(elsewhere, { "shared/Basket.ts": BASKET });
  await symlink(join(elsewhere, "shared"), join(dir, "ayme", "shared"));

  const built = await build(dir);

  expect(await registeredWith(installed)).toEqual(built.classes);
  expect(await registeredWith(theirs)).toEqual([]);
});

it("a module that does not parse fails the build, naming the entry and the file", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": "export class Basket {\n  read( {\n}\n",
  });

  expect(await refusal(dir)).toBe(
    `The Page Objects of ${join(dir, "ayme", "page-objects.ts")} did not build:\n✘ [ERROR] Expected ")" but found end of file\n\n    ayme/pom/Basket.ts:4:0:\n      4 │ \n        │ ^\n        ╵ )`
  );
});

it("a model that does not compile fails the build with the compiler's diagnostic at the model", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": `// broken\n${BASKET}`,
  });

  const error = await refused(dir);

  expect(error.message).toContain("This Page Object does not compile.");
  expect(error.message).toContain("ayme/pom/Basket.ts:0:0:");
  expect(error.first).toBe(
    "ayme/pom/Basket.ts: This Page Object does not compile."
  );
});

it("a project without TypeScript fails the start, saying to install it, since the compiler runs on the project's own TypeScript", async () => {
  const { dir, installed } = await project({
    "ayme/page-objects.ts": "export default [];\n",
  });
  // The real compiler imports the project's TypeScript as it loads.
  await writeFile(
    join(installed, "compiler.mjs"),
    'import ts from "typescript";\nexport const createPomCompiler = ts;\n'
  );

  expect(await refusal(dir)).toMatch(
    /^The Page Object compiler of the project's @ayme-dev\/ayme, .+, did not load: Cannot find package 'typescript' .+\. The compiler runs on the project's own TypeScript: install it, for example with "npm install -D typescript"\.$/
  );
});

it("a compiler that does not load for another reason fails the start with that reason alone", async () => {
  const { dir, installed } = await project({
    "ayme/page-objects.ts": "export default [];\n",
  });
  await writeFile(
    join(installed, "compiler.mjs"),
    'throw new Error("The compiler is broken.");\n'
  );

  expect(await refusal(dir)).toBe(
    `The Page Object compiler of the project's @ayme-dev/ayme, ${join(installed, "compiler.mjs")}, did not load: The compiler is broken.`
  );
});

it("an entry that throws as it loads fails the start, naming the entry and what it threw", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'throw new Error("No basket here.");\nexport default [];\n',
  });

  expect(await refusal(dir)).toBe(
    `The Page Objects of ${join(dir, "ayme", "page-objects.ts")} did not load: No basket here.`
  );
});

it("a compiler that throws an error of its own on a model, not a compile error, fails the build with that error", async () => {
  const { dir, installed } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": BASKET,
  });
  await writeFile(
    join(installed, "compiler.mjs"),
    `export class PomCompileError extends Error {}
export const createPomCompiler = () => ({
  compile() {
    throw new Error("The compiler crashed.");
  },
});
`
  );

  expect(await refusal(dir)).toContain("The compiler crashed.");
});

it("a package the Page Objects import is the copy installed in a folder above them, which Node loads, and a Node builtin is Node's own", async () => {
  const { dir, installed } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": `import { basename } from "node:path";\nimport { seen } from "shop-data";\n${BASKET}seen.push(Basket, basename("/a/b"));\n`,
  });
  const shopData = join(dir, "node_modules", "shop-data");
  await write(shopData, {
    "package.json": JSON.stringify({
      name: "shop-data",
      type: "module",
      exports: "./index.mjs",
    }),
    "index.mjs": "export const seen = [];\n",
  });

  const built = await build(dir);

  const { seen } = (await import(
    pathToFileURL(join(shopData, "index.mjs")).href
  )) as { seen: unknown[] };
  expect(seen).toEqual([...built.classes, "b"]);
  expect(await registeredWith(installed)).toEqual(built.classes);
});

it("a path alias under the scope of an installed package names the project's own source, which is compiled", async () => {
  const { dir, installed } = await project({
    "ayme/tsconfig.json": JSON.stringify({
      compilerOptions: { paths: { "@ayme-dev/shop/*": ["./pom/*"] } },
    }),
    "ayme/page-objects.ts":
      'import { Basket } from "@ayme-dev/shop/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": BASKET,
  });

  const built = await build(dir);

  expect(await registeredWith(installed)).toEqual(built.classes);
});

it("gives each file, a compiled model or a plain one, its own place on disk by every name for it, unless it declares the name itself", async () => {
  const names =
    "[__filename, __dirname, import.meta.filename, import.meta.dirname, import.meta.url]";
  const { dir } = await project({
    "ayme/page-objects.ts": `import { Basket } from "./pom/Basket";
import { helper, own } from "./lib/helper.mts";
Basket.helper = helper;
Basket.own = own;
export default [Basket];
`,
    "ayme/pom/Basket.ts": `@pom
export class Basket {
  static model = ${names};
}
`,
    "ayme/lib/helper.mts": `#!/usr/bin/env node\r
export { own } from "./own";
export const helper = ${names};
`,
    "ayme/lib/own.ts": `#!/usr/bin/env node
const __dirname = "declared";
export const own = __dirname;
`,
  });

  const [Basket] = (await build(dir)).classes as Record<string, unknown>[];

  const placeOf = (file: string) => {
    const [path, folder] = [join(dir, file), join(dir, file, "..")];
    return [path, folder, path, folder, pathToFileURL(path).href];
  };
  expect({ ...Basket }).toMatchObject({
    model: placeOf("ayme/pom/Basket.ts"),
    helper: placeOf("ayme/lib/helper.mts"),
    own: "declared",
  });
});

it("requires a file, a package and a Node builtin, and resolves the path of each, as CommonJS does", async () => {
  const { dir } = await project({
    "node_modules/tiny/package.json": JSON.stringify({ main: "tiny.js" }),
    "node_modules/tiny/tiny.js": 'module.exports = "a package";',
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": `const { basename } = require("node:path");
@pom
export class Basket {
  static required = [basename("a/b"), require("tiny"), require("../data.json")];
  static later = require(["ti", "ny"].join(""));
  static resolved = [require.resolve("tiny"), require?.resolve("../data.json")];
}
`,
    "ayme/data.json": '"a file with metadata"',
  });

  const [Basket] = (await build(dir)).classes as object[];

  expect({ ...Basket }).toMatchObject({
    required: ["b", "a package", "a file with metadata"],
    later: "a package",
    resolved: [
      join(dir, "node_modules/tiny/tiny.js"),
      join(dir, "ayme/data.json"),
    ],
  });
});

it("locates a build error where the file has it, though the file asks for its own place", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts": `import { nope } from "./missing"; export default [nope, __dirname];`,
  });

  const { first, message } = await refused(dir);

  expect(first).toBe(
    'ayme/page-objects.ts:1:22: Could not resolve "./missing"'
  );
  expect(message).toContain('│ import { nope } from "./missing";');
});

it("an import of a package that is not installed fails the build, naming it", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'import { seen } from "shop-data";\nexport default [seen];\n',
  });

  expect(await refused(dir)).toMatchObject({
    first: `ayme/page-objects.ts:1:22: Could not resolve "shop-data"`,
  });
});

it("a build leaves no file behind in the temporary folder it loads the built module from", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": BASKET,
  });
  const temporary = await folder("tmp");
  vi.stubEnv("TMPDIR", temporary);

  await build(dir);

  expect(await readdir(temporary)).toEqual([]);
});

describe("an index file", () => {
  /** A page of its own file, which extends `base` and has `imports`, and one
   * of a module outside the build, as each has of @ayme-dev/ayme. */
  const page = (name: string, base: string, imports: string, body = "") =>
    `import "node:path";\n${imports}\n@pom\nexport class ${name}${base && ` extends ${base}`} {\n  ${body}\n}\n`;
  const IMPORTS_BASE = 'import { AppPage } from "./AppPage";';
  /** A base page that imports one class from `from`, its two subclasses, and
   * an index of them all. */
  const shop = (name: string, from: string, behind = "") => ({
    "ayme/page-objects.ts":
      'import { ShopPage } from "./pom/ShopPage";\nimport { CartPage } from "./pom/CartPage";\nexport default [ShopPage, CartPage];\n',
    "ayme/pom/AppPage.ts": page(
      "AppPage",
      "",
      `import { ${name} } from "${from}";`,
      `make() {\n    return new ${name}();\n  }`
    ),
    "ayme/pom/Header.ts": page("Header", "", ""),
    "ayme/pom/ShopPage.ts": page("ShopPage", "AppPage", IMPORTS_BASE),
    "ayme/pom/CartPage.ts": page("CartPage", "AppPage", IMPORTS_BASE),
    "ayme/pom/index.ts": `export * from "./AppPage";
export * from "./Header";
export * from "./ShopPage";
export * from "./CartPage";
${behind}`,
  });
  const names = async (dir: string) =>
    ((await build(dir)).classes as { name: string }[]).map(({ name }) => name);
  const didNotLoad = (dir: string, why: string) =>
    `The Page Objects of ${join(dir, "ayme", "page-objects.ts")} did not load: ${why}`;

  it("that also lists the subclasses of the base page importing it does not stop the build", async () => {
    const { dir } = await project(shop("Header", "./index"));

    const { classes } = (await build(dir)) as unknown as {
      classes: (new () => { make(): object })[];
    };
    expect(
      classes.map((Page) => [Page.name, new Page().make().constructor.name])
    ).toEqual([
      ["ShopPage", "Header"],
      ["CartPage", "Header"],
    ]);
  });

  it.each([
    ["throws as it loads", 'throw new Error("No password is set.");\n'],
    ["does not build", 'import "./missing";\n'],
  ])(
    "that lists a file no model needs, which %s, does not stop the build",
    async (_, secrets) => {
      const { dir } = await project({
        ...shop("Header", "./index", 'export * from "./secrets";\n'),
        "ayme/pom/secrets.ts": secrets,
      });

      expect(await names(dir)).toEqual(["ShopPage", "CartPage"]);
    }
  );

  it("skipped to make the Page Objects work is told with the reason they fail as written, until they work as written", async () => {
    const { dir } = await project({
      ...shop("Header", "./index"),
      "ayme/pom/index.ts":
        'export * from "./Header";\nexport * from "./secrets";\n',
      "ayme/pom/secrets.ts": 'throw new Error("No password is set.");\n',
    });
    const secrets = join(dir, "ayme/pom/secrets.ts");

    await Effect.runPromise(
      PageObjectsBuild.use(({ build, indexFilesSkipped }) =>
        Effect.gen(function* () {
          yield* build;
          expect(indexFilesSkipped()?.message).toBe(
            didNotLoad(dir, "No password is set.")
          );

          yield* Effect.promise(() =>
            writeFile(secrets, "export const password = 1;\n")
          );
          yield* build;
          expect(indexFilesSkipped()).toBeUndefined();
        })
      ).pipe(Effect.provide(projectPageObjects(dir, "0.3.0")), Effect.scoped)
    );
  });

  it("whose order lets a base page import its own subclass is loaded in that order", async () => {
    const { dir } = await project({
      ...shop("CartPage", "./index"),
      "ayme/page-objects.ts":
        'import { ShopPage, CartPage } from "./pom/index";\nexport default [ShopPage, CartPage];\n',
    });

    expect(await names(dir)).toEqual(["ShopPage", "CartPage"]);
  });

  it("is loaded with every file it lists when that works, as Playwright loads it", async () => {
    const { dir } = await project({
      "ayme/page-objects.ts":
        'import { ShopPage } from "./pom/ShopPage";\nexport default [ShopPage, ...globalThis.setUp];\n',
      "ayme/pom/ShopPage.ts": page(
        "ShopPage",
        "",
        'import { Header } from "./index";',
        "header = new Header();"
      ),
      "ayme/pom/Header.ts": page("Header", "", ""),
      "ayme/pom/setup.ts": "globalThis.setUp = [class SetUp {}];\n",
      "ayme/pom/index.ts": 'export * from "./Header";\nimport "./setup";\n',
    });
    onTestFinished(() => void Reflect.deleteProperty(globalThis, "setUp"));

    expect(await names(dir)).toEqual(["ShopPage", "SetUp"]);
  });

  it("that does not help gives the reason the files fail with as written", async () => {
    const { dir } = await project({
      ...shop("CartPage", "./index", 'export * from "./secrets";\n'),
      "ayme/pom/secrets.ts": 'throw new Error("No password is set.");\n',
      "ayme/page-objects.ts":
        'import { ShopPage } from "./pom/index";\nexport default [ShopPage];\n',
    });

    expect(await refusal(dir)).toBe(didNotLoad(dir, "No password is set."));
  });

  describe("in a circle of imports with a page that extends undefined", () => {
    // As in a Session's process.
    beforeEach(() => process.setSourceMapsEnabled(true));
    afterEach(() => process.setSourceMapsEnabled(false));

    const UNDEFINED =
      "Class extends value undefined is not a constructor or null";
    const circle = (...files: string[]) =>
      `${UNDEFINED}. ayme/pom/CartPage.ts is in a circle of imports: ${files.map((file) => `ayme/pom/${file}`).join(" → ")}. If the class it extends comes from another file of the circle, that file had not loaded yet. Then break the circle: import a class from its own file instead of an index file, a type with "import type", and a class only a method uses inside that method, with "await import(…)".`;
    /** `files`, with an entry that lists the class of each of `listed`. */
    const listing = (listed: string[], files: Record<string, string>) => ({
      "ayme/page-objects.ts": `${listed.map((name) => `import { ${name} } from "./pom/${name}";\n`).join("")}export default [${listed.join(", ")}];\n`,
      ...files,
    });
    /** A page in `files` that extends `base`, and makes `other`. */
    const making = (
      name: string,
      base: string,
      other: string,
      imports = ""
    ) => ({
      [`ayme/pom/${name}.ts`]: page(
        name,
        base,
        `${imports}\nimport { ${other} } from "./${other}";`,
        `make() {\n    return new ${other}();\n  }`
      ),
    });
    const CART = {
      "ayme/pom/CartPage.ts": page("CartPage", "AppPage", IMPORTS_BASE),
    };
    const DIRECT = circle("AppPage.ts", "CartPage.ts", "AppPage.ts");

    it.each([
      [
        "through the index",
        shop("CartPage", "./index"),
        circle(
          "ShopPage.ts",
          "AppPage.ts",
          "index.ts",
          "CartPage.ts",
          "AppPage.ts"
        ),
      ],
      [
        "through an index that had loaded",
        listing(["AppPage"], {
          "ayme/pom/AppPage.ts": page(
            "AppPage",
            "",
            'import { Header } from "./index";\nimport { CartPage } from "./CartPage";',
            "parts = [Header, CartPage];"
          ),
          "ayme/pom/Header.ts": page("Header", "", ""),
          "ayme/pom/CartPage.ts": page(
            "CartPage",
            "AppPage",
            'import { AppPage } from "./index";'
          ),
          "ayme/pom/index.ts":
            'export * from "./Header";\nexport * from "./AppPage";\n',
        }),
        circle("AppPage.ts", "CartPage.ts", "index.ts", "AppPage.ts"),
      ],
      [
        "past a shorter one through a file that had loaded",
        listing(["CartPage"], {
          ...making("AppPage", "", "CartPage"),
          ...making("Header", "", "CartPage"),
          "ayme/pom/CartPage.ts": page(
            "CartPage",
            "AppPage",
            `import { Header } from "./Header";\n${IMPORTS_BASE}`,
            "header = Header;"
          ),
          "ayme/page-objects.ts":
            'import { AppPage } from "./pom/AppPage";\nexport default [AppPage];\n',
        }),
        DIRECT,
      ],
      [
        "to a base that is no Page Object and imports a package over several lines",
        listing(["ShopPage"], {
          "ayme/pom/AppPage.ts":
            'import {\n  join,\n  relative,\n} from "node:path";\nimport { CartPage } from "./CartPage";\nexport class AppPage {\n  make() {\n    return [new CartPage(), join, relative];\n  }\n}\n',
          "ayme/pom/ShopPage.ts": page("ShopPage", "AppPage", IMPORTS_BASE),
          ...CART,
        }),
        DIRECT,
      ],
      [
        "with an import() of a page in the project",
        listing(["HelpPage", "ShopPage"], {
          "ayme/pom/AppPage.ts": page(
            "AppPage",
            "",
            'import { CartPage } from "./CartPage";',
            'make() {\n    return [new CartPage(), import("./HelpPage")];\n  }'
          ),
          "ayme/pom/HelpPage.ts": page(
            "HelpPage",
            "",
            IMPORTS_BASE,
            "a = AppPage;"
          ),
          "ayme/pom/ShopPage.ts": page("ShopPage", "AppPage", IMPORTS_BASE),
          ...CART,
        }),
        DIRECT,
      ],
    ])("%s, names it and how to break it", async (_, files, why) => {
      const { dir } = await project(files);

      expect(await refusal(dir)).toBe(didNotLoad(dir, why));
    });

    it("that a part from the index closes too, names the file of its base", async () => {
      const files = {
        ...shop("Header", "./index"),
        "ayme/pom/CartPage.ts": page(
          "CartPage",
          "AppPage",
          `import { Header } from "./index";\n${IMPORTS_BASE}`,
          "header = Header;"
        ),
        "ayme/pom/index.ts":
          'export * from "./Header";\nexport * from "./ShopPage";\nexport * from "./CartPage";\n',
      };
      const { dir } = await project(files);

      expect((await skippedIn(dir))?.message).toBe(
        didNotLoad(
          dir,
          circle(
            "ShopPage.ts",
            "AppPage.ts",
            "index.ts",
            "CartPage.ts",
            "index.ts"
          )
        )
      );
    });

    it("that its base has no part in, does not say the page loaded too early", async () => {
      const { dir } = await project(
        listing(["CheckoutPage"], {
          "ayme/pom/bases.ts": "export const bases = {};\n",
          ...making(
            "CartPage",
            "bases.Missing",
            "CheckoutPage",
            'import { bases } from "./bases";'
          ),
          ...making("CheckoutPage", "", "CartPage"),
        })
      );

      expect(await refusal(dir)).toBe(
        didNotLoad(
          dir,
          circle("CheckoutPage.ts", "CartPage.ts", "CheckoutPage.ts")
        )
      );
    });

    it.each([
      [
        "no import statement leads to the page",
        {
          "ayme/page-objects.ts":
            'const { AppPage } = await import("./pom/AppPage");\nexport default [AppPage];\n',
          ...making("AppPage", "", "CartPage"),
          ...CART,
        },
      ],
      [
        "the circle closes with an import()",
        listing(["AppPage"], {
          "ayme/pom/bases.ts": "export const bases = {};\n",
          "ayme/pom/AppPage.ts": page(
            "AppPage",
            "",
            'import { CartPage } from "./CartPage";',
            "cart = CartPage;"
          ),
          "ayme/pom/CartPage.ts": page(
            "CartPage",
            "bases.Missing",
            'import { bases } from "./bases";',
            'make() {\n    return import("./AppPage");\n  }'
          ),
        }),
      ],
      [
        "only files the page imports are in one",
        listing(["CartPage"], {
          ...making("Header", "", "Footer"),
          ...making("Footer", "", "Header"),
          "ayme/pom/bases.ts": "export const bases = {};\n",
          ...making(
            "CartPage",
            "bases.Missing",
            "Header",
            'import { bases } from "./bases";'
          ),
        }),
      ],
    ])("names no circle when %s", async (_, files) => {
      const { dir } = await project(files);

      expect(await refusal(dir)).toBe(didNotLoad(dir, UNDEFINED));
    });
  });
});

it("an entry whose default export lists no classes fails the start, saying what to export", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts": 'export default ["Basket"];\n',
  });

  expect(await refusal(dir)).toContain(
    "is not an array of Page Object classes"
  );
});

it("an entry that lists two different classes of one name fails the build, since ayme tells Page Object classes apart by name", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nimport { Basket as Cart } from "./pom/cart/Basket";\nexport default [Basket, Cart];\n',
    "ayme/pom/Basket.ts": BASKET,
    "ayme/pom/cart/Basket.ts": BASKET,
  });

  expect(await refusal(dir)).toBe(
    `The default export of ${join(dir, "ayme", "page-objects.ts")} lists two different classes named Basket. ayme tells Page Object classes apart by name: rename one of them.`
  );
});

it("a built module that cannot be written to a temporary file fails the start, saying where", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts": "export default [];\n",
  });
  const missing = join(dir, "no-such-folder");
  vi.stubEnv("TMPDIR", missing);

  expect(await refusal(dir)).toMatch(
    new RegExp(
      `^ayme could not write the built Page Objects of ${join(dir, "ayme", "page-objects.ts")} to a file in ${missing}: .*ENOENT`
    )
  );
});

it("tells of an edit to a file the last build read, and a build after it loads the edited classes", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": BASKET,
  });
  const [before, after] = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { build, edits } = yield* PageObjectsBuild;
        const first = (yield* build) as NodePageObjects;
        const edited = yield* Effect.forkScoped(Stream.runHead(edits));
        yield* Effect.promise(() =>
          write(dir, { "ayme/pom/Basket.ts": `${BASKET}// edited\n` })
        );
        yield* Fiber.join(edited);
        return [first, (yield* build) as NodePageObjects];
      }).pipe(Effect.provide(projectPageObjects(dir, "0.3.0")))
    )
  );
  expect(after.classes).toHaveLength(1);
  expect(after.classes[0]).not.toBe(before.classes[0]);
});

/**
 * Builds the project in `dir` once, then, for each step, makes the change
 * `step` makes and waits for the edit it causes, then builds again; what
 * each build gave, the error it failed with or its classes. A change that
 * causes no edit within 5 s fails.
 */
async function buildsAcross(
  dir: string,
  steps: readonly (() => Promise<unknown>)[]
): Promise<(string | readonly unknown[])[]> {
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { build, edits } = yield* PageObjectsBuild;
        const outcome = build.pipe(
          Effect.match({
            onSuccess: (built) => (built as NodePageObjects).classes,
            onFailure: (error) => error.message,
          })
        );
        const outcomes = [yield* outcome];
        for (const step of steps) {
          const edited = yield* Effect.forkScoped(
            Stream.runHead(edits).pipe(Effect.timeoutOption(5000))
          );
          yield* Effect.promise(step);
          const heard = yield* Fiber.join(edited);
          if (heard._tag === "None")
            return yield* Effect.die(new Error("No edit was told."));
          outcomes.push(yield* outcome);
        }
        return outcomes;
      }).pipe(Effect.provide(projectPageObjects(dir, "0.3.0")))
    )
  );
}

it("an entry that goes away for a moment, as on a branch switch, is still watched, and its return is an edit", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": BASKET,
  });
  const entry = join(dir, "ayme", "page-objects.ts");
  const text = await readFile(entry, "utf8");

  const outcomes = await buildsAcross(dir, [
    () => rm(entry),
    () => writeFile(entry, text),
  ]);

  expect(outcomes[1]).toContain("has no ayme/page-objects.ts");
  expect(outcomes[2]).toHaveLength(1);
}, 15_000);

it("a failed import is repaired by adding the missing file alone, in a folder no build read from", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": BASKET,
    "ayme/pom/cart/README.md": "The cart's Page Objects.\n",
  });

  const outcomes = await buildsAcross(dir, [
    () =>
      write(dir, {
        "ayme/pom/Basket.ts": `import { Cart } from "./cart/Cart";\n${BASKET}export const cart = Cart;\n`,
      }),
    () => write(dir, { "ayme/pom/cart/Cart.ts": "export class Cart {}\n" }),
  ]);

  expect(outcomes[1]).toContain('Could not resolve "./cart/Cart"');
  expect(outcomes[2]).toHaveLength(1);
}, 15_000);

it("an edit to a file only the Page Object compiler reads, as an import type, is an edit, and so is its repair", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": `// types from ./item.ts\n${BASKET}`,
    "ayme/pom/item.ts": "export type Item = string;\n",
  });

  const outcomes = await buildsAcross(dir, [
    () => write(dir, { "ayme/pom/item.ts": "// broken\n" }),
    () => write(dir, { "ayme/pom/item.ts": "export type Item = number;\n" }),
  ]);

  expect(outcomes[1]).toContain("This Page Object does not compile.");
  expect(outcomes[2]).toHaveLength(1);
}, 15_000);

it("the watch belongs to the build's lifetime, not to each build: a build whose own scope closed still has its edits told", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": BASKET,
  });
  const told = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { build, edits } = yield* PageObjectsBuild;
        yield* Effect.scoped(build);
        const edited = yield* Effect.forkScoped(
          Stream.runHead(edits).pipe(Effect.timeoutOption(5000))
        );
        yield* Effect.promise(() =>
          write(dir, { "ayme/pom/Basket.ts": `${BASKET}// edited\n` })
        );
        return yield* Fiber.join(edited);
      }).pipe(Effect.provide(projectPageObjects(dir, "0.3.0")))
    )
  );
  expect(told._tag).toBe("Some");
}, 15_000);

it("an edit to a model the entry reaches through a tsconfig path alias is an edit", async () => {
  const { dir } = await project({
    "ayme/tsconfig.json": JSON.stringify({
      compilerOptions: { paths: { "@shop/*": ["./pom/*"] } },
    }),
    "ayme/page-objects.ts":
      'import { Basket } from "@shop/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": BASKET,
  });

  const outcomes = await buildsAcross(dir, [
    () => write(dir, { "ayme/pom/Basket.ts": `// broken\n${BASKET}` }),
  ]);

  expect(outcomes[1]).toContain("This Page Object does not compile.");
}, 15_000);

it.each([
  "cart/Cart.tsx",
  "cart/Cart.jsx",
  "cart/Cart.js",
  "cart/Cart.json",
  "cart/Cart/index.ts",
])(
  "a failed import is repaired by adding %s, a file esbuild resolves the import to",
  async (added) => {
    const { dir } = await project({
      "ayme/page-objects.ts":
        'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
      "ayme/pom/Basket.ts": `import * as cart from "./cart/Cart";\n${BASKET}export const items = cart;\n`,
      "ayme/pom/cart/README.md": "The cart's Page Objects.\n",
    });

    const outcomes = await buildsAcross(dir, [
      () =>
        write(dir, {
          [`ayme/pom/${added}`]: added.endsWith(".json")
            ? "{}\n"
            : "export const items = [];\n",
        }),
    ]);

    expect(outcomes[0]).toContain('Could not resolve "./cart/Cart"');
    expect(outcomes[1]).toHaveLength(1);
  },
  15_000
);

it("a write that leaves every file as the last build read it is no edit", async () => {
  const { dir } = await project({
    "ayme/page-objects.ts":
      'import { Basket } from "./pom/Basket";\nexport default [Basket];\n',
    "ayme/pom/Basket.ts": BASKET,
  });
  const told = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const { build, edits } = yield* PageObjectsBuild;
        yield* build;
        const edited = yield* Effect.forkScoped(
          Stream.runHead(edits).pipe(Effect.timeoutOption(600))
        );
        yield* Effect.promise(() =>
          write(dir, { "ayme/pom/Basket.ts": BASKET })
        );
        return yield* Fiber.join(edited);
      }).pipe(Effect.provide(projectPageObjects(dir, "0.3.0")))
    )
  );

  expect(told._tag).toBe("None");
});
