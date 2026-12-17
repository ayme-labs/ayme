import { createServer, type AddressInfo } from "node:net";
import { defineConfig, devices } from "@playwright/test";

// ponytail: the port is released before the server binds it, so another
//   process could take it in between; `--strictPort` makes that fail loudly
//   instead of silently hitting the wrong server.
const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });

// Written back to `process.env` so Playwright workers, which re-load this
// config, resolve the same port.
export const port = Number(
  (process.env.AYME_E2E_PORT_MCP ??= String(await freePort()))
);
export const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./tests",
  reporter: "list",
  // Each test starts a Session with a browser of its own, so two at a time.
  workers: 2,
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
  },
  webServer: {
    command: `pnpm exec vite --config app/vite.config.ts --port ${port} --strictPort`,
    // The fixture has no page at its root.
    url: `${baseURL}/shop.html`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
