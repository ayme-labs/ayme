import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

import { inspectorCss } from "./inspectorCss.config.ts";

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
          include: ["src/**/*.test.{ts,tsx}"],
          exclude: ["src/**/*.component.test.{ts,tsx}"],
        },
      },
      {
        // Component tests render the panel, or one part of it, in Chromium,
        // handed fixture props or a scripted session, and drive it through
        // the Inspector's page objects on playwright-lite.
        extends: true,
        test: {
          name: "component",
          include: ["src/**/*.component.test.{ts,tsx}"],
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
