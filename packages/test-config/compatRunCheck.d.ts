import type { Reporter } from "vitest/node";

declare module "vitest" {
  interface TaskMeta {
    compatProjects?: readonly string[];
  }
}

export declare class CompatRunCheck implements Reporter {
  constructor(projects: readonly string[]);
  onTestRunEnd: NonNullable<Reporter["onTestRunEnd"]>;
}
