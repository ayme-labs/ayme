import { createServer, type AddressInfo } from "node:net";
import { defineConfig, devices } from "@playwright/test";

// ponytail: the port is released before the server binds it, so another
//   process could take it in between; the server's bind then fails loudly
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
const port = Number(
  (process.env.AYME_E2E_PORT_PLAYGROUND ??= String(await freePort()))
);

/** Each address the playground is deployed to, and the folder its build is
 * written to for the tests. */
const builds = {
  "/ayme/": "dist/e2e/ayme",
  "/playground/": "dist/e2e/playground",
};
const build = Object.entries(builds)
  .map(
    ([base, folder]) => `pnpm exec vite build --base ${base} --outDir ${folder}`
  )
  .join(" && ");
const serve = Object.entries(builds)
  .map(([base, folder]) => `${base}=${folder}`)
  .join(" ");

export default defineConfig({
  testDir: "./tests",
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${port}`,
  },
  webServer: {
    // The built playground, as it is deployed: built for each address.
    command: `${build} && node tests/servePages.ts ${port} ${serve}`,
    url: `http://127.0.0.1:${port}/ayme/`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
