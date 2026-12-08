import { existsSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve, sep } from "node:path";

import { createUnplugin, type UnpluginFactory } from "unplugin";

import {
  playwrightConfigSettings,
  supportedSettingsFromUse,
  type PlaywrightSettings,
} from "@ayme-dev/browser/playwright-config";
import {
  createPomCompiler,
  type SkippedPomMethod,
} from "@ayme-dev/ayme/compiler";

import type { AymeOptions, AymePlaywrightOptions, AymeReport } from "./options";

const PLAYWRIGHT_TEST_PACKAGE = "@playwright/test";
const DEFAULT_TEST_ID_ATTRIBUTE = "data-testid";
const TEST_ID_ATTRIBUTE_DEFINE = "__AYME_PLAYWRIGHT_TEST_ID_ATTRIBUTE__";
const ACTION_TIMEOUT_DEFINE = "__AYME_PLAYWRIGHT_ACTION_TIMEOUT__";
const NAVIGATION_TIMEOUT_DEFINE = "__AYME_PLAYWRIGHT_NAVIGATION_TIMEOUT__";

export const unpluginFactory: UnpluginFactory<AymeOptions | undefined> = (
  options = {}
) => {
  const report = reportOption(options.report);
  // The latest skipped methods of each transformed module, by file.
  const skipped = new Map<string, SkippedPomMethod[]>();
  let command: string | undefined;
  // One Program per tsconfig project for the length of a build, or in a dev
  // server until a watched file changes (ADR-0036).
  // ponytail: a dev server drops every Program on any change. Ceiling: a
  // dependency installed mid-session is not seen until the dev server
  // restarts, because the reported dependencies skip `node_modules` and `lib`.
  // Upgrade: also drop the Programs when a package manifest or lockfile changes.
  const compiler = createPomCompiler({
    tsconfigPath: options.tsconfigPath,
    include: options.include,
    onSkipped:
      report === "none"
        ? undefined
        : (fileName, methods) => {
            // A dev server never reports.
            if (command !== "serve") skipped.set(fileName, methods);
          },
  });
  const include = options.include === true;
  const transformPom = (code: string, id: string) => {
    const compiled = compiler.compile(id, code, { emit: "ts" });
    return compiled && { ...compiled, map: null };
  };
  // Vite soft-invalidates static importers of a changed file and keeps their
  // previous transform result, so a Page Object compiled from a changed base
  // class would keep a stale manifest. Record which transformed modules read
  // each compiler dependency, per Vite environment, and hard-invalidate them
  // in that environment's module graph when it changes.
  // ponytail: a dependency is every tsconfig input plus all transitive imports
  // (pomProgramDependencies), so editing an unrelated shared import recompiles
  // every Page Object module that reaches it.
  // Upgrade: record only the manifest-relevant inputs.
  // Keyed by the Vite environment object (`this.environment`).
  const viteDependants = new WeakMap<object, Map<string, Set<string>>>();
  const trackDependencies = (
    context: { environment: object; addWatchFile(id: string): void },
    id: string,
    dependencies: readonly string[]
  ) => {
    const dependantsByFile =
      viteDependants.get(context.environment) ?? new Map();
    viteDependants.set(context.environment, dependantsByFile);
    for (const dependency of dependencies) {
      // A type-only import never joins Vite's module graph, so its file is
      // unwatched, and outside the root it is not watched by default.
      context.addWatchFile(dependency);
      const dependants = dependantsByFile.get(dependency) ?? new Set();
      dependantsByFile.set(dependency, dependants.add(id));
    }
  };

  return {
    name: "ayme",
    enforce: "pre",
    buildEnd() {
      compiler.invalidate();
      // A dev server ends its "build" when it closes.
      if (command === "serve") return;
      const lines = reportLines(skipped, report);
      skipped.clear();
      if (lines.length > 0)
        console.info(
          ["[ayme] Page Object methods that are not tools:", ...lines].join(
            "\n"
          )
        );
    },
    vite: {
      configResolved(config) {
        command = config.command;
        // Once per build, and once when a dev server starts. A SvelteKit or
        // Nuxt `vite build` runs a client and a server build; the line
        // belongs to the client one, which the option decides about.
        if (!config.build.ssr) config.logger.info(compiler.includeLine);
      },
      // A build without ayme resolves the runtime's two entries and the
      // framework packages to their absent entries, in the client output
      // only: a server bundle keeps Vite's own emit, as the load hook below
      // leaves server modules alone.
      async resolveId(source, importer, resolveOptions) {
        if (include) return null;
        const absent = compiler.absentEntry(source);
        if (absent === undefined) return null;
        if (resolveOptions?.ssr) return null;
        if (this.environment.config.consumer !== "client") return null;
        return this.resolve(absent, importer, { skipSelf: true });
      },
      // A build without ayme compiles each Page Object Model to its stand-in
      // while loading, not while transforming: Rollup and Rolldown keep a
      // module's loaded code as the source of its source map, so a stand-in
      // made by a transform would ship the model it replaced, locators and
      // descriptions included, in the map. Vite's own TypeScript transform
      // runs on the stand-in afterwards, as on any other loaded module.
      load: {
        filter: { id: /\.ts$/ },
        handler(id, loadOptions) {
          if (include) return null;
          if (loadOptions?.ssr) return null;
          if (this.environment.config.consumer !== "client") return null;
          const fileName = id.split("?")[0]!;
          if (id.startsWith("\0") || !existsSync(fileName)) return null;
          const transformed = transformPom(readFileSync(fileName, "utf8"), id);
          if (!transformed) return null;
          trackDependencies(this, id, transformed.dependencies);
          return { code: transformed.code, map: null };
        },
      },
      transform: {
        filter: { id: /\.[cm]?[jt]sx?$/ },
        handler(code, id, transformOptions) {
          // The stand-in loaded above carries no marker, and nothing else is
          // compiled in a build without ayme.
          if (!include) return null;
          if (transformOptions?.ssr) return null;
          const transformed = transformPom(code, id);
          if (!transformed) return null;
          trackDependencies(this, id, transformed.dependencies);
          return transformed;
        },
      },
      // Vite otherwise calls watchChange for the client environment only.
      perEnvironmentWatchChangeDuringDev: true,
      watchChange(file) {
        compiler.invalidate();
        const environment = this.environment;
        if (environment.mode !== "dev") return;
        const moduleGraph = environment.moduleGraph;
        const dependantsByFile = viteDependants.get(environment);
        for (const id of dependantsByFile?.get(resolve(file)) ?? []) {
          const module = moduleGraph.getModuleById(id);
          if (module) moduleGraph.invalidateModule(module);
        }
      },
      async config(config, env) {
        const root = config.root ?? process.cwd();
        const exclude = config.optimizeDeps?.exclude ?? [];
        // The dependency scan misses the imports the transform injects, so
        // the first page load would find them late and reload.
        const injected =
          env?.command === "serve"
            ? installedImports(compiler.injectedImport, root, exclude)
            : [];
        const settings = await resolvePlaywrightSettings(
          options.playwright,
          root
        );
        const define: Record<string, unknown> = {
          ...config.define,
          [TEST_ID_ATTRIBUTE_DEFINE]: JSON.stringify(
            settings.testIdAttribute ?? DEFAULT_TEST_ID_ATTRIBUTE
          ),
        };
        if (settings.actionTimeout !== undefined)
          define[ACTION_TIMEOUT_DEFINE] = JSON.stringify(
            settings.actionTimeout
          );
        if (settings.navigationTimeout !== undefined)
          define[NAVIGATION_TIMEOUT_DEFINE] = JSON.stringify(
            settings.navigationTimeout
          );
        // Oxc-based Vite (8) does not always apply the POMs' tsconfig
        // experimentalDecorators, e.g. under SvelteKit 2 and Nuxt, and then
        // serves decorators untransformed. Our return value would override
        // the consumer's, so their own decorator setting, oxc: false or
        // esbuild options without oxc are left alone.
        const oxc = config.oxc;
        const lowerDecorators =
          this?.meta?.rolldownVersion !== undefined &&
          oxc !== false &&
          oxc?.decorator?.legacy === undefined &&
          !(config.esbuild && oxc === undefined);

        return {
          define,
          optimizeDeps: {
            ...config.optimizeDeps,
            exclude: [...new Set([...exclude, PLAYWRIGHT_TEST_PACKAGE])],
            ...(injected.length > 0
              ? {
                  include: [
                    ...new Set([
                      ...(config.optimizeDeps?.include ?? []),
                      ...injected,
                    ]),
                  ],
                }
              : {}),
          },
          ...(lowerDecorators ? { oxc: { decorator: { legacy: true } } } : {}),
        };
      },
    },
    transform: {
      filter: {
        id: /\.ts$/,
      },
      handler: transformPom,
    },
  };
};

