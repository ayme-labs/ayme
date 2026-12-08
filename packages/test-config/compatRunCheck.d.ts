import type { Reporter } from "vitest/node";

declare module "vitest" {
  interface TaskMeta {
    /** Names the projects this test must pass in so the reporter can recognize declared skips elsewhere. */
    compatProjects?: readonly string[];
  }
}

export declare class CompatRunCheck implements Reporter {
  constructor(projects: readonly string[]);
  onTestRunEnd: NonNullable<Reporter["onTestRunEnd"]>;
}
