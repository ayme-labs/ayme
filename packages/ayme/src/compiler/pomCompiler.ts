import { typeScriptVersion } from "./typescriptApi";

import type { PomManifest } from "../shared";

import {
  derivePomManifests,
  type SkippedPomMethod,
} from "./derivePomManifests";
import { createPomTransform, type PomPrograms } from "./transformPomModule";
import { PomCompileError } from "./pomCompileError";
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
      const transformed = transform(source, fileName, onDependencies);
      if (!transformed) return null;
      return {
        code:
          emit === "js"
            ? transpileCompiled(
                transformed.code,
                source,
                fileName.split("?")[0]!
              )
            : transformed.code,
        dependencies: transformed.dependencies,
      };
    },
    transpile: (fileName, source) => transpilePomModule(source, fileName),
    invalidate: () => programs.clear(),
    derivePomManifests: (fileName) =>
      derivePomManifests(fileName, { tsconfigPath }),
  };
}

/**
 * `compiled`, the compiler's output for `source`, transpiled to JavaScript.
 * When it does not transpile, the error is the one `source` gives, if it
 * gives one: its lines and columns are those of the file as written. Else
 * the error names the file alone, since its positions are in `compiled`.
 */
function transpileCompiled(compiled: string, source: string, fileName: string) {
  try {
    return transpilePomModule(compiled, fileName);
  } catch (error) {
    transpilePomModule(source, fileName);
    // TypeScript's own failures pass as they are.
    if (!(error instanceof PomCompileError)) throw error;
    throw new PomCompileError(
      error.diagnostics.map(({ text }) => ({ text, file: fileName }))
    );
  }
}
