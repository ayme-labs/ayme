// The settings of a project's Playwright Test config that a Session sets on
// the project's Playwright.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

// @boundaries-ignore The config loader's range is repo-wide data (playwright-range.json).
import playwrightRange from "../../../playwright-range.json" with { type: "json" };

/** The settings of a Playwright Test config that ayme uses; each one the
 * config leaves out is absent. */
export type PlaywrightSettings = {
  testIdAttribute?: string;
  actionTimeout?: number;
  navigationTimeout?: number;
  baseURL?: string;
  locateOnlyVisible?: boolean;
};

/** The settings read from a config. `disagreed` names those the projects
 * disagree on, which are left out unless the read is for a browser ayme
 * joins; absent when there are none. */
export type ReadPlaywrightSettings = PlaywrightSettings & {
  disagreed?: readonly (keyof PlaywrightSettings)[];
};

/** What Playwright's loader made of a config: the projects it resolved, and
 * the file's own export. */
export type LoadedPlaywrightConfig = {
  fullConfig: unknown;
  rawConfig: unknown;
};

const PLAYWRIGHT_TEST_PACKAGE = "@playwright/test";
// Playwright Test's own default.
const DEFAULT_TEST_ID_ATTRIBUTE = "data-testid";
// The repo root's playwright-range.json states the supported range once;
// the bundle inlines it.
const CONFIG_LOADER_RANGE = `Playwright ${playwrightRange.configLoaderFloor} to ${playwrightRange.lastSupported}`;
// The names `npx playwright test` looks for in a folder, in its order
// (resolveConfigFile in Playwright's configLoader).
const CONFIG_FILES = [".ts", ".js", ".mts", ".mjs", ".cts", ".cjs"].map(
  (extension) => `playwright.config${extension}`
);

// Number.isFinite holds only for a number.
const isTimeout = (value: unknown) =>
  Number.isFinite(value) && (value as number) >= 0;

/** Each supported setting: whether a value is valid, what an error says it
 * must be, and whether a browser ayme joins gets it. Playwright applies a
 * context option such as `baseURL` when it makes the context, and a joined
 * browser's contexts exist already. */
const SETTING_CHECKS: Record<
  keyof PlaywrightSettings,
  readonly [
    valid: (value: unknown) => boolean,
    expected: string,
    appliedOnJoin: boolean,
  ]
> = {
  testIdAttribute: [
    (value) => typeof value === "string" && value.length > 0,
    "a non-empty string",
    true,
  ],
  actionTimeout: [isTimeout, "a non-negative finite number", true],
  navigationTimeout: [isTimeout, "a non-negative finite number", true],
  baseURL: [(value) => typeof value === "string", "a string", false],
  locateOnlyVisible: [
    (value) => typeof value === "boolean",
    "a boolean",
    false,
  ],
};
const SUPPORTED_SETTING_KEYS = Object.keys(
  SETTING_CHECKS
) as (keyof PlaywrightSettings)[];

/** The supported settings a browser ayme joins does not get. */
export const SETTINGS_UNAPPLIED_ON_JOIN = SUPPORTED_SETTING_KEYS.filter(
  (key) => !SETTING_CHECKS[key][2]
);

/** Whether `message` is the error of a navigation the browser refused for
 * a URL that is not a whole one, as a relative URL is without a baseURL.
 * Playwright passes the refusal on as text alone, under a name that tells
 * the call it was made through, so only Chromium's words are matched, and
 * the URL in Playwright's call log: Chromium says the same of a full URL it
 * cannot parse, such as `http://localhost:undefined/`, which a baseURL
 * would not mend. */
export const navigatedToInvalidUrl = (message: string): boolean =>
  /Cannot navigate to invalid URL[^]*navigating to "(?![a-z][a-z\d+.-]*:)/i.test(
    message
  );

type PlaywrightLoaderModule = {
  configLoader?: { loadConfigFromFile(configFile: string): Promise<unknown> };
  transform?: { requireOrImport(file: string): Promise<unknown> };
};

const requireFile = createRequire(import.meta.url);

function releaseRank(version: string): number {
  const [major, minor] = version.split(".").map(Number) as [number, number];
  return major * 1000 + minor;
}

function supportsConfigLoader(version: string): boolean {
  const match = /^(\d+\.\d+)\.\d+(?:[-+].*)?$/.exec(version);
  if (!match) return false;
  const minor = releaseRank(match[1]!);
  return (
    minor >= releaseRank(playwrightRange.configLoaderFloor) &&
    minor <= releaseRank(playwrightRange.lastSupported)
  );
}

