// ESLint's unstable API, used to alias the built-in rules under a plugin name
// so this policy cannot collide with other uses of them.
import { builtinRules } from "eslint/use-at-your-own-risk";

// Only tests and test support may import test support, whether another
// package's `@ayme-dev/<package>/testing`, or inside the package any relative
// path through its `testing/` folder, such as `../testing/pom/Inspector`.
// Test support lives in `testing/` beside `src/`, is imported from source and
// is never built or published: a published test entry once cost every
// consumer an install of a library only it used, and we knew of no consumer
// that used it.
// Rejected: a documented, published test kit, which nobody asked for and
// which would have to stay stable (if someone asks, it comes back as product
// code in `src`); the folder as a build entry left out of the tarball, which
// still compiles test code into `dist`; a private workspace package per
// owner, a workspace per package away from the package it describes; and a
// path alias in each importer, repeated in its TypeScript and runner config.
export const message =
  "Only tests and test support may import test support: it is imported from source and never published, so product code that used it would break once packed.";
const packageEntry = String.raw`^@ayme-dev/.+/testing$`;
const relativeEntry = String.raw`^\.{1,2}/(.+/)?testing(\.[cm]?[jt]sx?|/.+)?$`;
// esquery reads `/` as the end of a regex, so selectors match it as `\x2F`.
const selectorPattern = (pattern) => pattern.replaceAll("/", String.raw`\x2F`);
const specifier = `/${selectorPattern(packageEntry)}|${selectorPattern(relativeEntry)}/`;

export const plugin = "testing-entries";

export default [
  {
    name: "@ayme-dev/testing-entries",
    ignores: [
      "**/*.test.ts",
      "**/*.test.tsx",
      "**/*.browser.test.ts",
      "**/tests/**",
      // Test support itself, which may use its own parts and another
      // package's test support.
      "**/testing/**",
    ],
    // Aliased so these restrictions cannot collide with other uses of the
    // built-in rules.
    plugins: {
      [plugin]: {
        rules: {
          "no-restricted-imports": builtinRules.get("no-restricted-imports"),
          "no-restricted-syntax": builtinRules.get("no-restricted-syntax"),
        },
      },
    },
    rules: {
      [`${plugin}/no-restricted-imports`]: [
        "error",
        {
          patterns: [
            { regex: packageEntry, message },
            { regex: relativeEntry, message },
          ],
        },
      ],
      [`${plugin}/no-restricted-syntax`]: [
        "error",
        { selector: `ImportExpression[source.value=${specifier}]`, message },
        // A type written as `import("../testing").T`.
        {
          selector: `TSImportType Literal[value=${specifier}]`,
          message,
        },
        {
          selector: `CallExpression[callee.name='require'][arguments.0.value=${specifier}]`,
          message,
        },
      ],
    },
  },
];
