import { typeScriptVersion } from "./typescriptApi";

import type { PomManifest } from "../shared";

import {
  derivePomManifests,
  type SkippedPomMethod,
} from "./derivePomManifests";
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
  /**
   * Receives, for each compiled file, the public methods of its Page Object
   * Models and their Page Object Children that are neither actions nor
   * declared Page Object Children.
   */
  onSkipped?: (fileName: string, methods: SkippedPomMethod[]) => void;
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
   * `"ts"` keeps TypeScript for a bundler that transpiles the module itself;
   * `"js"` transpiles it, decorators included.
   */
  emit: "ts" | "js";
  /**
   * Receives the files the compile reads before it derives anything, so a
   * bundler still watches them when the compile throws.
   */
  onDependencies?: (dependencies: readonly string[]) => void;
};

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
  const { tsconfigPath, onSkipped } = options;
  const programs: PomPrograms = new Map();
  const transform = createPomTransform({ tsconfigPath }, onSkipped, programs);
  return {
    compile(fileName, source, { emit, onDependencies }) {
      // Without a byte order mark, which the transpile leaves out, so the
      // positions of the import rewrites are those of the text it reads.
      const text = emit === "js" ? source.replace(/^\uFEFF/, "") : source;
      const transformed = transform(text, fileName, onDependencies);
      if (!transformed) return null;
      return {
        code:
          emit === "js"
            ? transpilePomModule(
                text,
                fileName.split("?")[0]!,
                transformed.projectOptions,
                registerPomModule(
                  transformed.manifests,
                  transformed.replacements
                )
              )
            : transformed.code,
        dependencies: transformed.dependencies,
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
