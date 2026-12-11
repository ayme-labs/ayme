import { configDefaults, defineConfig } from "vitest/config";

// One project per Lane, picked by the test file's suffix, so a run can name
// its Lane with --project (docs/testing.md#test-lanes).
export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          exclude: [
            ...configDefaults.exclude,
            "src/**/*.integration.test.ts",
            "src/**/*.check.test.ts",
          ],
        },
      },
      {
        extends: true,
        test: {
          name: "integration",
          include: ["src/**/*.integration.test.ts"],
        },
      },
      {
        extends: true,
        test: { name: "check", include: ["src/**/*.check.test.ts"] },
      },
    ],
  },
});
