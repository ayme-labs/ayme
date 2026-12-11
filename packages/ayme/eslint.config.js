import config from "@ayme-dev/eslint-config/base";
import { packageFolder } from "@ayme-dev/eslint-config/package-folder";
import {
  boundariesPlugin,
  horizontalBoundaries,
} from "@ayme-dev/eslint-config/horizontal-boundaries";
import {
  browserGlobals,
  noFileWatching,
} from "@ayme-dev/eslint-config/watching";

// The source layout's rules; this file is the source of truth.
// packages/ayme/AGENTS.md holds the rules lint cannot see.

const packageRoot = import.meta.dirname;

// The slices of src/, and the slices each may use: only those listed before it
// here. Every folder of src/ is a slice, which src/layout.test.ts checks.
// runtime is the composition root: only the entries use it.
const allowedSlices = {
  // The JSON contracts, tool descriptors, errors, Caller names and small
  // helpers every slice shares.
  shared: [],
  // The in-page module (ADR-0049): one per document, which captures, keeps
  // its refs and runs actions there. Only a slice's infrastructure and
  // runtime may use it, which the layered slices' block below enforces.
  "in-page": ["shared"],
  // The Structural Page State, its session, Structural Refs, acting on the
  // page, and Reach.
  "page-state": ["in-page", "shared"],
  // Runs: the queue, the Run log, Interactions, and the page instrumentation
  // that records them and gives Demo Mode.
  runs: ["page-state", "in-page", "shared"],
  // The @ayme marks, the Page Object registry and tree, and createPage.
  "page-objects": ["runs", "page-state", "in-page", "shared"],
  // The page_objects tool and the Page Object definitions' text.
  tools: ["page-objects", "runs", "page-state", "in-page", "shared"],
  // createAyme and its options, WebMCP publication and the Inspector.
  runtime: ["tools", "page-objects", "runs", "page-state", "in-page", "shared"],
  // The Page Object compiler, for Node.
  compiler: ["page-objects", "shared"],
};
const slices = Object.keys(allowedSlices);
// The layered slices; the others stay unlayered.
const layeredSlices = ["page-state", "runs", "page-objects", "tools"];
const sourceFiles = "src/**/*.ts";
// The in-page module's host part. Its page part runs in the document and
// is built
// into one self-contained install function; `host` drives it through
// Playwright's Page and touches no browser global.
const inPageHost = "src/in-page/host/**/*.ts";
// Host files that still read the document's slot through the browser's
// globals: none does, so none is listed. A file listed here needs the issue
// that lets it go. src/layout.test.ts fails while the list is not empty.
const inPageHostGlobalsExceptions = [];
// Test code may use any slice, so a test stays beside the module it is
// about even when it starts a whole runtime. Test support lives in testing/
// beside src/ (ADR-0057).
const testCode = ["src/**/*.test.ts"];

// A layered slice has a front door, an index.ts, in each layer folder that
// other code uses, so the layer rule judges an import through it by its
// layer. An unlayered slice's front door is its own index.ts.
const layers = ["domain", "application", "infrastructure"];
const index = String.raw`index(\.[jt]s)?`;

/**
 * Relative imports beneath another slice, past its front doors. A path
 * through testing/ is test support, which has no front door for the
 * package's own tests: its folders are named after the slices they serve.
 */
const notTestSupport = String.raw`(?!(.*/)?testing/)`;
function deepImport(slice) {
  const others = (list) => list.filter((other) => other !== slice).join("|");
  const unlayered = others(slices.filter((s) => !layeredSlices.includes(s)));
  const layered = others(layeredSlices);
  return [
    String.raw`^\.\.?/${notTestSupport}(.*/)?(${unlayered})/(?!${index}$)`,
    String.raw`^\.\.?/${notTestSupport}(.*/)?(${layered})/(?!(${layers.join("|")})(/${index})?$|${index}$)`,
  ].join("|");
}

/** Relative imports of a layered slice's own index.ts, which it does not have. */
const layeredSliceIndex = String.raw`^\.\.?/${notTestSupport}(.*/)?(${layeredSlices.join("|")})(/${index})?$`;

