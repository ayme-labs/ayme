// Builds a project's Page Objects for Node, with esbuild and the project's
// own Page Object compiler, and loads them.
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { Effect, Exit, Layer } from "effect";
import * as esbuild from "esbuild";

import { PageObjectsBuild } from "../../session/application";
import { SessionStartError } from "../../session/domain";
import {
  buildFailed,
  circleAdvice,
  compileErrors,
  pageObjectClasses,
  type PomDiagnostic,
} from "./builtEntry";
import { ENTRY, projectAyme, type ProjectAyme } from "./projectAyme";
import { sourceWatch } from "./sourceWatch";

/** The project's Page Objects, built and loaded for Node. */
export type NodePageObjects = {
  /** The classes the entry lists, registered with the project's own
   * `@ayme-dev/ayme`. */
  readonly classes: readonly unknown[];
  /** The file of the project's `@ayme-dev/ayme/internal`, which runs
   * them. */
  readonly nodeHost: string;
  readonly projectDir: string;
};

/** What the Session uses of the project's `@ayme-dev/ayme/compiler`. */
type CompilerEntry = {
  createPomCompiler(options: { include: boolean }): {
    compile(
      fileName: string,
      source: string,
      options: {
        emit: "js";
        skipIndexFiles: boolean;
        onDependencies: (dependencies: readonly string[]) => void;
      }
    ): { code: string } | null;
  };
  PomCompileError: new (...args: never[]) => Error & {
    readonly diagnostics: readonly PomDiagnostic[];
  };
};

/** Imports `file`; what it throws as it loads fails the start, saying
 * `what` did not load, and then what `advice` gives for it. */
const importFile = <A>(
  file: string,
  what: string,
  advice: (cause: unknown) => string = () => ""
) =>
  Effect.tryPromise({
    try: () => import(pathToFileURL(file).href) as Promise<A>,
    catch: (cause) =>
      new SessionStartError(
        `${what} did not load: ${cause instanceof Error ? cause.message : String(cause)}${advice(cause)}`
      ),
  });

/** What to install when the compiler did not load because the project has
 * no TypeScript: an optional peer of @ayme-dev/ayme, so nothing installs it
 * for the project. */
const typeScriptAdvice = (cause: unknown) =>
  cause instanceof Error &&
  /Cannot find (?:package|module) 'typescript'/.test(cause.message)
    ? `. The compiler runs on the project's own TypeScript: install it, for example with "npm install -D typescript".`
    : "";

/** Whether `file` is in a `node_modules` folder: installed, not the
 * project's own source. */
const installed = (file: string) => file.split(sep).includes("node_modules");

/** What a file calls its own place on disk, and the variable that holds it in
 * the bundle, where every file would otherwise have the bundle's: none, or a
 * temporary one. */
const OWN_PLACE = {
  __filename: "__ayme_filename",
  __dirname: "__ayme_dirname",
  "import.meta.filename": "__ayme_filename",
  "import.meta.dirname": "__ayme_dirname",
  "import.meta.url": "__ayme_url",
  "require.resolve": "__ayme_resolve",
};

/** `code` of the file at `path`, with the variables {@link OWN_PLACE} names
 * set for it, or undefined when it asks for none. They go before its first
 * statement, on the same line, so every line keeps its number. A name can be
 * written in many ways, as `require?.resolve`, so a file that only might hold
 * one gets them too: a variable nobody reads does no harm, and one nobody sets
 * breaks the file. */
