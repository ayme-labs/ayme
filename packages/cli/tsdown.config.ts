import { defineConfig } from "tsdown";

import { thirdPartyNotices } from "./thirdPartyNotices.config.ts";

export default defineConfig({
  clean: true,
  // Omit build-machine source paths, not copyright or license comments.
  inputOptions: { experimental: { attachDebugInfo: "none" } },
  // The `ayme` command, which runs in Node.
  entry: { cli: "src/cli.ts" },
  // What only some commands load, such as `ayme mcp`'s server, and what
  // they share with the entry, in a folder of its own beside it.
  outputOptions: { chunkFileNames: "chunks/[name]-[hash].mjs" },
  format: ["esm"],
  platform: "node",
  // The bundle holds Effect, whose documentation comments are most of its
  // size and name paths of their own examples.
  minify: true,
  // The window's built files, which the engine serves from the folder beside
  // this command's file, and the in-page toolbar's script beside them.
  // Copied into the output folder, wherever that is, as its `window` and
  // `toolbar` folders. The Inspector's external build, which a Session's
  // process serves to its Inspector window, goes into an `inspector` folder
  // with the notices of the third-party code it bundles.
  copy: ({ outDir }) => [
    { from: "../recorder-window/dist/window", to: outDir },
    { from: "../recorder-window/dist/toolbar", to: outDir },
    { from: "../inspector/dist/external.mjs", to: `${outDir}/inspector` },
    {
      from: "../inspector/dist/THIRD_PARTY_NOTICES.txt",
      to: `${outDir}/inspector`,
    },
    // Prototype: the skills this version ships, which `ayme mcp` serves
    // through the MCP Skills extension, so a skill always matches the
    // command the project installed.
    { from: "../../skills/ayme", to: `${outDir}/skills` },
    { from: "../../skills/ayme-capture", to: `${outDir}/skills` },
  ],
  plugins: [thirdPartyNotices()],
});
