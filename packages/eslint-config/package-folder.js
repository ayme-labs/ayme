import { dirname, relative, resolve, sep } from "node:path";

export const message =
  "A relative path may not leave the package's folder: reach another package by its name, since the other import rules match a package by name.";

const rule = {
  meta: {
    type: "problem",
    schema: [
      {
        type: "object",
        properties: {
          packageRoot: { type: "string" },
          allow: { type: "array", items: { type: "string" } },
        },
        required: ["packageRoot"],
        additionalProperties: false,
      },
    ],
    messages: { outside: message },
  },
  create(context) {
    const [{ packageRoot, allow = [] }] = context.options;
    const allowed = new Set(allow.map((path) => resolve(packageRoot, path)));
    function check({ source }) {
      const path = source?.value;
      // `.`, `..`, `./x` and `../x`; any other string names a package.
      if (typeof path !== "string" || !/^\.\.?(\/|$)/.test(path)) return;
      const target = resolve(dirname(context.filename), path);
      if (relative(packageRoot, target).split(sep)[0] !== "..") return;
      if (!allowed.has(target))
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
 * of the package's eslint.config.js. `allow` lists the files outside it that
 * may still be imported, relative to `packageRoot`; a package says why beside
 * each.
 *
 * @param {{ packageRoot: string; allow?: readonly string[] }} options
 * @returns {import('eslint').Linter.Config}
 */
export function packageFolder(options) {
  return {
    name: "@ayme-dev/package-folder",
    plugins: { "package-folder": { rules: { imports: rule } } },
    rules: { "package-folder/imports": ["error", options] },
  };
}
