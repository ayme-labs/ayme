import config from "@ayme-dev/eslint-config/base";
import { packageFolder } from "@ayme-dev/eslint-config/package-folder";
import {
  boundariesPlugin,
  horizontalBoundaries,
} from "@ayme-dev/eslint-config/horizontal-boundaries";

// The source layout's rules. packages/recorder/AGENTS.md introduces them;
// this file is the source of truth.

const packageRoot = import.meta.dirname;

// The slices of src/, and the slices each may use: only those listed before
// it here. Every folder of src/ is a slice, which src/layout.check.test.ts checks.
// engine is the composition root and the front door. Test support lives in
// testing/ beside src/.
const allowedSlices = {
  contract: [],
  timeline: ["contract"],
  session: ["timeline", "contract"],
  playwright: ["session", "timeline", "contract"],
  server: ["session", "timeline", "contract"],
  engine: ["server", "playwright", "session", "timeline", "contract"],
};
const slices = Object.keys(allowedSlices);
// contract and engine aren't layered.
const layeredSlices = ["timeline", "session", "playwright", "server"];
const sourceFiles = "src/**/*.ts";
const testFiles = ["src/**/*.test.ts"];

// The layer order holds across slices (horizontal-boundaries.js in
// @ayme-dev/eslint-config says why). A layered slice has no
// front door of its own: each of its layers that other code uses has one, an
// index.ts inside that layer's folder, so the layer rule judges an import
// through it by the layer it sits in. An unlayered slice's front door is its
// own index.ts.
const layers = ["domain", "application", "infrastructure"];
const index = String.raw`index(\.[jt]s)?`;

/** Relative imports beneath another slice, past its front doors. Only
 * relative paths: a package such as `playwright-core/...` is no slice. A
 * path through testing/ is test support, which has no front door for the
 * package's own tests: its folders are named after the slices they serve. */
const notTestSupport = String.raw`(?!(.*/)?testing/)`;
function frontDoors(slice) {
  const others = (list) => list.filter((other) => other !== slice).join("|");
  const unlayered = others(slices.filter((s) => !layeredSlices.includes(s)));
  const layered = others(layeredSlices);
  return [
    {
      regex: [
        String.raw`^\.\.?/${notTestSupport}(.*/)?(${unlayered})/(?!${index}$)`,
        String.raw`^\.\.?/${notTestSupport}(.*/)?(${layered})/(?!(${layers.join("|")})(/${index})?$|${index}$)`,
      ].join("|"),
      message:
        "Import another slice through its front door: the index.ts of the layer you use in a layered slice, such as ../session/domain, or else the slice's index.ts.",
    },
    {
      // Another slice's: inside a slice, a module may be named as a slice is.
      regex: String.raw`^\.\.?/${notTestSupport}(.*/)?(${layered})(/${index})?$`,
      message:
        "A layered slice has no index.ts: import the front door of the layer you use, such as ../session/domain.",
    },
  ];
}
/** From test support in testing/<slice>/, the slice's own front doors, as
 * the slice-boundaries rule refuses them inside the slice in src/. */
function ownFrontDoors(slice) {
  const door = layeredSlices.includes(slice)
    ? `/(${layers.join("|")})(/${index})?`
    : `(/${index})?`;
  return {
    regex: String.raw`^\.\.?/(.*/)?src/${slice}${door}$`,
    message:
      "Inside a slice, import the module itself, not the slice's front doors.",
  };
}
// Types included: no Playwright type leaves the slice either (ADR-0077).
// The browser package's front door hands out Playwright's objects, so it
// counts as Playwright; its range file does not.
const playwright = {
  regex: "^(@playwright/|playwright(-core)?(/|$)|@ayme-dev/browser$)",
  message:
    "Only the playwright slice imports Playwright (docs/adr/0077-the-recorder-runs-on-stock-playwright-and-records-itself-only-the-presses-playwright-gets-wrong.md).",
};
const anyEffect = {
  regex: "^(@effect/|effect(/|$))",
  message:
    "No Effect here: it stays in the flows and the browser's adapter, out of the pure rules, the contract, the server and the front door.",
};
const otherEffectPackages = {
  regex: "^(@effect/|effect/unstable(/|$))",
  message:
    "Production code uses only the stable effect package: no @effect/* package and no effect/unstable module.",
};

