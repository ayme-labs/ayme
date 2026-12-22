import { defineConfig } from "@playwright/test";

import e2e from "./playwright.config";

/** What `pnpm measure` runs: the measurements, on the end-to-end tests'
 * pages. They are apart from the tests, and named as none, since a time
 * varies too much with the machine to pass or fail on. */
export default defineConfig({
  ...e2e,
  testDir: "./measure",
  testMatch: "*.ts",
  // One at a time: a second browser would take from the time measured.
  workers: 1,
});
