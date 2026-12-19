import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

import { findPlaywrightConfig, playwrightConfigSettings } from "./index";

// Outside the repository, so only the stand-in Playwright resolves, unless a
// test names this package as the root.
let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "ayme-playwright-config-"));
  await writeFile(join(folder, "package.json"), "{}");
});
afterEach(() => rm(folder, { recursive: true }));

/** Installs a stand-in for @playwright/test whose config loader resolves
 * `projects` from any config whose own export is `raw`. */
async function installLoader(raw: unknown, projects: unknown[]) {
  const playwright = join(
    folder,
    "node_modules/@playwright/test/node_modules/playwright"
  );
  await mkdir(join(playwright, "lib/common"), { recursive: true });
  const version = JSON.stringify({ version: "1.65.0" });
  await writeFile(
    join(folder, "node_modules/@playwright/test/package.json"),
    version
  );
  await writeFile(join(playwright, "package.json"), version);
  await writeFile(
    join(playwright, "lib/common/index.js"),
    `exports.transform = { requireOrImport: async () => ({ default: ${JSON.stringify(raw)} }) };
exports.configLoader = { loadConfigFromFile: async () => ({ projects: ${JSON.stringify(projects)} }) };`
  );
}

it("finds the config npx playwright test finds in the folder, in its order", async () => {
  expect(findPlaywrightConfig(folder)).toBeUndefined();
  await writeFile(join(folder, "playwright.config.mjs"), "");
  expect(findPlaywrightConfig(folder)).toBe(
    join(folder, "playwright.config.mjs")
  );
  await writeFile(join(folder, "playwright.config.ts"), "");
  expect(findPlaywrightConfig(folder)).toBe(
    join(folder, "playwright.config.ts")
  );
});

it("takes a project's use over the config's top-level use, and Playwright's test id attribute where neither names one", async () => {
  const config = join(folder, "playwright.config.ts");
  await writeFile(config, "");
  await installLoader(
    { use: { actionTimeout: 1_000, baseURL: "http://localhost:3000" } },
    [{ project: { name: "chromium", use: { navigationTimeout: 2_000 } } }]
  );

  await expect(playwrightConfigSettings(config, folder)).resolves.toEqual({
    testIdAttribute: "data-testid",
    actionTimeout: 1_000,
    navigationTimeout: 2_000,
    baseURL: "http://localhost:3000",
  });
});

it("fails on a baseURL that is not a string", async () => {
  const config = join(folder, "playwright.config.ts");
  await writeFile(config, "");
  await installLoader({ use: { baseURL: 3000 } }, []);

  await expect(playwrightConfigSettings(config, folder)).rejects.toThrow(
    "top-level playwright.use.baseURL must be a string"
  );
});

it("names the settings the projects disagree on", async () => {
  const config = join(folder, "playwright.config.ts");
  await writeFile(config, "");
  await installLoader({}, [
    { project: { name: "chromium", use: { actionTimeout: 1_000 } } },
    {
      project: {
        name: "firefox",
        use: {
          actionTimeout: 2_000,
          testIdAttribute: "data-qa",
          baseURL: "http://localhost:3000",
        },
      },
    },
  ]);

  await expect(playwrightConfigSettings(config, folder)).rejects.toThrow(
    "Playwright projects have different supported settings (testIdAttribute, actionTimeout, baseURL)."
  );
  await expect(
    playwrightConfigSettings(config, folder, "firefox")
  ).resolves.toEqual({
    testIdAttribute: "data-qa",
    actionTimeout: 2_000,
    baseURL: "http://localhost:3000",
  });
});

// The Playwright canary runs this one on the newest Playwright Test, so a
// minor that breaks the private loader fails there before the bump does.
// Loading the real Playwright Test and compiling the config took 5.3 s on a
// slow CI runner, over Vitest's 5 s default.
it(
  "loads the settings of a real config with the installed Playwright Test",
  { timeout: 30_000 },
  async () => {
    const config = join(folder, "playwright.config.ts");
    await writeFile(
      config,
      `export default {
  use: { testIdAttribute: "data-pw", actionTimeout: 11 },
  projects: [{ name: "chromium", use: { navigationTimeout: 22 } }],
};
`
    );
    const packageRoot = fileURLToPath(new URL("..", import.meta.url));

    await expect(
      playwrightConfigSettings(config, packageRoot)
    ).resolves.toEqual({
      testIdAttribute: "data-pw",
      actionTimeout: 11,
      navigationTimeout: 22,
    });
  }
);
