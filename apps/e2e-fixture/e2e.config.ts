import { server, type E2EConfig } from "e2e";
import { web } from "@e2e-dev/web";

export default {
  tests: "tests/**/*.e2e.ts",
  timeout: 30_000,
  workers: 1,
  reporters: ["list"],
  services: {
    shop: server({
      executable: "node",
      args: ["app/server.ts"],
      env: ({ port }) => ({ PORT: String(port) }),
    }),
  },
  targets: [{ name: "chromium", engine: web({ app: { service: "shop" } }) }],
} satisfies E2EConfig;
