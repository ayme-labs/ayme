// ESLint's unstable API, used to alias the built-in rules under a plugin name
// so this policy cannot collide with other uses of them.
import { builtinRules } from "eslint/use-at-your-own-risk";

// Two rules say who may watch, and the messages below give their reasons:
// only ayme's Page Object registry watches the page, and the Page Object
// compiler watches no file. These rules refuse the direct ways to watch: a
// timer, an observer, a listener, a watcher. They prove nothing, since a
// promise loop or a framework's own effect still passes: they stop the first
// thing one reaches for and say why.

export const plugin = "watching";

export const pageMessage =
  "This code neither reads nor watches the page: ayme's Page Object registry does, with one coalesced observation while any Page Object is registered, so that no app schedules probes of its own and whatever offers the tools, such as the Inspector, mirrors one set that cannot go stale. Bind registration to the framework's lifecycle or mirror the registry's set.";
export const fileMessage =
  "The Page Object compiler and its bundler adapters set no watcher and no timer: the bundler says when a build starts and ends and which files changed. TypeScript's watch API would install its own watchers and debounce beside the bundler's.";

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
// What reaches the page from an element a framework hands over.
const pageFromAnElement = ["ownerDocument", "defaultView"];
const fileSystemWatchers = ["watch", "watchFile", "unwatchFile"];
// TypeScript's watch API, which fileMessage refuses by name.
const typescriptWatchers = [
  "createWatchProgram",
  "createWatchCompilerHost",
  "createSolutionBuilderWithWatch",
  "createSolutionBuilderWithWatchHost",
];
const fileWatchers = [
  ...fileSystemWatchers,
  ...typescriptWatchers,
  // On TypeScript's `sys`, beside its `watchFile`.
  "watchDirectory",
];
const fileSystems = ["fs", "node:fs", "fs/promises", "node:fs/promises"];
const watcherModules = [
  "chokidar",
  "@parcel/watcher",
  "timers",
  "node:timers",
  "timers/promises",
  "node:timers/promises",
];
// esquery reads `/` as the end of a regex, so selectors match it as `\x2F`.
const selectorPattern = (names) =>
  `/^(${names.join("|").replaceAll("/", String.raw`\x2F`)})$/`;
/** `object.name` and `object["name"]`, for each of `names`. */
const member = (names) =>
  `MemberExpression:matches([property.name=${selectorPattern(names)}], [property.value=${selectorPattern(names)}])`;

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
        [`${plugin}/no-restricted-syntax`]: [
          "error",
          // `element.ownerDocument.defaultView.setInterval(…)`.
          {
            selector: member([
              ...pageFromAnElement,
              ...pageWatchers.filter((name) => name !== "addEventListener"),
            ]),
            message: pageMessage,
          },
          // A listener on an element. One for "abort" is on a signal, which
          // ends work and watches no page.
          {
            selector: `CallExpression[callee.property.name="addEventListener"][arguments.0.value!="abort"]`,
            message: pageMessage,
          },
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
                importNames: fileSystemWatchers,
                message: fileMessage,
              })),
              {
                name: "typescript",
                importNames: typescriptWatchers,
                message: fileMessage,
              },
            ],
          },
        ],
        [`${plugin}/no-restricted-syntax`]: [
          "error",
          // `fs.watch(…)`, `ts.sys.watchDirectory(…)`, `globalThis.setInterval(…)`.
          {
            selector: member([...fileWatchers, ...timers]),
            message: fileMessage,
          },
          // `const { watch } = fs`, `const { "watch": observe } = fs`.
          {
            selector: `ObjectPattern > Property:matches([key.name=${selectorPattern(fileWatchers)}], [key.value=${selectorPattern(fileWatchers)}])`,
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