/** The Playwright Test config in `folder`, as `npx playwright test` run
 * there finds it; undefined when there is none. */
export function findPlaywrightConfig(folder: string): string | undefined {
  return CONFIG_FILES.map((name) => join(folder, name)).find((file) =>
    existsSync(file)
  );
}

/** Which settings of a config to read. */
export type PlaywrightSettingsRead = {
  /** That project's settings, rather than those every project agrees on. */
  readonly projectName?: string;
  /** For a browser ayme joins: a setting it does not get is read when any
   * project sets it, also when the projects disagree on it. */
  readonly joining?: boolean;
};

/**
 * The supported settings of the config at `configPath`, loaded with the
 * Playwright Test installed for `root`. A project's `use` wins over the
 * config's top-level `use`. With `projectName`, that project's settings;
 * without it, the settings every project agrees on, or an error naming
 * those they must agree on and do not.
 */
export async function playwrightConfigSettings(
  configPath: string,
  root: string,
  read: PlaywrightSettingsRead = {}
): Promise<ReadPlaywrightSettings> {
  return selectPlaywrightSettings(
    await loadPlaywrightConfig(configPath, root),
    read,
    configPath
  );
}

async function loadPlaywrightConfig(
  configPath: string,
  root: string
): Promise<LoadedPlaywrightConfig> {
  if (!existsSync(configPath))
    throw new Error(
      `Could not load Playwright config "${configPath}": file does not exist.`
    );

  const consumerRequire = createRequire(resolve(root, "package.json"));
  let playwrightTestPackagePath: string;
  try {
    playwrightTestPackagePath = consumerRequire.resolve(
      `${PLAYWRIGHT_TEST_PACKAGE}/package.json`
    );
  } catch (error) {
    throw new Error(
      `Could not load Playwright config "${configPath}": ${errorMessage(error)}`,
      { cause: error }
    );
  }

  let playwrightPackagePath: string;
  try {
    playwrightPackagePath = createRequire(playwrightTestPackagePath).resolve(
      "playwright/package.json"
    );
  } catch (error) {
    throw new Error(
      `Could not load Playwright config "${configPath}": could not resolve the consumer's playwright package (${errorMessage(error)}).`,
      { cause: error }
    );
  }

  const playwrightVersion = readPackageVersion(playwrightPackagePath);
  if (!supportsConfigLoader(playwrightVersion))
    throw new Error(
      `Unsupported Playwright config loader version ${playwrightVersion}. ayme supports ${CONFIG_LOADER_RANGE}.`
    );

  // Playwright does not expose its config loader publicly. Keep this one
  // private import here and guard the pinned boundary.
  const loaderPath = resolve(
    dirname(playwrightPackagePath),
    "lib/common/index.js"
  );
  if (!existsSync(loaderPath))
    throw new Error(
      `Unsupported Playwright config loader: ${loaderPath} does not exist. ayme supports ${CONFIG_LOADER_RANGE}.`
    );

  let loaderModule: PlaywrightLoaderModule;
  try {
    loaderModule = requireFile(loaderPath) as PlaywrightLoaderModule;
  } catch (error) {
    throw new Error(
      `Unsupported Playwright config loader at ${loaderPath}: ${errorMessage(error)}`,
      { cause: error }
    );
  }
  if (
    !loaderModule.configLoader ||
    typeof loaderModule.configLoader.loadConfigFromFile !== "function" ||
    !loaderModule.transform ||
    typeof loaderModule.transform.requireOrImport !== "function"
  )
    throw new Error(
      `Unsupported Playwright config loader at ${loaderPath}: expected configLoader.loadConfigFromFile and transform.requireOrImport for ${CONFIG_LOADER_RANGE}.`
    );

  let fullConfig: unknown;
  try {
    fullConfig = await loaderModule.configLoader.loadConfigFromFile(configPath);
  } catch (error) {
    throw new Error(
      `Could not load Playwright config "${configPath}": ${errorMessage(error)}`,
      { cause: error }
    );
  }

  let rawConfig: unknown;
  try {
    rawConfig = normalizeDefaultExport(
      await loaderModule.transform.requireOrImport(configPath)
    );
  } catch (error) {
    throw new Error(
      `Could not load Playwright config "${configPath}": ${errorMessage(error)}`,
      { cause: error }
    );
  }

  return { fullConfig, rawConfig };
}

function readPackageVersion(packagePath: string): string {
  try {
    const packageJson = JSON.parse(readFileSync(packagePath, "utf8")) as {
      version?: unknown;
    };
    if (typeof packageJson.version !== "string")
      throw new Error("package.json has no string version");
    return packageJson.version;
  } catch (error) {
    throw new Error(
      `Unsupported Playwright config loader: could not read ${packagePath} (${errorMessage(error)}).`,
      { cause: error }
    );
  }
}