/** Relative imports of a test. The shared policy keeps production code from
 * the test support in testing/. */
const testCodeImport = String.raw`^\.\.?/(.*/)?[^/]+\.test(\.[jt]s)?$`;

/** esquery reads `/` as the end of a regex, so selectors match it as `\x2F`. */
function selectorRegex(regex) {
  return `/${regex.replaceAll("/", String.raw`\x2F`)}/`;
}

// ayme's package name and its own build output reach the entries past every
// rule here, so no file under src/, tests included, imports either.
const ownPackage = [
  {
    regex: "^@ayme-dev/ayme(/.*)?$",
    message:
      "ayme's source never imports ayme by its package name: import the module by its path.",
  },
  {
    regex: String.raw`^\.\.?/(.*/)?dist(/.*)?$`,
    message:
      "ayme's source never imports its own build output: import the module by its path in src/.",
  },
];

// Only the ./compiler entry needs the TypeScript peer and compatibility API.
const typescriptInCompiler = {
  regex: "^(typescript|@typescript/typescript6)(/.*)?$",
  message:
    "Only compiler imports typescript or its compatibility API, because only the ./compiler entry needs them.",
};

function frontDoors(
  slice,
  files,
  { tests, ignores = [], restricted = [], values = [] }
) {
  const patterns = [
    {
      regex: deepImport(slice),
      message:
        "Import another slice through its front door: the index.ts of the layer you use in a layered slice, such as ../page-state/domain, or else the slice's index.ts.",
    },
    {
      regex: layeredSliceIndex,
      message:
        "A layered slice has no index.ts: import the front door of the layer you use, such as ../page-state/domain.",
    },
    ...(tests
      ? []
      : [
          {
            regex: testCodeImport,
            message: "Only test code may use test code.",
          },
        ]),
    ...(slice === "compiler" ? [] : [typescriptInCompiler]),
    ...restricted,
  ];
  return restrictedImports(
    files,
    patterns,
    [...(tests ? [] : testCode), ...ignores],
    values
  );
}

/**
 * Refuses imports matching `patterns` in `files`, for every kind of import,
 * and `values` in every import but `import type`, `export type` and a type
 * written as `import("…")`. `import { type T }` is a value import: under
 * verbatimModuleSyntax it leaves `import {} from` in the build, which loads
 * the module. A later block's patterns replace an earlier one's for its
 * files, so each block refuses ownPackage too.
 */
function restrictedImports(files, ownPatterns, ignored = [], values = []) {
  const patterns = [...ownPatterns, ...ownPackage];
  return {
    files,
    ...(ignored.length ? { ignores: ignored } : {}),
    rules: {
      "no-restricted-imports": ["error", { patterns }],
      // The same rules for import() as a value and as a type.
      "no-restricted-syntax": [
        "error",
        ...patterns.flatMap(({ regex, message }) => [
          {
            selector: `ImportExpression[source.value=${selectorRegex(regex)}]`,
            message,
          },
          {
            selector: `TSImportType[source.value=${selectorRegex(regex)}]`,
            message,
          },
        ]),
        ...values.flatMap(({ regex, message }) =>
          [
            `ImportDeclaration[importKind!="type"]`,
            `ExportNamedDeclaration[exportKind!="type"]`,
            `ExportAllDeclaration[exportKind!="type"]`,
            "ImportExpression",
          ].map((node) => ({
            selector: `${node}[source.value=${selectorRegex(regex)}]`,
            message,
          }))
        ),
        {
          selector: "ImportExpression[source.type!=Literal]",
          message:
            "Name the module in import() with a string literal, so lint can check it.",
        },
      ],
    },
  };
}

// The layer order holds across slices as inside one (ADR-0046), so a layer
// reaches another slice only through the front doors of the layers it may
// use. These files still break it: each may use one layer's front door,
// until the work named with it is done. src/layout.test.ts fails when one no
// longer needs to, so it leaves the list then. New code that needs an
// exception adds one naming the work that removes it.
const layerOrderExceptions = [
  {
    file: "src/page-objects/application/pomRegistry.ts",
    door: "page-state/infrastructure",
    issues: [
      "follow-up: reach checks read the per-document Page State store",
      "follow-up: providePageObjectStructure",
    ],
  },
];