function reportOption(value: unknown): AymeReport {
  if (value === undefined) return "unsupported";
  if (value === "none" || value === "unsupported" || value === "all")
    return value;
  throw new TypeError('report must be "none", "unsupported" or "all"');
}

/** One line per skipped method, each method once, in name order. */
function reportLines(
  skipped: ReadonlyMap<string, readonly SkippedPomMethod[]>,
  report: AymeReport
): string[] {
  const reasons = new Map<string, string>();
  for (const { name, unsupported } of [...skipped.values()].flat()) {
    if (report === "unsupported" && unsupported === undefined) continue;
    reasons.set(
      name,
      unsupported === undefined
        ? "no @ayme.action mark"
        : `no @ayme.action mark, and ${unsupported}`
    );
  }
  return [...reasons]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, reason]) => `  ${name}: ${reason}`);
}

/**
 * The injected import when it resolves from an installed package the
 * consumer has not excluded. Vite does not pre-bundle a linked or excluded
 * package, and forcing a subpath of one in would load a second copy of the
 * runtime beside the one its other imports get.
 */
function installedImports(
  specifier: string,
  root: string,
  exclude: string[]
): string[] {
  const consumerRequire = createRequire(resolve(root, "package.json"));
  return [specifier].filter((specifier) => {
    if (exclude.some((name) => specifier.startsWith(`${name}/`))) return false;
    try {
      const file = realpathSync(consumerRequire.resolve(specifier));
      return file.includes(`${sep}node_modules${sep}`);
    } catch {
      return false;
    }
  });
}