function withOwnPlace(path: string, code: string): string | undefined {
  if (!/__(?:file|dir)name|meta|resolve/.test(code)) return undefined;
  const file = JSON.stringify(path);
  const variables = [
    `var __ayme_filename = ${file}`,
    `__ayme_dirname = ${JSON.stringify(dirname(path))}`,
    `__ayme_url = ${JSON.stringify(pathToFileURL(path).href)}`,
    `__ayme_resolve = __ayme_createRequire(${file}).resolve; `,
  ].join(", ");
  return code.replace(/(?:#!.*\r?\n)?/, (hashbang) => hashbang + variables);
}

/** An error, or a note of one, at its place in the file as written: without
 * the variables of {@link withOwnPlace} in the line it quotes. */
function asWritten<M extends Pick<esbuild.Note, "location">>(message: M): M {
  const { location } = message;
  const [added] =
    /var __ayme_filename = .*?\.resolve; /.exec(location?.lineText ?? "") ?? [];
  if (!location || !added) return message;
  return {
    ...message,
    location: {
      ...location,
      column: location.column - Buffer.byteLength(added),
      lineText: location.lineText.replace(added, ""),
    },
  };
}

/** Gives each source file of the build that asks for it its own place. */
const ownPlaces = (): esbuild.Plugin => ({
  name: "ayme-own-places",
  setup(build) {
    // Without contents, esbuild reads the file itself.
    build.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, async ({ path }) => ({
      contents: withOwnPlace(path, await readFile(path, "utf8")),
      loader: "default",
    }));
  },
});

/**
 * Compiles each Page Object Model outside `node_modules` with the
 * project's compiler; every other module builds as esbuild builds it.
 * `reads` hears of each file of the project the compiler reads, such as a
 * type an `import type` brings, which esbuild never loads. With
 * `skipIndexFiles`, a model imports each name from the file that declares it.
 */
const pageObjectModels = (
  { createPomCompiler, PomCompileError }: CompilerEntry,
  reads: (file: string) => void,
  skipIndexFiles: boolean
): esbuild.Plugin => ({
  name: "ayme-page-object-models",
  setup(build) {
    // A project's @ayme-dev/ayme up to 0.4 compiles each Page Object Model
    // to a stand-in without `include: true`; later ones have no such option.
    const compiler = createPomCompiler({ include: true });
    build.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
      if (installed(path)) return undefined;
      try {
        const pom = compiler.compile(path, await readFile(path, "utf8"), {
          emit: "js",
          skipIndexFiles,
          onDependencies: (dependencies) => {
            for (const file of dependencies) if (!installed(file)) reads(file);
          },
        });
        return pom === null
          ? undefined
          : {
              contents: withOwnPlace(path, pom.code) ?? pom.code,
              loader: "js",
            };
      } catch (error) {
        if (!(error instanceof PomCompileError)) throw error;
        return { errors: compileErrors(error.diagnostics, path) };
      }
    });
  },
});

/**
 * Whether `specifier` names a package installed for a module in `dir`: one
 * in the `node_modules` of `dir` or of a folder above it, where Node finds
 * it, whether it is a folder there or a link to one elsewhere, such as a
 * workspace package. Anything else a bare specifier reaches, such as a
 * tsconfig path alias, is the project's own source.
 */
function installedPackage(specifier: string, dir: string): boolean {
  const [scope, name] = specifier.split("/");
  const folder = scope!.startsWith("@") ? join(scope!, name ?? "") : scope!;
  for (let at = dir; ; at = dirname(at)) {
    if (existsSync(join(at, "node_modules", folder))) return true;
    if (dirname(at) === at) return false;
  }
}

/** Marks the resolve `projectPackages` asks esbuild for itself. */
const RESOLVING = Symbol("ayme-project-packages");

/** An import of `@ayme-dev/ayme` or one of its entries. */
const AYME_IMPORT = /^@ayme-dev\/ayme(\/|$)/;

/** The entry a compiled Page Object Model imports `registerCompiledPom`
 * from. */
const INTERNAL = "@ayme-dev/ayme/internal";

/** The namespace of the module that stands for {@link INTERNAL} in a
 * bundle. */
const BUNDLE_REGISTRATION = "ayme-bundle-registration";

/**
 * Makes each import of the project's `@ayme-dev/ayme/internal` in the build
 * import one module of the bundle instead, which is that entry with a
 * `registerCompiledPom` of the bundle's own: each loaded build's classes,
 * a module it imports lazily included, then reach only each other, and a
 * rebuild loaded beside them, refused or not, cannot change what they read.
 * That module imports the entry itself, which stays outside the build, as
 * `projectPackages` resolves it.
 */
const bundleRegistration = (): esbuild.Plugin => ({
  name: "ayme-bundle-registration",
  setup(build) {
    build.onResolve({ filter: /^@ayme-dev\/ayme\/internal$/ }, (args) =>
      args.namespace === BUNDLE_REGISTRATION || args.pluginData === RESOLVING
        ? undefined
        : { path: INTERNAL, namespace: BUNDLE_REGISTRATION }
    );
    build.onLoad({ filter: /.*/, namespace: BUNDLE_REGISTRATION }, () => ({
      contents: [
        `export * from "${INTERNAL}";`,
        `import { buildRegistration } from "${INTERNAL}";`,
        "export const registerCompiledPom = buildRegistration();",
      ].join("\n"),
      loader: "js",
    }));
  },
});

/**
 * Leaves every installed package the Page Objects import out of the build,
 * imported from the file the project installed: Node then loads the
 * project's own copies, wherever the built module is. An import that
 * resolves to the project's own source, such as one through a tsconfig path
 * alias, is built with the rest.
 *
 * `@ayme-dev/ayme` is always the copy installed for `projectDir`, the one
 * the compiler and the Node Host come from: a class registers with the copy
 * its module imports, and a model in a linked folder with an install of its
 * own would otherwise register with that one, which the Node Host never
 * reads.
 */