// The server serves whichever recorder the composition root attaches, by the
// handle every caller gets.
const sessionApplication = {
  regex: String.raw`^\.\.?/(.*/)?session/application(/|$)`,
  message:
    "The server reaches the recorder only through the handle the composition root attaches (WindowTarget), so it needs no Effect.",
};
// The stock trace tool lists a trace's calls too, but only as a program of
// its own, and it opens a snapshot by its call id as well: the ids come from
// the trace file's events (traceCallIds.ts).
const secondProgram = {
  regex: "^(node:)?child_process$",
  message:
    "The engine starts no second program, such as the stock trace tool in a save: read the trace file's own events, as traceCallIds.ts does.",
};

// How the playwright slice's infrastructure is measured decides where its
// code may sit (docs/testing.md#code-a-real-browser-runs): `live/` drives a
// real browser and `in-page/` runs in the page, while the plain logic beside
// them stays testable without a browser. So plain logic, in any folder of
// the layer but those two, reaches neither, the layer's front door reaches
// `live/` to wire the stock adapter, and `in-page/` is reached from `live/`
// only and imports nothing to run. Any relative path counts that goes
// through a folder of either name.
const infrastructure = "src/playwright/infrastructure";
const liveAndInPage = [
  `${infrastructure}/live/**`,
  `${infrastructure}/in-page/**`,
];
const noLiveOrInPage = {
  regex: String.raw`^\.\.?/(.*/)?(live|in-page)/`,
  message:
    "Plain logic stays testable without a browser: it may not import infrastructure/live or infrastructure/in-page (docs/testing.md#code-a-real-browser-runs).",
};
const noInPage = {
  regex: String.raw`^\.\.?/(.*/)?in-page/`,
  message:
    "infrastructure/in-page is reached from infrastructure/live only (docs/testing.md#code-a-real-browser-runs).",
};
// What runs in the page is sent as text: it can use nothing it imports.
const typesOnlyMessage =
  "Code in infrastructure/in-page runs in the page and may import types only (docs/testing.md#code-a-real-browser-runs).";

// The CLI hands the engine where the window's built files and the toolbar's
// script are, so no file of the package imports the window.
const noWindow = {
  regex: "^@ayme-dev/recorder-window(/|$)",
  message:
    "The engine imports nothing of the window: the CLI hands it where the window's built files and the toolbar's script are.",
};

/** One config per group of files: a later `no-restricted-imports` replaces an
 * earlier one for the same file, so each group states all of its patterns,
 * and every group refuses the window. `typesOnly` refuses every dynamic
 * import(), which always loads a value. */
function restrictedImports(files, ownPatterns, { ignores, typesOnly } = {}) {
  const patterns = [...ownPatterns, noWindow];
  // esquery reads `/` as the end of a regex, so selectors match it as `\x2F`.
  const value = (regex) => `/${regex.replaceAll("/", String.raw`\x2F`)}/`;
  return {
    files,
    ...(ignores ? { ignores } : {}),
    rules: {
      "no-restricted-imports": ["error", { patterns }],
      // The same rules for a dynamic import() and a type written as
      // import("…").
      "no-restricted-syntax": [
        "error",
        ...patterns.flatMap(({ regex, message }) => [
          ...(typesOnly
            ? []
            : [
                {
                  selector: `ImportExpression[source.value=${value(regex)}]`,
                  message,
                },
              ]),
          { selector: `TSImportType[source.value=${value(regex)}]`, message },
        ]),
        typesOnly
          ? { selector: "ImportExpression", message: typesOnlyMessage }
          : // A module that is not a quoted string, which the selectors above do not read.
            {
              selector: "ImportExpression[source.type!=Literal]",
              message:
                "Write the module in import() as a quoted string, so lint can check it.",
            },
      ],
    },
  };
}

/** What the files of one slice (or, without one, of src/ itself) may not
 * import. Tests may use any Effect package. */
