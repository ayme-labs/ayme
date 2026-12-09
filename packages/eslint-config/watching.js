// ESLint's unstable API, used to alias the built-in rules under a plugin name
// so this policy cannot collide with other uses of them.
import { builtinRules } from "eslint/use-at-your-own-risk";

// Two decisions say who may watch: only ayme's Page Object registry watches
// the page (ADR-0009), and the Page Object compiler watches no file, because
// its bundler adapter tells it what changed (ADR-0036). Watching takes a
// timer, an observer, a listener or a watcher, so code that may use none of
// them cannot watch by another route either.

export const plugin = "watching";

export const pageMessage =
  "This code neither reads nor watches the page: ayme's Page Object registry does, so bind registration to the framework's lifecycle or mirror the registry's set (docs/adr/0009-let-ayme-own-live-page-object-observation.md).";
export const fileMessage =
  "The Page Object compiler and its bundler adapters set no watcher and no timer: the bundler says when a build starts and ends and which files changed (docs/adr/0036-bundler-adapters-own-the-lifetime-of-compiler-state.md).";

/** The globals that reach the browser, or another copy of the bundle. */
export const browserGlobals = [
  "document",
  "window",
  "globalThis",
  "location",
  "history",
  "navigator",
  "self",
  "localStorage",
  "sessionStorage",
];
const timers = ["setTimeout", "setInterval", "setImmediate"];
const pageWatchers = [
  ...timers,
  "requestAnimationFrame",
  "requestIdleCallback",
  "addEventListener",
  "MutationObserver",
  "ResizeObserver",
  "IntersectionObserver",
  "PerformanceObserver",
];
const fileWatchers = [
  "watch",
  "watchFile",
  "unwatchFile",
  // TypeScript's watch API, which ADR-0036 rejects by name.
  "createWatchProgram",
  "createWatchCompilerHost",
  "createSolutionBuilderWithWatch",
  "createSolutionBuilderWithWatchHost",
];
const fileSystems = ["fs", "node:fs", "fs/promises", "node:fs/promises"];
const watcherModules = [
  "chokidar",
  "timers",
  "node:timers",
  "timers/promises",
  "node:timers/promises",
];
// esquery reads `/` as the end of a regex, so selectors match it as `\x2F`.
const selectorPattern = (names) =>
  `/^(${names.join("|").replaceAll("/", String.raw`\x2F`)})$/`;

// Tests and their fixtures drive the page and the clock to check the code.
const testCode = [
  "**/*.test.ts",
  "**/*.test.tsx",
  "**/__tests__/**",
  "**/fixtures/**",
  "**/tests/**",
  "**/testing/**",
];

const plugins = {
  [plugin]: {
    rules: Object.fromEntries(
      [
        "no-restricted-globals",
        "no-restricted-imports",
        "no-restricted-syntax",
      ].map((rule) => [rule, builtinRules.get(rule)])
    ),
  },
};
const refused = (names, message) => names.map((name) => ({ name, message }));

/** Refuses the page and every way to watch it, in all source but `ignores`. */
export function noPageWatching({ ignores = [] } = {}) {
  return [
    {
      name: "@ayme-dev/no-page-watching",
      ignores: [...testCode, ...ignores],
      plugins,
      rules: {
        [`${plugin}/no-restricted-globals`]: [
          "error",
          ...refused([...browserGlobals, ...pageWatchers], pageMessage),
        ],
      },
    },
  ];
}

/** Refuses every way to watch a file or to poll one, in `files`. */
export function noFileWatching({ files } = {}) {
  return [
    {
      name: "@ayme-dev/no-file-watching",
      ...(files ? { files } : {}),
      ignores: testCode,
      plugins,
      rules: {
        [`${plugin}/no-restricted-globals`]: [
          "error",
          ...refused(timers, fileMessage),
        ],
        [`${plugin}/no-restricted-imports`]: [
          "error",
          {
            paths: [
              ...refused(watcherModules, fileMessage),
              ...fileSystems.map((name) => ({
                name,
                importNames: fileWatchers,
                message: fileMessage,
              })),
            ],
          },
        ],
        [`${plugin}/no-restricted-syntax`]: [
          "error",
          // `fs.watch(…)`, `ts.createWatchProgram(…)`.
          {
            selector: `MemberExpression[property.name=${selectorPattern(fileWatchers)}]`,
            message: fileMessage,
          },
          // `const { watch } = fs`.
          {
            selector: `ObjectPattern > Property[key.name=${selectorPattern(fileWatchers)}]`,
            message: fileMessage,
          },
          {
            selector: `ImportExpression[source.value=${selectorPattern(watcherModules)}]`,
            message: fileMessage,
          },
        ],
      },
    },
  ];
}
