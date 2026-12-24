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
 * `projects` from any config whose own export is `raw`, or the expression
 * `raw` spells when it is a string. */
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
    `exports.transform = { requireOrImport: async () => ({ default: ${typeof raw === "string" ? raw : JSON.stringify(raw)} }) };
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
    [
      {
        project: {
          name: "chromium",
          use: { navigationTimeout: 2_000, locateOnlyVisible: true },
        },
      },
    ]
  );

  await expect(playwrightConfigSettings(config, folder)).resolves.toEqual({
    testIdAttribute: "data-testid",
    actionTimeout: 1_000,
    navigationTimeout: 2_000,
    baseURL: "http://localhost:3000",
    locateOnlyVisible: true,
  });
});

// Each value as source text, as JSON has no Infinity.
it.each([
  ["testIdAttribute", '""', "a non-empty string"],
  ["testIdAttribute", "3", "a non-empty string"],
  ["testIdAttribute", '["data-qa"]', "a non-empty string"],
  ["actionTimeout", "-1", "a non-negative finite number"],
  ["actionTimeout", '"5"', "a non-negative finite number"],
  ["navigationTimeout", "Infinity", "a non-negative finite number"],
  ["baseURL", "3000", "a string"],
  ["locateOnlyVisible", '"yes"', "a boolean"],
])("fails on a %s of %s", async (option, value, expected) => {
  const config = join(folder, "playwright.config.ts");
  await writeFile(config, "");
  await installLoader(`{ use: { ${option}: ${value} } }`, []);

  await expect(playwrightConfigSettings(config, folder)).rejects.toThrow(
    `top-level playwright.use.${option} must be ${expected}`
  );
});

// A project's use overrides the top-level one before a false is left out.
it.each([
  ["without projects", { use: { locateOnlyVisible: false } }, [], {}],
  [
    "in a project beside one that leaves it out",
    {},
    [
      { project: { name: "chromium", use: { locateOnlyVisible: false } } },
      { project: { name: "firefox" } },
    ],
    { testIdAttribute: "data-testid" },
  ],
  [
    "in a project, over a top-level true",
    { use: { locateOnlyVisible: true } },
    [{ project: { name: "chromium", use: { locateOnlyVisible: false } } }],
    { testIdAttribute: "data-testid" },
  ],
])(
  "takes a locateOnlyVisible of false, Playwright's default, as left out: %s",
  async (_, raw, projects, settings) => {
    const config = join(folder, "playwright.config.ts");
    await writeFile(config, "");
    await installLoader(raw, projects);

    await expect(
      playwrightConfigSettings(config, folder)
    ).resolves.toStrictEqual(settings);
  }
);

it("takes a timeout of 0", async () => {
  const config = join(folder, "playwright.config.ts");
  await writeFile(config, "");
  await installLoader({ use: { actionTimeout: 0 } }, []);

  await expect(playwrightConfigSettings(config, folder)).resolves.toEqual({
    actionTimeout: 0,
  });
});

it("fails on the settings the projects must agree on and do not, and names only those", async () => {
  const config = join(folder, "playwright.config.ts");
  await writeFile(config, "");
  await installLoader({}, [
    {
      project: {
        name: "chromium",
        use: { actionTimeout: 1_000, locateOnlyVisible: false },
      },
    },
    {
      project: {
        name: "firefox",
        use: {
          actionTimeout: 2_000,
          testIdAttribute: "data-qa",
          baseURL: "http://localhost:3000",
          locateOnlyVisible: true,
        },
      },
    },
  ]);

  await expect(playwrightConfigSettings(config, folder)).rejects.toThrow(
    "Playwright projects have different supported settings (testIdAttribute, actionTimeout)."
  );
  await expect(
    playwrightConfigSettings(config, folder, { projectName: "firefox" })
  ).resolves.toEqual({
    testIdAttribute: "data-qa",
    actionTimeout: 2_000,
    baseURL: "http://localhost:3000",
    locateOnlyVisible: true,
  });
});

it("for a browser ayme joins, needs the projects to agree only on the settings it gets, and reads one it does not get when any project sets it", async () => {
  const config = join(folder, "playwright.config.ts");
  await writeFile(config, "");
  await installLoader({}, [
    {
      project: {
        name: "chromium",
        use: { actionTimeout: 1_000, baseURL: "http://localhost:3000" },
      },
    },
    {
      project: {
        name: "firefox",
        use: { actionTimeout: 1_000, locateOnlyVisible: true },
      },
    },
  ]);

  await expect(
    playwrightConfigSettings(config, folder, { joining: true })
  ).resolves.toStrictEqual({
    testIdAttribute: "data-testid",
    actionTimeout: 1_000,
    baseURL: "http://localhost:3000",
    locateOnlyVisible: true,
    disagreed: ["baseURL", "locateOnlyVisible"],
  });
});

it("takes an empty baseURL in one project and none in another as agreeing, as neither has one", async () => {
  const config = join(folder, "playwright.config.ts");
  await writeFile(config, "");
  await installLoader({}, [
    { project: { name: "chromium", use: { baseURL: "" } } },
    { project: { name: "firefox" } },
  ]);

  const settings = await playwrightConfigSettings(config, folder);
  expect(settings).not.toHaveProperty("disagreed");
});

it.each([
  [
    "a baseURL, which one of them leaves out",
    [
      { baseURL: "http://localhost:3000", locateOnlyVisible: true },
      { locateOnlyVisible: true },
    ],
    { locateOnlyVisible: true, disagreed: ["baseURL"] },
  ],
  [
    "a locateOnlyVisible",
    [
      { baseURL: "http://localhost:3000" },
      { baseURL: "http://localhost:3000", locateOnlyVisible: true },
    ],
    { baseURL: "http://localhost:3000", disagreed: ["locateOnlyVisible"] },
  ],
  [
    "both",
    [
      { baseURL: "http://localhost:3000", locateOnlyVisible: true },
      { baseURL: "http://localhost:4000" },
    ],
    { disagreed: ["baseURL", "locateOnlyVisible"] },
  ],
])(
  "leaves out and names %s the projects disagree on, and keeps what they agree on",
  async (_, uses, settings) => {
    const config = join(folder, "playwright.config.ts");
    await writeFile(config, "");
    await installLoader(
      { use: { actionTimeout: 1_000 } },
      uses.map((use, index) => ({ project: { name: `project ${index}`, use } }))
    );

    await expect(
      playwrightConfigSettings(config, folder)
    ).resolves.toStrictEqual({
      testIdAttribute: "data-testid",
      actionTimeout: 1_000,
      ...settings,
    });
  }
);

it("for a browser ayme joins, still names a setting it gets that the projects disagree on", async () => {
  const config = join(folder, "playwright.config.ts");
  await writeFile(config, "");
  await installLoader({}, [
    {
      project: {
        name: "chromium",
        use: { actionTimeout: 1_000, baseURL: "http://localhost:3000" },
      },
    },
    { project: { name: "firefox", use: { actionTimeout: 2_000 } } },
  ]);

  await expect(
    playwrightConfigSettings(config, folder, { joining: true })
  ).rejects.toThrow(
    "Playwright projects have different supported settings (actionTimeout)."
  );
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
