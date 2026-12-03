import { claudeCode } from "@e2e-dev/acp";
import type { E2EConfig } from "e2e";

import base from "./e2e.config";

// The goal twins' own config: an agent for their goals, and the stable setup
// their recordings need to replay.

// Each goal runs a coding agent on a model through this machine's login, and
// CI has neither, so the goal files never run there.
if (process.env.CI)
  throw new Error(
    "e2e.goals.config.ts runs an agent on a model, and CI has none: run the goal tests on your own machine."
  );

const [target] = base.targets;

export default {
  ...base,
  tests: "tests/goals/**/*.goal.ts",
  // A goal runs live for up to tens of seconds on a recording run, and one
  // test (each tool's page, in toolsLens) runs a goal per live tool.
  timeout: 900_000,
  // Apart from the default config's, so its reports stay their own; .e2e/
  // is gitignored. The cache's directory is pinned by `pnpm test:goals`.
  output: ".e2e/goals",
  cache: { mode: "read-write" },
  workers: 1,
  targets: [
    {
      ...target,
      app: {
        ...target.app,
        // The cache keys by the app's origin unless told otherwise, and the
        // runner picks the app's port.
        identity: "inspector-fixture",
        command: { ...target.app.command, log: ".e2e/logs/goals-app.log" },
      },
    },
  ],
  agents: {
    default: {
      executor: claudeCode({
        model: "sonnet",
        system:
          "You are testing the ayme Inspector panel. Carry out each goal through the panel's controls, never by acting on the page under it.",
      }),
    },
  },
} satisfies E2EConfig;
