import { laneFiles } from "@ayme-dev/test-config/lanes";
import { configDefaults, defineConfig } from "vitest/config";

/** The compatibility suite, this package on stock Playwright: it starts
 * Chromium, so it runs on its own, with `pnpm test:compat`. */
export const compatTests = laneFiles("compat").include;

const tests = laneFiles("unit", "integration", "check");

export default defineConfig({
  test: {
    include: tests.include,
    exclude: [...configDefaults.exclude, ...tests.exclude],
  },
});