// Playwright Lite's internal entry is browser-only and not Playwright's API,
// so no production file imports it (ADR-0049). No file still does: the
// Inspector's demo cue moved into the runtime (#1180). src/layout.test.ts
// fails when a file listed here no longer imports it, so it leaves the list.
const liteInternalExceptions = [];
const liteInternal = "@ayme-dev/playwright-lite/internal";
const liteInternalMessage = `No production file imports Playwright Lite's internal entry, ${liteInternal}: reach the page through Playwright's Page and Locator, or the in-page module (ADR-0049).`;
const liteInternalPattern = {
  regex: `^${liteInternal}$`,
  message: liteInternalMessage,
};
const allowlistedEntries = liteInternalExceptions
  .map(({ file }) => file)
  .filter((file) => /^src\/[^/]+\.ts$/.test(file));

// Page Object Code runs only in pageObjectCode.ts, whose header says why:
// no other file reaches rawPageObjectCode.ts, where the decorators keep it,
// by any kind of import, but to read whether a class declares a root, which
// runs nothing. Each other file listed here takes only the names given,
// for the reason given. src/layout.test.ts fails when one no longer needs
// to, so it leaves the list then.
const rawPageObjectCode = "src/page-objects/domain/rawPageObjectCode.ts";
const rawAccessors = [
  "modelOption",
  "availabilityPredicateOf",
  "keepModelOptions",
  "keepAvailabilityPredicate",
];
const pageObjectCodeTakers = [
  { file: "src/page-objects/application/pageObjectCode.ts" },
  {
    file: "src/page-objects/domain/decorators.ts",
    takes: ["keepModelOptions", "keepAvailabilityPredicate"],
    why: "the decorators keep the code they mark",
  },
  {
    file: "src/page-objects/application/pomPredicates.ts",
    takes: ["availabilityPredicateOf"],
    why: "#1677 moves availability predicates into pageObjectCode.ts",
  },
];
const pageObjectCodeMessage =
  "Run Page Object Code through pageObjectCode.ts, never from rawPageObjectCode.ts, so every throw is reported, never swallowed or worded twice.";

/** Packages the in-page module may use: core, and on its host side
 * @playwright/test, for its types only. */
const inPageDependencies = (playwright) => ({
  regex: `^(?![./]|@ayme-dev/core(/.*)?$|${playwright ? "@playwright/test$|" : ""}virtual:ayme-(in-page|aria-snapshot)$)`,
  message:
    "The in-page module uses only shared and @ayme-dev/core, and Playwright's types on its host side.",
});
// The host reaches the page part only through Playwright's Page, so it
// takes Playwright's types and none of its values.
const playwrightValues = {
  regex: "^@playwright/test$",
  message:
    "The in-page module's host side takes only Playwright's types: it reaches the page through Playwright's Page.",
};

/** Relative imports of the in-page module, which domain and application may not use. */
const inPageImport = {
  regex: String.raw`^\.\.?/(.*/)?in-page(/.*)?$`,
  message:
    "Only a slice's infrastructure and runtime may use the in-page module.",
};

// The ./compiler entry, the only one that uses compiler, so no other entry
// needs typescript. No slice uses compiler either, which allowedSlices says.
const compilerEntry = "src/compiler.ts";
const compilerFromItsEntry = {
  regex: String.raw`^\.\.?/${notTestSupport}(.*/)?compiler(\.[cm]?[jt]s)?(/|$)`,
  message:
    "Only the ./compiler entry uses compiler, so no other entry needs typescript, an optional peer.",
};

