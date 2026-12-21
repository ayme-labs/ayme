import { configDefaults, defineConfig } from "vitest/config";

import { laneFiles } from "@ayme-dev/test-config/lanes";

const { include, exclude } = laneFiles("unit", "integration", "check");

export default defineConfig({
  test: {
    include,
    exclude: [...configDefaults.exclude, ...exclude],
  },
});
