import { laneFiles } from "@ayme-dev/test-config/lanes";
import { playwright } from "@vitest/browser-playwright";
import { configDefaults, defineConfig } from "vitest/config";

import { inspectorCss } from "./inspectorCss.config.ts";

// The "unit" project runs every Lane but component in jsdom: it kept its name
// when the integration and check tests were sorted out of it.
const jsdomLanes = laneFiles("unit", "integration", "check");

export default defineConfig({
  plugins: [inspectorCss()],
  // Prebundle the panel's dependencies up front. Discovered mid-run, they
  // are optimized again and load a second React.
  optimizeDeps: {
    include: [
      "react",
      "react-dom/client",
      "lucide-react",
      "radix-ui",
      "sugar-high/core",
      "sugar-high/lang/json",
      "sugar-high/lang/typescript",
    ],
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          environment: "jsdom",
          include: jsdomLanes.include,
          exclude: [...configDefaults.exclude, ...jsdomLanes.exclude],
        },
      },
      {
        // Component tests render one part of the panel in Chromium and drive
        // it through the Inspector's page objects on playwright-lite.
        extends: true,
        test: {
          name: "component",
          // Not laneFiles' exclude: it names the unit Lane's `*.test.ts`,
          // which matches every component file too.
          include: laneFiles("component").include,
          browser: {
            enabled: true,
            headless: true,
            // The panel's reduced motion only fades, so a box read after a
            // change is where it ends.
            provider: playwright({
              contextOptions: { reducedMotion: "reduce" },
            }),
            instances: [{ browser: "chromium" }],
            // A desktop viewport: the panel's layouts are sized for one.
            viewport: { width: 1280, height: 800 },
          },
        },
      },
    ],
  },
});
