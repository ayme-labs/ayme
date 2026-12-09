import { fileURLToPath } from "node:url";

import { defineConfig } from "vite";

import { compilePageObjects } from "./compilePageObjects";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/**
 * Serves the e2e fixture pages with the built Inspector and runtime: the
 * workspace packages resolve to their `dist`, as they ship. The fixture's
 * plugin compiles and registers the Page Objects in `ayme/pom/`. The one
 * exception is the Inspector's own Page Object, which the dogfood page
 * registers: test support resolves to source (ADR-0057), and the path in
 * tsconfig.json has the plugin compile it too.
 */
export default defineConfig({
  root: here("."),
  // No `inspector: true`: startAyme mounts the Inspector itself, so the page
  // can report a mount that throws.
  plugins: [compilePageObjects()],
  // The e2e config picks a free port and passes it with --port.
  server: { host: "127.0.0.1", strictPort: true },
});
