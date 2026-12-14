import { resolve } from "node:path";
import boundariesPlugin from "eslint-plugin-boundaries";

export { boundariesPlugin };

// The layers inside a slice, `src/<slice>/<layer>/`, and what each may use.
// A slice has only the layers it needs. domain holds pure rules and types;
// application the flows and the ports they use; infrastructure the adapters
// to the network, the DOM, storage and Playwright; presentation UI-logic
// hooks and containers; view components that take props and callbacks.
export const horizontalLayerElementTypes = [
  "domain",
  "application",
  "infrastructure",
  "presentation",
  "view",
];
// The order holds across slices as inside one. Where a package gives a
// layered slice no front door of its own but one per layer other code uses,
// an index.ts in that layer's folder, lint judges an import by the layer its
// door sits in, for every kind of import lint reads, and a door cannot pass
// on a name from a layer its own layer may not use. Each package's config
// says which doors its slices have and refuses an import past them.
// Rejected: following each name through one slice-wide door to its
// declaration, which needs a rule of our own repeating what lint already
// reads and hides a dependency's layer where it is imported; and a door that
// states which of its names are infrastructure, which needs a check of its
// own and can still be wrong.
const allowedLayerDependencies = {
  domain: ["domain"],
  application: ["application", "domain"],
  infrastructure: ["infrastructure", "application", "domain"],
  presentation: ["presentation", "view", "application", "domain"],
  view: ["view", "domain"],
};

const sourceExtensions = "{js,mjs,cjs,ts,tsx}";
const testFilePattern = `**/*.{test,spec}.${sourceExtensions}`;

// Every file under `src/<slice>/` captures its slice as `slice`, inside a
// layer or not, so a package can add slice policies on the same elements.
function layerElements(sourceRoot) {
  return [
    ...horizontalLayerElementTypes.map((type) => ({
      type,
      pattern: `${sourceRoot}/*/${type}`,
      capture: ["slice"],
      partialMatch: false,
    })),
    {
      type: "slice",
      pattern: `${sourceRoot}/*`,
      capture: ["slice"],
      partialMatch: false,
    },
  ];
}

function layerPolicies(exceptions) {
  const layerOrder = horizontalLayerElementTypes.map((sourceType) => ({
    from: { element: { types: sourceType } },
    disallow: {
      to: {
        element: {
          types: {
            anyOf: horizontalLayerElementTypes.filter(
              (targetType) =>
                !allowedLayerDependencies[sourceType].includes(targetType)
            ),
          },
        },
      },
    },
    message: `${sourceType} may only depend on the allowed horizontal layers.`,
  }));
  // The last policy that matches decides, so an exception follows them.
  const allowed = exceptions.map(({ from, to }) => ({
    from: { file: { path: from } },
    allow: { to: { file: { path: to } } },
  }));
  return [...layerOrder, ...allowed];
}

/**
 * Horizontal layer boundaries for `src/<slice>/<layer>` packages. Every
 * source file is classified, tests included; the rule applies to the
 * enrolled slices' production files. Test files may use any layer.
 *
 * `exceptions` lets one file use one module against the layer order, each
 * path relative to `packageRoot`. A package lists the ones it still has, and
 * why, beside its call.
 *
 * A package that adds its own boundaries rules must not set
 * `boundaries/elements` again: a later setting replaces this one and turns
 * the layer rule off. Select slices by `captured: { slice }` instead.
 *
 * @param {{ packageRoot: string; sourceRoot?: string; enforcedSlices: readonly string[]; exceptions?: readonly { from: string; to: string }[] }} options
 * @returns {import('eslint').Linter.Config[]}
 */
export function horizontalBoundaries({
  packageRoot,
  sourceRoot = "src",
  enforcedSlices,
  exceptions = [],
}) {
  if (!enforcedSlices?.length)
    throw new Error(
      "horizontalBoundaries requires at least one enforced slice."
    );
  if (enforcedSlices.some((slice) => !/^[a-z0-9-]+$/.test(slice)))
    throw new Error(
      "horizontalBoundaries slice names must be literal top-level directory names."
    );

  return [
    {
      files: [`${sourceRoot}/**/*.${sourceExtensions}`],
      settings: {
        "boundaries/root-path": packageRoot,
        "boundaries/elements": layerElements(sourceRoot),
        // A type written as `import("./x").T`, which the plugin doesn't read
        // by default.
        "boundaries/additional-dependency-nodes": [
          {
            selector: "TSImportType > Literal",
            kind: "type",
            name: "import-type",
          },
        ],
        // TypeScript's resolution, so `./Runs.js` reaches `Runs.tsx` as the
        // compiler does.
        "import/resolver": {
          typescript: { project: resolve(packageRoot, "tsconfig.json") },
        },
      },
    },
    {
      files: enforcedSlices.map(
        (slice) => `${sourceRoot}/${slice}/**/*.${sourceExtensions}`
      ),
      ignores: [testFilePattern],
      plugins: {
        // An alias, so a package's own boundaries rules stay independent.
        "horizontal-boundaries": boundariesPlugin,
      },
      rules: {
        "horizontal-boundaries/dependencies": [
          "error",
          {
            default: "allow",
            checkAllOrigins: false,
            checkUnknownLocals: false,
            policies: layerPolicies(exceptions),
          },
        ],
      },
    },
  ];
}
