import { laneFiles } from "@ayme-dev/test-config/lanes";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

import { inPageModule } from "./build/inPageModule.ts";

// The in-page module's own tests over Playwright Lite, in Chromium: its
// contract in the `liteFrame` lane, and what its page part counts as
// activity.
export default defineConfig({
  test: {
    projects: [
      {
        plugins: [inPageModule()],
        test: {
          name: "chromium",
          browser: {
            enabled: true,
            headless: true,
            instances: [{ browser: "chromium" }],
            provider: playwright(),
          },
          include: laneFiles("component").include,
        },
      },
    ],
  },
});
