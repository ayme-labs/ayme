import { dirname, relative, resolve, sep } from "node:path";

export const message =
  "A relative path may not leave the package's folder: reach another package by its name, since the other import rules match a package by name.";

const rule = {
  meta: {
    type: "problem",
    schema: [{ type: "string" }],
    messages: { outside: message },
  },
  create(context) {
    const [packageRoot] = context.options;
    function check({ source }) {
      if (typeof source?.value !== "string") return;
      // TypeScript reads a backslash in a path as a slash.
      const path = source.value.replaceAll("\\", "/");
      // `.`, `..`, `./x` and `../x`; any other string names a package.
      if (!/^\.\.?(\/|$)/.test(path)) return;
      const steps = relative(
        packageRoot,
        resolve(dirname(context.filename), path)
      ).split(sep);
      // The package's node_modules links to the workspace's other packages.
      if (steps[0] === ".." || steps.includes("node_modules"))
        context.report({ node: source, messageId: "outside" });
    }
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
      TSImportType: check,
    };
  },
};

/**
 * Refuses a relative import that resolves outside `packageRoot`, the folder
 * of the package's eslint.config.js, or into its node_modules.
 *
 * @param {{ packageRoot: string }} options
 * @returns {import('eslint').Linter.Config}
 */
export function packageFolder({ packageRoot }) {
  return {
    name: "@ayme-dev/package-folder",
    plugins: { "package-folder": { rules: { imports: rule } } },
    rules: { "package-folder/imports": ["error", packageRoot] },
  };
}
