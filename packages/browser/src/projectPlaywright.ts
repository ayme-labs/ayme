import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { Effect } from "effect";
import type * as PlaywrightCore from "playwright-core";

import { BrowserError } from "./browserError";
import { placeInRange } from "./playwrightRange";

// `selectors` registers a selector engine on this Playwright, the one the
// browser is driven with.
export type Playwright = Pick<typeof PlaywrightCore, "chromium" | "selectors">;

/** The Playwright a project has installed, with its version. */
export type ProjectPlaywright = {
  readonly playwright: Playwright;
  readonly version: string;
};

// The names a project installs Playwright under, in the order they are
// looked for. Each exports the same browser types. The one other tools do not
// depend on comes first: npm may put the `playwright` of such a tool, such as
// @playwright/mcp, where the project's own would be.
const PLAYWRIGHT_PACKAGES = [
  "@playwright/test",
  "playwright",
  "playwright-core",
];

const requireFile = createRequire(import.meta.url);

/**
 * The folder of a package installed in the project: in the `node_modules` of
 * the project folder or of a folder above it. Node's own resolver is not
 * used: it also searches `NODE_PATH`, which a package manager points at its
 * own store, so a project without Playwright would get someone else's.
 */
function installedIn(projectDir: string, name: string): string | undefined {
  return foldersUp(projectDir)
    .map((dir) => join(dir, "node_modules", name))
    .find((folder) => existsSync(folder));
}

/** The nearest first. */
function foldersUp(projectDir: string): string[] {
  const dir = resolve(projectDir);
  return dirname(dir) === dir ? [dir] : [dir, ...foldersUp(dirname(dir))];
}

/** The names of Playwright the package.json in `dir` depends on. */
function namedIn(dir: string): string[] {
  try {
    const { dependencies, devDependencies } = JSON.parse(
      readFileSync(join(dir, "package.json"), "utf8")
    ) as Record<string, object | undefined>;
    const named = { ...dependencies, ...devDependencies };
    return PLAYWRIGHT_PACKAGES.filter((name) => name in named);
  } catch {
    // None there, or not JSON: the installed packages decide.
    return [];
  }
}

/**
 * The folder of the Playwright installed in the project. The nearest
 * package.json that names one decides, since a monorepo's root may name it
 * for its packages. A name nothing is installed under is passed over, and
 * without any the order above decides.
 */
function installedPlaywright(projectDir: string): string | undefined {
  const named = foldersUp(projectDir).flatMap(namedIn);
  for (const name of [...named, ...PLAYWRIGHT_PACKAGES]) {
    const folder = installedIn(projectDir, name);
    if (folder) return folder;
  }
  return undefined;
}

/**
 * The Playwright the project has installed: resolved from the project
 * folder, never from ayme's own dependencies (ADR-0077). One older than the
 * supported range is refused; a newer one is not.
 */
export const projectPlaywright = (
  projectDir: string
): Effect.Effect<ProjectPlaywright, BrowserError> =>
  Effect.gen(function* () {
    const folder = installedPlaywright(projectDir);
    if (!folder)
      return yield* Effect.fail(
        new BrowserError(
          "no Playwright in the project",
          `No Playwright is installed in ${projectDir}.`
        )
      );
    // A broken install, such as one whose entry file is gone, is no
    // Playwright either: the remedy is to install it again.
    const load = <A>(read: () => A) =>
      Effect.try({
        try: read,
        catch: (cause) =>
          new BrowserError(
            "no Playwright in the project",
            `The Playwright at ${folder} cannot be loaded (${String(cause).split("\n")[0]}).`
          ),
      });
    const { version } = yield* load(
      () =>
        JSON.parse(readFileSync(join(folder, "package.json"), "utf8")) as {
          version: string;
        }
    );
    if (placeInRange(version) === "below")
      return yield* Effect.fail(
        new BrowserError(
          "unsupported Playwright version",
          `${projectDir} has Playwright ${version}.`
        )
      );
    const playwright = yield* load(() => requireFile(folder) as Playwright);
    return { playwright, version };
  });

/**
 * The command line of the project's Playwright, `cli.js`: it runs the same
 * commands the project's own `npx playwright` does. Undefined when none is
 * installed.
 */
export function projectPlaywrightCli(projectDir: string): string | undefined {
  for (const name of PLAYWRIGHT_PACKAGES) {
    const folder = installedIn(projectDir, name);
    if (folder) {
      const cli = join(folder, "cli.js");
      if (existsSync(cli)) return cli;
    }
  }
  return undefined;
}
