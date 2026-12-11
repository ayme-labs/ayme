import { defineConfig } from "@playwright/test";

export default defineConfig<{ recordedBrowser: "launch" | "attach" }>({
  testDir: "./tests",
  reporter: "list",
  projects: [
    { name: "launch", testIgnore: "**/*.scripted.spec.ts" },
    // The scripted-recorder Lane: the built window and toolbar on a recorder
    // whose browser the test plays (startScriptedRecorder), so no Chromium
    // is recorded and no Playwright version matters.
    { name: "scripted", testMatch: "**/*.scripted.spec.ts" },
    // The main recording test, and the trace's, again on a running browser
    // the recorder attaches to.
    {
      name: "attach",
      use: { recordedBrowser: "attach" },
      testMatch: ["recording.spec.ts", "trace.spec.ts"],
      grep: /Finish writes the released Recording Package|by the package's own position numbers/,
    },
  ],
});