export default [
  ...config,
  packageFolder({ packageRoot }),
  // The packed-consumer test reads the repository's and the browser package's
  // playwright-range.json: data in no package ayme depends on.
  {
    files: ["src/packedConsumer.test.ts"],
    rules: { "package-folder/imports": "off" },
  },
  // The compiler's fixtures are Page Object Models as a project writes them,
  // importing ayme by its package name. The compiler's tests read them.
  { ignores: ["src/compiler/**/fixtures/**"] },
  ...noFileWatching({ files: ["src/compiler/**", "src/compiler.ts"] }),
  ...horizontalBoundaries({
    packageRoot,
    enforcedSlices: layeredSlices,
    exceptions: layerOrderExceptions.map(({ file, door }) => ({
      from: file,
      to: `src/${door}/index.ts`,
    })),
  }),
  {
    files: [sourceFiles],
    ignores: testCode,
    plugins: { "slice-boundaries": boundariesPlugin },
    rules: {
      "slice-boundaries/dependencies": [
        "error",
        {
          default: "allow",
          checkAllOrigins: false,
          // The entries belong to no element, and a file of an unlayered
          // slice shares its element with the slice's index.ts.
          checkUnknownLocals: true,
          checkInternals: true,
          policies: slices.flatMap((slice) => [
            {
              from: { element: { captured: { slice } } },
              disallow: {
                to: {
                  element: {
                    captured: {
                      slice: slices.filter(
                        (target) =>
                          target !== slice &&
                          !allowedSlices[slice].includes(target)
                      ),
                    },
                  },
                },
              },
              message: `${slice} may only use ${[...allowedSlices[slice], "itself"].join(", ")}.`,
            },
            {
              from: { element: { captured: { slice } } },
              disallow: { to: { file: { path: "src/*.ts" } } },
              message: "A slice may not use the package's entries.",
            },
            {
              from: { element: { captured: { slice } } },
              disallow: {
                to: {
                  file: {
                    path: layeredSlices.includes(slice)
                      ? layers.map((layer) => `src/${slice}/${layer}/index.ts`)
                      : `src/${slice}/index.ts`,
                  },
                },
              },
              message:
                "Inside a slice, import the module itself, not the slice's front doors.",
            },
          ]),
        },
      ],
    },
  },
  // Playwright Lite's internal entry, refused in production code but for the
  // allowlist above. The last policy that matches decides.
  {
    files: [sourceFiles],
    ignores: testCode,
    plugins: { "lite-internal": boundariesPlugin },
    rules: {
      "lite-internal/dependencies": [
        "error",
        {
          default: "allow",
          checkAllOrigins: true,
          checkUnknownLocals: true,
          policies: [
            {
              disallow: { dependency: { source: liteInternal } },
              message: liteInternalMessage,
            },
            ...liteInternalExceptions.map(({ file }) => ({
              from: { file: { path: file } },
              allow: { dependency: { source: liteInternal } },
            })),
          ],
        },
      ],
    },
  },
  // Page Object Code's raw accessors, refused in production code but for
  // the takers above. The last policy that matches decides, and a policy
  // naming specifiers matches an import that takes any of them.
  {
    files: [sourceFiles],
    ignores: testCode,
    plugins: { "page-object-code": boundariesPlugin },
    rules: {
      "page-object-code/dependencies": [
        "error",
        {
          default: "allow",
          checkAllOrigins: true,
          checkUnknownLocals: true,
          // A module of the same layer folder is no exception.
          checkInternals: true,
          policies: [
            {
              disallow: { to: { file: { path: rawPageObjectCode } } },
              message: pageObjectCodeMessage,
            },
            {
              allow: {
                to: { file: { path: rawPageObjectCode } },
                dependency: { specifiers: ["declaresRoot"] },
              },
            },
            {
              disallow: {
                to: { file: { path: rawPageObjectCode } },
                dependency: { specifiers: rawAccessors },
              },
              message: pageObjectCodeMessage,
            },
            ...pageObjectCodeTakers.flatMap(({ file, takes }) => {
              const from = { file: { path: file } };
              const to = { file: { path: rawPageObjectCode } };
              if (!takes) return [{ from, allow: { to } }];
              const rest = rawAccessors.filter((name) => !takes.includes(name));
              return [
                { from, allow: { to, dependency: { specifiers: takes } } },
                {
                  from,
                  disallow: { to, dependency: { specifiers: rest } },
                  message: pageObjectCodeMessage,
                },
              ];
            }),
          ],
        },
      ],
    },
  },
  // Every file under src/, in a slice or not; the blocks below add their own.
  restrictedImports([sourceFiles], [typescriptInCompiler]),
  ...slices.flatMap((slice) => [
    frontDoors(slice, [`src/${slice}/**/*.ts`], {
      tests: false,
      restricted: {
        "in-page": [inPageDependencies(false)],
        // compiler runs in Node without the browser runtime.
        compiler: [
          {
            regex: String.raw`^\.\.?/${notTestSupport}(.*/)?page-objects/(?!domain(/|$))`,
            message: "compiler uses only shared and page-objects' domain.",
          },
        ],
      }[slice],
    }),
    frontDoors(slice, [`src/${slice}/**/*.test.ts`], { tests: true }),
  ]),
  frontDoors("in-page", [inPageHost], {
    tests: false,
    restricted: [inPageDependencies(true)],
    values: [playwrightValues],
  }),
  // A layered slice reaches the browser through its infrastructure: its
  // domain and application act on the page and Document their Run hands
  // them. A later block replaces the rule config above for its files, so it
  // repeats the slice's front doors.
  ...layeredSlices.map((slice) => {
    const block = frontDoors(
      slice,
      [`src/${slice}/domain/**/*.ts`, `src/${slice}/application/**/*.ts`],
      {
        tests: false,
        restricted: [
          {
            regex: "^@ayme-dev/playwright-lite(/.*)?$",
            message: "Only a slice's infrastructure may use Playwright Lite.",
          },
          inPageImport,
        ],
      }
    );
    block.rules["no-restricted-globals"] = [
      "error",
      ...browserGlobals.map((name) => ({
        name,
        message: "Only a slice's infrastructure may use the browser's globals.",
      })),
    ];
    return block;
  }),
  // The in-page module's host side is DOM-free: only its page part, which
  // runs in the document, may use the browser's globals.
  {
    files: [inPageHost],
    ignores: [
      ...testCode,
      ...inPageHostGlobalsExceptions.map(({ file }) => file),
    ],
    rules: {
      "no-restricted-globals": [
        "error",
        ...browserGlobals.map((name) => ({
          name,
          message:
            "Only the in-page module's page part may use the browser's globals.",
        })),
      ],
    },
  },
  // The page part is built into the document's module and reached only through
  // `installInPage`: everything else imports its types and nothing else.
  {
    files: [sourceFiles],
    ignores: ["src/in-page/page/**", ...testCode],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: String.raw`(^|/)in-page/page(/|$)`,
              allowTypeImports: true,
              message:
                "Only the in-page module's page part may use its values: import its types, and reach the page through the built installInPage (ADR-0049).",
            },
          ],
        },
      ],
    },
  },
  // The entries, the package's own tests and the shared test harnesses,
  // which use the slices' front doors. The entries belong to no slice, which
  // the rule against Playwright Lite's internal entry above reads, so they
  // refuse it here, but for the allowlisted ones.
  frontDoors(undefined, ["src/*.ts"], {
    tests: false,
    ignores: [...allowlistedEntries, compilerEntry],
    restricted: [liteInternalPattern, compilerFromItsEntry],
  }),
  frontDoors(undefined, [compilerEntry], {
    tests: false,
    ignores: allowlistedEntries,
    restricted: [liteInternalPattern],
  }),
  ...(allowlistedEntries.length > 0
    ? [
        frontDoors(undefined, allowlistedEntries, {
          tests: false,
          restricted: [compilerFromItsEntry],
        }),
      ]
    : []),
  frontDoors(undefined, ["src/*.test.ts"], { tests: true }),
  // Test support (ADR-0057): a folder of testing/ named after a slice belongs
  // to that slice, so it may use the slice's own files, and other slices
  // through their front doors. The rest of testing/ uses front doors only.
  ...slices.map((slice) =>
    frontDoors(slice, [`testing/${slice}/**/*.ts`], { tests: true })
  ),
  frontDoors(undefined, ["testing/**/*.ts"], {
    tests: true,
    ignores: slices.map((slice) => `testing/${slice}/**`),
  }),
];