const projectPackages = (projectDir: string): esbuild.Plugin => ({
  name: "ayme-project-packages",
  setup(build) {
    build.onResolve({ filter: /^[^./#]/ }, async (args) => {
      if (isBuiltin(args.path)) return { external: true };
      if (args.pluginData === RESOLVING) return undefined;
      const resolveDir = AYME_IMPORT.test(args.path)
        ? projectDir
        : args.resolveDir;
      const resolved = await build.resolve(args.path, {
        kind: args.kind,
        importer: args.importer,
        resolveDir,
        pluginData: RESOLVING,
      });
      if (resolved.errors.length > 0) return { errors: resolved.errors };
      if (!installedPackage(args.path, resolveDir))
        return { path: resolved.path };
      // An import takes an absolute path on Windows only as a URL, and a
      // require takes no URL.
      const required = args.kind.startsWith("require-");
      return {
        path: required ? resolved.path : pathToFileURL(resolved.path).href,
        external: true,
      };
    });
  },
});

/** The files esbuild tries for an import of `path` from `dir`, in the order
 * of its default extensions. */
const candidatesOf = (path: string, dir: string) => {
  const base = join(dir, path);
  const extensions = [".tsx", ".ts", ".jsx", ".js", ".css", ".json"];
  return [
    base,
    ...extensions.map((extension) => base + extension),
    ...extensions.map((extension) => join(base, `index${extension}`)),
  ];
};

/** Tells `reads` of each file of the project the build loads, whether the
 * build succeeds or not, and of each file a relative import could reach,
 * which a file that does not exist yet may fix: the source an edit
 * changes. */
const readFiles = (reads: (file: string) => void): esbuild.Plugin => ({
  name: "ayme-read-files",
  setup(build) {
    build.onResolve({ filter: /^\.\.?(\/|$)/ }, ({ path, resolveDir }) => {
      for (const candidate of candidatesOf(path, resolveDir))
        if (!installed(candidate)) reads(candidate);
      return undefined;
    });
    build.onLoad({ filter: /.*/ }, ({ path }) => {
      if (!installed(path)) reads(path);
      return undefined;
    });
  },
});

/** The entry built into one ES module, with what esbuild tells of its files,
 * or the build's messages; `reads` hears of each file of the project it
 * reads. */
const bundle = (
  entry: string,
  compiler: CompilerEntry,
  reads: (file: string) => void,
  skipIndexFiles: boolean
) => {
  // The project folder, which holds the ayme folder.
  const projectDir = join(dirname(entry), "..");
  return Effect.tryPromise({
    try: () =>
      esbuild.build({
        // Messages name files from the project folder.
        absWorkingDir: projectDir,
        entryPoints: [entry],
        bundle: true,
        platform: "node",
        format: "esm",
        write: false,
        metafile: true,
        outfile: "page-objects.mjs",
        // The module loads from a temporary folder that is gone once it
        // has, so its sources are named by URL from the project folder,
        // where a source map's relative paths would point into that one.
        sourcemap: "inline",
        sourceRoot: `${pathToFileURL(projectDir).href}/`,
        define: OWN_PLACE,
        // For what the build leaves to run time, such as a package, which
        // esbuild requires with the `require` it finds: an ES module has none.
        banner: {
          js: `import { createRequire as __ayme_createRequire } from "node:module"; const require = __ayme_createRequire(${JSON.stringify(entry)});`,
        },
        // A class keeps the name it is declared with, which the entry check
        // compares, where two of one name would otherwise be renamed apart.
        keepNames: true,
        logLevel: "silent",
        plugins: [
          readFiles(reads),
          bundleRegistration(),
          projectPackages(projectDir),
          pageObjectModels(compiler, reads, skipIndexFiles),
          ownPlaces(),
        ],
      }),
    catch: (failure) => failure as esbuild.BuildFailure,
  }).pipe(
    Effect.map(({ outputFiles, metafile }) => ({
      code: outputFiles[0]!.text,
      metafile,
    })),
    Effect.catch((failure) => {
      const errors = failure.errors?.map((error) => ({
        ...asWritten(error),
        notes: error.notes.map(asWritten),
      }));
      return Effect.promise(() =>
        esbuild.formatMessages(errors ?? [{ text: String(failure) }], {
          kind: "error",
          color: false,
        })
      ).pipe(
        Effect.flatMap((messages) =>
          Effect.fail(buildFailed(entry, messages, errors ?? []))
        )
      );
    })
  );
};

/** Why the start failed when the built module of `entry` could not be
 * written to a file in `folder`, which Node imports it from. */
const notWritten = (entry: string, folder: string, cause: unknown) =>
  new SessionStartError(
    `ayme could not write the built Page Objects of ${entry} to a file in ${folder}: ${cause instanceof Error ? cause.message : String(cause)}`
  );

/** Imports `code` as an ES module, from a file of its own that is removed
 * once it loaded. */
const load = (
  { code, metafile }: { code: string; metafile: esbuild.Metafile },
  entry: string,
  projectDir: string
) =>
  Effect.acquireUseRelease(
    Effect.tryPromise({
      try: () => mkdtemp(join(tmpdir(), "ayme-page-objects-")),
      catch: (cause) => notWritten(entry, tmpdir(), cause),
    }),
    (folder) =>
      Effect.tryPromise({
        try: async () => {
          const file = join(folder, "page-objects.mjs");
          await writeFile(file, code);
          return file;
        },
        catch: (cause) => notWritten(entry, folder, cause),
      }).pipe(
        Effect.flatMap((file) =>
          importFile<{ default?: unknown }>(
            file,
            `The Page Objects of ${entry}`,
            (cause) => circleAdvice(cause, metafile, projectDir)
          )
        )
      ),
    (folder) =>
      Effect.promise(() => rm(folder, { recursive: true, force: true }))
  );

/**
 * The entry built and loaded as it is written, which is how Playwright loads
 * its files. When that fails, it is tried once more with each model importing
 * past the index files, which load every file they list: one of those may not
 * load outside Playwright Test, or be a subclass of the class that imports the
 * index, which then loads before its base. Never past them at once: an index
 * can also be what loads classes that import each other in an order that works.
 * When both fail, the reason is that of the files as written. When only the
 * second try works, `skipped` hears that reason.
 */
const buildAndLoad = (
  entry: string,
  compilerEntry: CompilerEntry,
  reads: (file: string) => void,
  skipped: (asWritten: SessionStartError) => void,
  projectDir: string
) => {
  // One compiler for both tries, since it keeps what it read of the project.
  let compiler: ReturnType<CompilerEntry["createPomCompiler"]> | undefined;
  const shared: CompilerEntry = {
    PomCompileError: compilerEntry.PomCompileError,
    createPomCompiler: (options) =>
      (compiler ??= compilerEntry.createPomCompiler(options)),
  };
  const attempt = (skipIndexFiles: boolean) =>
    bundle(entry, shared, reads, skipIndexFiles).pipe(
      Effect.flatMap((built) => load(built, entry, projectDir))
    );
  return attempt(false).pipe(
    Effect.catch((asWritten) =>
      attempt(true).pipe(
        Effect.mapBoth({
          onFailure: () => asWritten,
          onSuccess: (module) => {
            skipped(asWritten);
            return module;
          },
        })
      )
    )
  );
};

/** Builds the project's Page Objects for Node and loads them, with the
 * project's own `@ayme-dev/ayme`; `reads` hears of each file of the
 * project the build reads, and `skipped` why the files failed as written, when
 * they load only past the index files. */
const buildForNode = (
  { entry, compiler, nodeHost }: ProjectAyme,
  projectDir: string,
  reads: (file: string) => void,
  skipped: (asWritten: SessionStartError) => void
): Effect.Effect<NodePageObjects, SessionStartError> =>
  importFile<CompilerEntry>(
    compiler,
    `The Page Object compiler of the project's @ayme-dev/ayme, ${compiler},`,
    typeScriptAdvice
  ).pipe(
    Effect.flatMap((compilerEntry) =>
      buildAndLoad(entry, compilerEntry, reads, skipped, projectDir)
    ),
    Effect.flatMap((module) => pageObjectClasses(module, entry)),
    Effect.map((classes) => ({ classes, nodeHost, projectDir }))
  );

/** The build of the Page Objects of the project in `projectDir`, on its own
 * `@ayme-dev/ayme`, which must be `aymeVersion`, this ayme's version. Its
 * edits are those to its entry and to the files its builds read, watched
 * for as long as the layer lives. */
export const projectPageObjects = (
  projectDir: string,
  aymeVersion: string
): Layer.Layer<PageObjectsBuild> =>
  Layer.effect(
    PageObjectsBuild,
    Effect.gen(function* () {
      const watch = sourceWatch();
      let indexFilesSkipped: SessionStartError | undefined;
      yield* Effect.addFinalizer(() => Effect.sync(watch.close));
      return {
        build: Effect.suspend(() => {
          let skipped: SessionStartError | undefined;
          watch.began();
          // Watched also when it is missing, so its return is an edit.
          watch.reads(join(projectDir, ENTRY));
          return projectAyme(projectDir, aymeVersion).pipe(
            Effect.flatMap((project) =>
              buildForNode(
                project,
                projectDir,
                watch.reads,
                (asWritten) => (skipped = asWritten)
              )
            ),
            Effect.onExit((exit) =>
              Effect.sync(() => {
                watch.finished(Exit.isFailure(exit));
                indexFilesSkipped = skipped;
              })
            )
          );
        }),
        edits: watch.edits,
        unwatched: watch.lost,
        indexFilesSkipped: () => indexFilesSkipped,
      };
    })
  );
