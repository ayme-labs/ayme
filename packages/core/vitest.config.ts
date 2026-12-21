import { laneFiles } from "@ayme-dev/test-config/lanes";
import { configDefaults, defineConfig } from "vitest/config";

const tests = laneFiles("unit", "integration");

export default defineConfig({
  test: {
    include: tests.include,
    exclude: [...configDefaults.exclude, ...tests.exclude],
  },
});
