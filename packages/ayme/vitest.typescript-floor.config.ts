import { createRequire } from "node:module";

import { laneFiles } from "@ayme-dev/test-config/lanes";
import { configDefaults, defineConfig } from "vitest/config";

// The compiler's unit and integration tests on the floor of the TypeScript
// peer range: the compiler runs on the project's own TypeScript.
const tests = laneFiles("unit", "integration");
// Vitest reads globs from `dir`, so narrowing by `dir` would look under src/compiler/src.
const inCompiler = (glob: string) => glob.replace(/^src\//, "src/compiler/");

export default defineConfig({
  resolve: {
    alias: {
      typescript: createRequire(import.meta.url).resolve("typescript-floor"),
    },
  },
  test: {
    name: "compiler on TypeScript 5.4",
    include: tests.include.map(inCompiler),
    exclude: [...configDefaults.exclude, ...tests.exclude.map(inCompiler)],
    // Each file builds TypeScript Programs; parallel files contend on CI.
    fileParallelism: false,
  },
});
