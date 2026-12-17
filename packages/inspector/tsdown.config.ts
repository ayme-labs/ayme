import { readFileSync } from "node:fs";

import { defineConfig, type Rolldown } from "tsdown";

import { inspectorCss } from "./inspectorCss.config.ts";

/** Emits `THIRD_PARTY_NOTICES.txt`: this package's hand-kept file, then the
 * design system's, whose components are copied from shadcn/ui, not installed,
 * so the design system's file is the one copy of their notice. */
function thirdPartyNotices(): Rolldown.Plugin {
  const read = (path: string) =>
    readFileSync(new URL(path, import.meta.url), "utf8");
  return {
    name: "ayme-inspector-third-party-notices",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "THIRD_PARTY_NOTICES.txt",
        source: `${read("./THIRD_PARTY_NOTICES.txt")}\n${read("../design-system/THIRD_PARTY_NOTICES.txt")}`,
      });
      // The bundle draws the ayme mark, which the package's license leaves out.
      this.emitFile({
        type: "asset",
        fileName: "TRADEMARKS.md",
        source: read("../design-system/TRADEMARKS.md"),
      });
    },
  };
}

const shared = {
  format: ["esm"] as ["esm"],
  // Pick React's production build now: the output must not depend on the
  // host's bundler replacing process.env.NODE_ENV.
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  // Radix marks its modules "use client", a React Server Components boundary
  // that means nothing in this browser-only bundle.
  suppressWarnings: [/module level directive "use client"/],
  plugins: [inspectorCss()],
  // lucide-react has no exports map, so the bundler would take its "main":
  // one CommonJS file that holds every icon and can't be tree-shaken. Its ES
  // build keeps each icon in a module of its own, so only those used stay.
  alias: { "lucide-react": "lucide-react/dist/esm/lucide-react.mjs" },
};

export default defineConfig([
  {
    ...shared,
    clean: true,
    // Bundled third-party code keeps its license notices (see the file).
    plugins: [...shared.plugins, thirdPartyNotices()],
    dts: true,
    entry: {
      index: "src/index.ts",
    },
    deps: {
      // The Inspector brings its own React: a host app may run another React
      // version, or none, and must never share or clash with this one.
      alwaysBundle: [/^react(-dom)?(\/|$)/, /^radix-ui(\/|$)/],
    },
  },
  {
    // The external build (ADR-0049): one script a Session's process serves
    // to a browser window on its own, and `ayme mcp` puts inside the page an
    // Agent App shows, so nothing is left to resolve there: React, ayme's contract
    // entry and the MCP Apps SDK are inside it, and the Inspector shares its
    // output with no other entry (a chunk would be a second file to serve).
    // Minified: no bundler reads it after this one, and an Agent App gets
    // the whole script inside every page it shows.
    ...shared,
    clean: false,
    dts: false,
    minify: true,
    entry: { external: "src/external.ts" },
    deps: {
      alwaysBundle: [
        /^react(-dom)?(\/|$)/,
        /^radix-ui(\/|$)/,
        /^@ayme-dev\//,
        /^@modelcontextprotocol\/ext-apps\//,
      ],
    },
  },
]);