function sliceRestrictions(slice) {
  const folder = slice ? `src/${slice}` : "src";
  const depth = slice ? "**/" : "";
  const always = [
    ...frontDoors(slice),
    ...(slice === "playwright" ? [] : [playwright]),
  ];
  // Effect-free: the contract, the timeline's pure rules and the package's
  // front door (src/index.ts); the server, which has promises and callbacks
  // from the handle it is attached to; and every slice's domain layer.
  const effectFree = [undefined, "contract", "timeline", "server"].includes(
    slice
  );
  const production = [
    ...always,
    secondProgram,
    effectFree ? anyEffect : otherEffectPackages,
    ...(slice === "server" ? [sessionApplication] : []),
  ];
  return [
    restrictedImports([`${folder}/${depth}*.ts`], production, {
      ignores: testFiles,
    }),
    ...(slice === "playwright"
      ? [
          restrictedImports(
            [`${infrastructure}/**/*.ts`],
            [...production, noLiveOrInPage],
            {
              ignores: [
                ...testFiles,
                ...liveAndInPage,
                `${infrastructure}/index.ts`,
              ],
            }
          ),
          restrictedImports(
            [`${infrastructure}/index.ts`],
            [...production, noInPage]
          ),
          restrictedImports([`${infrastructure}/in-page/**/*.ts`], production, {
            ignores: testFiles,
            typesOnly: true,
          }),
        ]
      : []),
    ...(slice && !effectFree
      ? [
          restrictedImports(
            [`${folder}/domain/**/*.ts`],
            [...always, secondProgram, anyEffect],
            { ignores: testFiles }
          ),
        ]
      : []),
    restrictedImports([`${folder}/${depth}*.test.ts`], always),
    ...(slice === "playwright"
      ? [
          restrictedImports(
            [`${infrastructure}/**/*.test.ts`],
            [...always, noLiveOrInPage],
            { ignores: liveAndInPage }
          ),
          restrictedImports(
            [`${infrastructure}/in-page/**/*.test.ts`],
            always,
            { typesOnly: true }
          ),
        ]
      : []),
  ];
}

export default [
  ...config,
  packageFolder({ packageRoot }),
  ...horizontalBoundaries({ packageRoot, enforcedSlices: layeredSlices }),
  {
    files: [sourceFiles],
    plugins: { "slice-boundaries": boundariesPlugin },
    rules: {
      "slice-boundaries/dependencies": [
        "error",
        {
          default: "allow",
          checkAllOrigins: false,
          checkUnknownLocals: false,
          // A file shares its element with the front door of its own layer,
          // or of its unlayered slice.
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
            // A door is the slice's surface for other slices, and importing
            // your own layer's door makes an import cycle.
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
  // Every file of src/, in a slice or not; the blocks below add their own
  // patterns.
  restrictedImports([sourceFiles], []),
  ...slices.flatMap(sliceRestrictions),
  {
    // A type is all code in the page may take, and its functions stay
    // trivial: a decision belongs in a plain rule (pageRules.ts), which Node
    // tests and mutates.
    files: [`${infrastructure}/in-page/**/*.ts`],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: ".*",
              allowTypeImports: true,
              message: typesOnlyMessage,
            },
          ],
        },
      ],
      complexity: ["error", 4],
    },
  },
  // The package's entry and its tests, which use the slices' front doors.
  ...sliceRestrictions(undefined),
  // Test support: a folder of testing/ named after a slice belongs
  // to that slice, so it may use the slice's own files, not its front doors,
  // and other slices through their front doors. The rest of testing/ uses
  // front doors only. It is test-only code, so it may use any Effect package.
  ...slices.map((slice) =>
    restrictedImports(
      [`testing/${slice}/**/*.ts`],
      [...frontDoors(slice), ownFrontDoors(slice), playwright]
    )
  ),
  restrictedImports(
    ["testing/**/*.ts"],
    [...frontDoors(undefined), playwright],
    {
      ignores: slices.map((slice) => `testing/${slice}/**`),
    }
  ),
];
