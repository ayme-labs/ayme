import { fileURLToPath } from "node:url";

import { defineConfig } from "vite";

/** Serves the fixture pages, which a Session of the `ayme` command opens. */
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  // The tests' configs pick a free port and pass it with --port.
  server: { host: "127.0.0.1", strictPort: true },
});
