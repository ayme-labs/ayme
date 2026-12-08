import { defineConfig } from "tsdown";

export default defineConfig({
  clean: true,
  // Omit build-machine source paths, not copyright or license comments.
  inputOptions: { experimental: { attachDebugInfo: "none" } },
  dts: true,
  // The types name Playwright's own, which a caller has from the
  // project's Playwright: they stay Playwright's, not a copy of them.
  deps: { neverBundle: ["playwright-core"] },
  // The Playwright config loader on its own too, so the build plugin bundles
  // it without Effect.
  entry: {
    index: "src/index.ts",
    "playwright-config": "src/playwrightConfig.ts",
  },
  format: ["esm"],
  platform: "node",
});
