import { createRequire } from "node:module";

import { defineConfig } from "tsdown";

import { bundledPackages } from "./bundledPackages.config.ts";
import { toolbarCss, windowCss } from "./windowCss.config.ts";

/** The design system's purple mark: the window's favicon, in either colour
 * scheme. */
const mark = createRequire(import.meta.url).resolve(
  "@ayme-dev/design-system/logo/mark-small.svg"
);

// Omit build-machine source paths, not copyright or license comments.
const inputOptions = { experimental: { attachDebugInfo: "none" as const } };

export default defineConfig([
  {
    // The recorder window: index.html and one script, which the engine
    // serves from the folder it is handed. Everything the script needs is
    // inside it, React and the channel's client included: nothing is left to
    // resolve where it is served. The whole of dist is cleaned, not only
    // this build's folder.
    clean: ["dist"],
    inputOptions,
    dts: false,
    entry: { window: "src/app/main.tsx" },
    outDir: "dist/window",
    format: ["esm"],
    platform: "browser",
    outExtensions: () => ({ js: ".js" }),
    // Pick React's production build now.
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    // Radix marks its modules "use client", which means nothing here.
    suppressWarnings: [/module level directive "use client"/],
    plugins: [windowCss(), bundledPackages()],
    // lucide-react has no exports map: its ES build keeps each icon apart,
    // so only those used stay.
    alias: { "lucide-react": "lucide-react/dist/esm/lucide-react.mjs" },
    deps: { alwaysBundle: [/.*/] },
    copy: [
      { from: "src/app/index.html", to: "dist/window" },
      { from: mark, to: "dist/window" },
    ],
    minify: true,
  },
  {
    // The window as an Agent App shows it in its chat (MCP Apps): one
    // module, which `ayme mcp` puts inside the page it hands the Agent App,
    // since an Agent App loads no script from elsewhere. It carries the MCP
    // Apps SDK beside what the window's script carries.
    clean: false,
    inputOptions,
    dts: false,
    entry: { agentApp: "src/app/agentApp.tsx" },
    outDir: "dist/agent-app",
    format: ["esm"],
    platform: "browser",
    outExtensions: () => ({ js: ".js" }),
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    suppressWarnings: [/module level directive "use client"/],
    // Its own list: the builds run side by side.
    plugins: [windowCss(), bundledPackages("agent-app-bundled-packages.json")],
    alias: { "lucide-react": "lucide-react/dist/esm/lucide-react.mjs" },
    deps: { alwaysBundle: [/.*/] },
    minify: true,
  },
  {
    // The in-page toolbar: one classic script, which the engine runs in
    // every recorded document before the page's own. The CLI hands the
    // engine its path. React, the design system and the stylesheet are
    // inside it, and nothing of it leaks into the page's globals.
    clean: false,
    inputOptions: {
      ...inputOptions,
      // The window's channel client shares the channel slice's front door
      // with the toolbar's, and tRPC does not say that importing it does
      // nothing: it is left out here, since the toolbar opens no socket.
      treeshake: {
        moduleSideEffects: (id: string) =>
          /[\\/]@trpc[\\/]/.test(id) ? false : undefined,
      },
    },
    dts: false,
    entry: { toolbar: "src/app/toolbar.tsx" },
    outDir: "dist/toolbar",
    format: ["iife"],
    platform: "browser",
    outputOptions: { entryFileNames: "[name].js" },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    suppressWarnings: [/module level directive "use client"/],
    // Its own list: the builds run side by side.
    plugins: [toolbarCss(), bundledPackages("toolbar-bundled-packages.json")],
    alias: { "lucide-react": "lucide-react/dist/esm/lucide-react.mjs" },
    deps: { alwaysBundle: [/.*/] },
    minify: true,
  },
]);
