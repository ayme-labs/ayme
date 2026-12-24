import { web } from "@e2e-dev/web";
import type { E2EConfig } from "e2e";

import config from "./e2e.config";
import { aymeSession } from "./tests/aymeSession";

/** The same tests in the browser of the project's Session. */
export default {
  ...config,
  targets: [
    {
      name: "session",
      engine: web({ app: { service: "shop" }, browser: aymeSession() }),
    },
  ],
} satisfies E2EConfig;