function selectPlaywrightSettings(
  loadedConfig: LoadedPlaywrightConfig,
  { projectName, joining = false }: PlaywrightSettingsRead,
  configPath: string
): ReadPlaywrightSettings {
  const rawConfig = loadedConfig.rawConfig;
  if (!isRecord(rawConfig))
    throw invalidLoadedConfig(configPath, "the raw config is not an object");

  const topLevel = supportedSettingsFromUse(
    rawConfig.use,
    "top-level playwright.use"
  );
  const fullConfig = loadedConfig.fullConfig;
  if (!isRecord(fullConfig))
    throw invalidLoadedConfig(configPath, "the loader returned no full config");
  const projectEntries = fullConfig.projects;
  if (!Array.isArray(projectEntries))
    throw invalidLoadedConfig(configPath, "projects must be an array");

  const projects = projectEntries.map((entry: unknown, index: number) => {
    if (!isRecord(entry) || !isRecord(entry.project))
      throw invalidLoadedConfig(
        configPath,
        `projects[${index}].project must be an object`
      );
    const project = entry.project;
    const name = project.name;
    if (name !== undefined && typeof name !== "string")
      throw invalidLoadedConfig(
        configPath,
        `projects[${index}].project.name must be a string`
      );
    return {
      name: typeof name === "string" ? name : "",
      settings: withoutDefaults({
        testIdAttribute: DEFAULT_TEST_ID_ATTRIBUTE,
        ...topLevel,
        ...supportedSettingsFromUse(
          project.use,
          `projects[${index}].project.use`
        ),
      }),
    };
  });

  if (projectName !== undefined) {
    const matches = projects.filter((project) => project.name === projectName);
    if (matches.length !== 1)
      throw new Error(
        `Playwright project "${projectName}" must exist exactly once in ${configPath}; found ${matches.length}.`
      );
    return matches[0]!.settings;
  }

  if (projects.length === 0) return withoutDefaults(topLevel);
  if (projects.length === 1) return projects[0]!.settings;

  const common = projects[0]!.settings;
  const disagreed = SUPPORTED_SETTING_KEYS.filter((key) =>
    projects.some(({ settings }) => differs(settings[key], common[key]))
  );
  // ayme 0.5.0 did not read the settings a joined browser does not get, so
  // projects that disagree on one must still start.
  const refused = disagreed.filter(
    (key) => !SETTINGS_UNAPPLIED_ON_JOIN.includes(key)
  );
  if (refused.length > 0)
    throw new Error(
      `Playwright projects have different supported settings (${refused.join(", ")}).`
    );
  const settings: PlaywrightSettings = Object.assign(
    {},
    ...projects.map((project) => project.settings)
  );
  if (disagreed.length === 0) return settings;
  if (!joining) for (const key of disagreed) delete settings[key];
  return { ...settings, disagreed };
}

/** Whether two projects' values of a setting differ. An empty string, which
 * only `baseURL` can be, is none: Playwright resolves nothing against it. */
const differs = (one: unknown, other: unknown) =>
  (one === "" ? undefined : one) !== (other === "" ? undefined : other);

/** `settings` without a `locateOnlyVisible` of false, Playwright's default,
 * so a project that states it agrees with one that leaves it out. */
function withoutDefaults({
  locateOnlyVisible,
  ...settings
}: PlaywrightSettings): PlaywrightSettings {
  return locateOnlyVisible ? { ...settings, locateOnlyVisible } : settings;
}

/**
 * The supported settings in a `use` block, checked; `label` names the block
 * in an error.
 */
function supportedSettingsFromUse(
  value: unknown,
  label: string
): PlaywrightSettings {
  if (value === undefined) return {};
  if (!isRecord(value)) throw new TypeError(`${label} must be an object`);

  const settings: Record<string, unknown> = {};
  for (const key of SUPPORTED_SETTING_KEYS) {
    const setting = value[key];
    if (setting === undefined) continue;
    const [valid, expected] = SETTING_CHECKS[key];
    if (!valid(setting))
      throw new TypeError(`${label}.${key} must be ${expected}`);
    settings[key] = setting;
  }
  return settings as PlaywrightSettings;
}

function invalidLoadedConfig(configPath: string, detail: string): Error {
  return new Error(
    `Invalid Playwright configuration "${configPath}": ${detail}.`
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalizeDefaultExport(value: unknown): unknown {
  if (isRecord(value) && "default" in value) return value.default;
  return value;
}
