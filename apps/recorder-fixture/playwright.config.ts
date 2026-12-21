import { laneFiles } from "@ayme-dev/test-config/lanes";
import { defineConfig } from "@playwright/test";

const tests = laneFiles("e2e", "scripted-recorder");

export default defineConfig<{ recordedBrowser: "launch" | "attach" }>({
  testDir: "./tests",
  testMatch: tests.include,
  testIgnore: tests.exclude,
  reporter: "list",
  projects: [
    { name: "launch" },
    // The main recording test, the trace's and the dialog's, again on a
    // running browser the recorder attaches to.
    {
      name: "attach",
      use: { recordedBrowser: "attach" },
      testMatch: ["recording.spec.ts", "trace.spec.ts", "dialogs.spec.ts"],
      grep: /Finish writes the released Recording Package|by the package's own call ids|a dialog the recorded page opens/,
    },
  ],
});
