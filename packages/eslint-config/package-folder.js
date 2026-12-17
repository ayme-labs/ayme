import { dirname, join, relative, resolve, sep } from "node:path";

export const message =
  "A relative path may not leave the package's folder: reach another package by its name, since the other import rules match a package by name.";

export const pathMessage =
  "A relative file path may not leave the package's folder: reach another package's file through its name, with createRequire(import.meta.url).resolve(\"<package>/<file>\"), since a path that climbs out depends on where the package sits, which a copy of it, such as Stryker's sandbox, changes.";

/** Whether `path`, from the folder of `filename`, leads out of
 * `packageRoot` or into its node_modules, which links to the workspace's
 * other packages. */
function leaves(packageRoot, filename, path) {
  const steps = relative(packageRoot, resolve(dirname(filename), path)).split(
    sep
  );
  return steps[0] === ".." || steps.includes("node_modules");
}

const imports = {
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
      if (leaves(packageRoot, context.filename, path))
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

/** The fixed text of a string or of a template literal up to its first
 * `${…}`, cut back to its last `/`, since only whole folders are known; else
 * undefined. */
function staticPath(node) {
  if (node?.type === "Literal" && typeof node.value === "string")
    return node.value;
  if (node?.type !== "TemplateLiteral") return undefined;
  const head = node.quasis[0].value.cooked ?? "";
  return node.expressions.length === 0
    ? head
    : head.slice(0, head.lastIndexOf("/") + 1);
}

const isImportMeta = (node, property) =>
  node?.type === "MemberExpression" &&
  node.object.type === "MetaProperty" &&
  node.object.meta.name === "import" &&
  node.property.name === property;

/** `import.meta.dirname`, `__dirname` or `dirname(fileURLToPath(import.meta.url))`. */
const isOwnFolder = (node) =>
  isImportMeta(node, "dirname") ||
  (node?.type === "Identifier" && node.name === "__dirname") ||
  (node?.type === "CallExpression" &&
    node.callee.type === "Identifier" &&
    node.callee.name === "dirname" &&
    node.arguments[0]?.type === "CallExpression" &&
    node.arguments[0].callee.name === "fileURLToPath" &&
    isImportMeta(node.arguments[0].arguments[0], "url"));

const calleeName = ({ callee }) =>
  callee.type === "Identifier"
    ? callee.name
    : callee.type === "MemberExpression"
      ? callee.property.name
      : undefined;

const paths = {
  meta: {
    type: "problem",
    schema: [{ type: "string" }],
    messages: { outside: pathMessage },
  },
  create(context) {
    const [packageRoot] = context.options;
    function check(node, path) {
      // An absolute path or another scheme names no place beside the file.
      if (path === undefined || /^(\/|[a-z][a-z\d+.-]*:)/i.test(path)) return;
      if (leaves(packageRoot, context.filename, path))
        context.report({ node, messageId: "outside" });
    }
    return {
      // A URL is resolved against the file, so from the file's folder.
      NewExpression(node) {
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "URL" &&
          isImportMeta(node.arguments[1], "url")
        )
          check(node.arguments[0], staticPath(node.arguments[0]));
      },
      CallExpression(node) {
        const name = calleeName(node);
        const [base, ...rest] = node.arguments;
        if ((name !== "join" && name !== "resolve") || !isOwnFolder(base))
          return;
        // The fixed segments up to the first one only known at run time.
        const segments = [];
        for (const segment of rest) {
          const path = staticPath(segment);
          if (path === undefined) break;
          segments.push(path);
          if (segment.type === "TemplateLiteral" && segment.expressions.length)
            break;
        }
        if (name === "resolve" && segments.some((path) => path.startsWith("/")))
          return;
        check(node, join(".", ...segments));
      },
    };
  },
};

/**
 * Refuses a relative import, or a file path built from the module's own
 * location, that resolves outside `packageRoot`, the folder of the package's
 * eslint.config.js, or into its node_modules.
 *
 * @param {{ packageRoot: string }} options
 * @returns {import('eslint').Linter.Config}
 */
export function packageFolder({ packageRoot }) {
  return {
    name: "@ayme-dev/package-folder",
    plugins: { "package-folder": { rules: { imports, paths } } },
    rules: {
      "package-folder/imports": ["error", packageRoot],
      "package-folder/paths": ["error", packageRoot],
    },
  };
}
