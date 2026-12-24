import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, it } from "vitest";

import { SessionStartError } from "../../session/domain";
import { projectSettings, unappliedOnJoin } from "./projectSettings";

// Outside the repository, so only the stand-in Playwright resolves.
let project: string;
beforeEach(async () => {
  project = await mkdtemp(join(tmpdir(), "ayme-session-settings-"));
  await writeFile(join(project, "package.json"), "{}");
});
afterEach(() => rm(project, { recursive: true }));

/** A stand-in for @playwright/test whose config loader runs `load`. */
async function installLoader(load: string) {
  const playwright = join(
    project,
    "node_modules/@playwright/test/node_modules/playwright"
  );
  await mkdir(join(playwright, "lib/common"), { recursive: true });
  const version = JSON.stringify({ version: "1.65.0" });
  await writeFile(
    join(project, "node_modules/@playwright/test/package.json"),
    version
  );
  await writeFile(join(playwright, "package.json"), version);
  await writeFile(
    join(playwright, "lib/common/index.js"),
    `exports.transform = { requireOrImport: async () => ({ default: {} }) };
exports.configLoader = { loadConfigFromFile: async () => { ${load} } };`
  );
  await writeFile(join(project, "playwright.config.ts"), "");
}

it("keeps ayme's limits and Playwright's test id attribute without a config", async () => {
  await expect(Effect.runPromise(projectSettings(project))).resolves.toEqual({
    actionTimeout: 5_000,
    navigationTimeout: 60_000,
  });
});

it("takes the config's settings, and ayme's limits where it sets none", async () => {
  await installLoader(
    `return { projects: [{ project: { use: { testIdAttribute: "data-qa", actionTimeout: 1000, baseURL: "http://localhost:3000", locateOnlyVisible: true } } }] };`
  );

  await expect(Effect.runPromise(projectSettings(project))).resolves.toEqual({
    testIdAttribute: "data-qa",
    baseURL: "http://localhost:3000",
    locateOnlyVisible: true,
    actionTimeout: 1_000,
    navigationTimeout: 60_000,
  });
});

it("takes no option the config leaves out", async () => {
  await installLoader(`return { projects: [] };`);

  await expect(
    Effect.runPromise(projectSettings(project))
  ).resolves.toStrictEqual({
    actionTimeout: 5_000,
    navigationTimeout: 60_000,
  });
});

it("for a browser ayme joins, takes a base URL and locateOnlyVisible the Playwright projects disagree on, as it does not apply them", async () => {
  await installLoader(
    `return { projects: [{ project: { use: { baseURL: "http://localhost:3000", locateOnlyVisible: true } } }, { project: {} }] };`
  );

  await expect(
    Effect.runPromise(projectSettings(project, true))
  ).resolves.toStrictEqual({
    testIdAttribute: "data-testid",
    baseURL: "http://localhost:3000",
    locateOnlyVisible: true,
    disagreed: ["baseURL", "locateOnlyVisible"],
    actionTimeout: 5_000,
    navigationTimeout: 60_000,
  });
});

it("for a browser ayme opens, takes neither a base URL nor a locateOnlyVisible the Playwright projects disagree on, and names them", async () => {
  await installLoader(
    `return { projects: [{ project: { use: { baseURL: "http://localhost:3000", locateOnlyVisible: true } } }, { project: {} }] };`
  );

  await expect(
    Effect.runPromise(projectSettings(project))
  ).resolves.toStrictEqual({
    testIdAttribute: "data-testid",
    disagreed: ["baseURL", "locateOnlyVisible"],
    actionTimeout: 5_000,
    navigationTimeout: 60_000,
  });
});

it("fails the start with why, when the config cannot be used", async () => {
  await installLoader(`throw new Error("BASE_URL is not set");`);

  const failed = await Effect.runPromise(Effect.flip(projectSettings(project)));
  expect(failed).toBeInstanceOf(SessionStartError);
  expect(failed.message).toBe(
    `Could not load Playwright config "${join(project, "playwright.config.ts")}": BASE_URL is not set\nA Session reads testIdAttribute, actionTimeout, navigationTimeout, baseURL and locateOnlyVisible from the project's playwright.config.ts: it must load, and its Playwright projects must agree on testIdAttribute, actionTimeout and navigationTimeout.`
  );
});

it("names the options a browser ayme joins does not get: the base URL and locateOnlyVisible, when the config sets them", () => {
  const limits = { actionTimeout: 5_000, navigationTimeout: 60_000 };
  expect(unappliedOnJoin(limits)).toEqual([]);
  expect(unappliedOnJoin({ ...limits, testIdAttribute: "data-qa" })).toEqual(
    []
  );
  expect(
    unappliedOnJoin({ ...limits, baseURL: "http://localhost:3000" })
  ).toEqual(["baseURL"]);
  expect(unappliedOnJoin({ ...limits, locateOnlyVisible: false })).toEqual([]);
  expect(unappliedOnJoin({ ...limits, locateOnlyVisible: true })).toEqual([
    "locateOnlyVisible",
  ]);
  expect(
    unappliedOnJoin({
      ...limits,
      baseURL: "http://localhost:3000",
      locateOnlyVisible: true,
    })
  ).toEqual(["baseURL", "locateOnlyVisible"]);
});
