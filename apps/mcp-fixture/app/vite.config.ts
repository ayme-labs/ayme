import { fileURLToPath } from "node:url";

import { defineConfig } from "vite";

/** Serves the fixture pages, which the tests' Sessions open, and the
 * stand-in Agent App. */
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  // The e2e config picks a free port and passes it with --port.
  server: { host: "127.0.0.1", strictPort: true },
});
