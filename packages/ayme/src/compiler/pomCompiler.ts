import { typeScriptVersion } from "./typescriptApi";

import type { PomManifest } from "../shared";

import { derivePomManifests } from "./derivePomManifests";
import { ownFileImports } from "./ownFileImports";
import { projectCompilerOptions } from "./pomProgram";
import { registerPomModule } from "./registerPomModule";
import { createPomTransform, type PomPrograms } from "./transformPomModule";
import { transpilePomModule } from "./transpilePomModule";
import { assertSupportedTypeScript } from "./typescriptPeer";

export type PomCompilerOptions = {
  /**
   * The tsconfig the compiler reads. Without it, each module compiles with
   * the nearest tsconfig.
   */
  tsconfigPath?: string;
};

/** A compiled Page Object Model module. */
export type CompiledPom = {
  code: string;
  /**
   * The files the compile read: the tsconfig project's inputs and the
   * module's imports. A bundler watches them and recompiles the module when
   * one changes.
   */
  dependencies: readonly string[];
};

export type PomCompileOptions = {
  /**
   * Receives the files the compile reads before it derives anything, so a
   * bundler still watches them when the compile throws.
   */
  onDependencies?: (dependencies: readonly string[]) => void;
} & (
  | {
      /** Keeps TypeScript for a bundler that transpiles the module itself. */
      emit: "ts";
    }
  | {
      /** Transpiles the module to JavaScript, decorators included. */
      emit: "js";
      /**
       * Imports each name from the file that declares it, past any index file
       * between, so the module loads nothing else behind that index.
       */
      skipIndexFiles?: boolean;
    }
);

/**
 * The Page Object compiler of one build. It keeps one TypeScript Program per
 * tsconfig project until `invalidate`, because a Program per module made up
 * most of an example app's build; the bundler adapter that owns it says when
 * its inputs may have changed, or gives each build a compiler of its own.
 * Not a process-wide cache: nothing would ever clear it.
 */
export type PomCompiler = {
  /**
   * The Page Object Model module `fileName` compiled from `source`, or null
   * when it declares no Page Object Model. `fileName` may carry a query.
   */
  compile(
    fileName: string,
    source: string,
    options: PomCompileOptions
  ): CompiledPom | null;
  /** Any module transpiled to JavaScript, as `compile` emits it. */
  transpile(fileName: string, source: string): string;
  /** Drops the cached Programs: a build started or ended, or a file changed. */
  invalidate(): void;
  /** The manifests of each Page Object Model in `fileName`, read afresh. */
  derivePomManifests(fileName: string): PomManifest[];
};

export function createPomCompiler(
  options: PomCompilerOptions = {}
): PomCompiler {
  assertSupportedTypeScript(typeScriptVersion);
  const { tsconfigPath } = options;
  const programs: PomPrograms = new Map();
  const transform = createPomTransform({ tsconfigPath }, programs);
  return {
    compile(id, source, options) {
      const transformed = transform(source, id, options.onDependencies);
      if (!transformed) return null;
      const { manifests, program, dependencies } = transformed;
      if (options.emit === "ts")
        return { code: transformed.code, dependencies };
      const fileName = id.split("?")[0]!;
      return {
        code: transpilePomModule(
          source,
          fileName,
          program.getCompilerOptions(),
          {
            before: [registerPomModule(manifests)],
            after: options.skipIndexFiles
              ? [ownFileImports(fileName, program)]
              : [],
          }
        ),
        dependencies,
      };
    },
    transpile: (fileName, source) =>
      transpilePomModule(
        source,
        fileName,
        projectCompilerOptions(fileName, { tsconfigPath })
      ),
    invalidate: () => programs.clear(),
    derivePomManifests: (fileName) =>
      derivePomManifests(fileName, { tsconfigPath }),
  };
}
