import { fileURLToPath, URL } from "node:url";

import { laneFiles } from "@ayme-dev/test-config/lanes";
import vue from "@vitejs/plugin-vue";
import { configDefaults, defineConfig } from "vitest/config";

const lanes = laneFiles("unit", "integration");

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    include: lanes.include,
    exclude: [...configDefaults.exclude, ...lanes.exclude],
  },
});