async function resolvePlaywrightSettings(
  options: AymePlaywrightOptions | undefined,
  root: string
): Promise<PlaywrightSettings> {
  if (options !== undefined) {
    if (!isRecord(options))
      throw new TypeError("playwright options must be an object");
    const unsupported = Object.keys(options).filter(
      (key) => !["config", "project", "use"].includes(key)
    );
    if (unsupported.length > 0)
      throw new TypeError(
        `playwright contains unsupported option(s): ${unsupported.join(", ")}`
      );
  }
  const overrides = supportedSettingsFromUse(
    options?.use,
    "playwright.use",
    true
  );
  const configPath = options?.config;
  if (configPath === undefined) {
    if (options?.project !== undefined)
      throw new TypeError(
        "playwright.project requires an explicit playwright.config path"
      );
    return overrides;
  }

  if (typeof configPath !== "string" || configPath.trim() === "")
    throw new TypeError("playwright.config must be a non-empty string");
  if (
    options?.project !== undefined &&
    (typeof options.project !== "string" || options.project.length === 0)
  )
    throw new TypeError("playwright.project must be a non-empty string");

  const configSettings = await playwrightConfigSettings(
    resolve(root, configPath),
    root,
    options?.project
  );
  return {
    ...configSettings,
    ...overrides,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const unplugin = /* #__PURE__ */ createUnplugin(unpluginFactory);
