import { laneFiles } from "@ayme-dev/test-config/lanes";
import { configDefaults, defineConfig } from "vitest/config";

import { inPageModule } from "./build/inPageModule.ts";

// Every Lane of the package but component, which runs in Chromium with
// `pnpm test:e2e` (vitest.browser.config.ts).
const tests = laneFiles("unit", "integration", "runtime", "check", "package");

export default defineConfig({
  plugins: [inPageModule()],
  test: {
    include: tests.include,
    exclude: [...configDefaults.exclude, ...tests.exclude],
  },
});
