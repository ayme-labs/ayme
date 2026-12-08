import { defineConfig } from "tsdown";

export default defineConfig({
  clean: true,
  // Omit build-machine source paths, not copyright or license comments.
  inputOptions: { experimental: { attachDebugInfo: "none" } },
  // The `ayme` command, which runs in Node.
  entry: { ayme: "src/ayme.ts" },
  format: ["esm"],
  platform: "node",
});
