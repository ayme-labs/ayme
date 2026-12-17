import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { message, packageFolder, pathMessage } from "./package-folder.js";

const packageRoot = join(import.meta.dirname, "example");
const linter = new Linter();
const config = [
  { files: ["**/*.ts"], languageOptions: { parser: tseslint.parser } },
  packageFolder({ packageRoot }),
];

/** The messages for `code` as if it were the package's `filename`. */
function lint(code, filename = "src/slice/module.ts") {
  return linter
    .verify(code, config, { filename: join(packageRoot, filename) })
    .map((result) => result.message);
}

test("refuses a relative path out of the package, in every form", () => {
  for (const code of [
    'import "../../../other/src";',
    'import type { T } from "../../../other";',
    'export { x } from "../../../other";',
    'export * from "../../../other";',
    'export const load = () => import("../../../other");',
    'export type T = import("../../../other").T;',
    'export type T = typeof import("../../../other");',
  ])
    assert.deepEqual(lint(code), [message], code);
});

test("judges by where a path leads, not how it reads", () => {
  assert.deepEqual(lint('import "./../../../other";'), [message]);
  assert.deepEqual(lint('import "../..";', "src/module.ts"), [message]);
  // A sibling folder whose name starts with the package's.
  assert.deepEqual(lint('import "../../../example-more/x";'), [message]);
  // Out and back in again, and the package's own folder.
  for (const code of [
    'import "../../../example/src/other";',
    'import "../..";',
    'import "../../testing";',
    'import "..data";',
    'import "@ayme-dev/other";',
  ])
    assert.deepEqual(lint(code), [], code);
});

test("refuses a path into node_modules, which links to other packages", () => {
  assert.deepEqual(lint('import "../../node_modules/@ayme-dev/other/src";'), [
    message,
  ]);
});

test("reads a backslash as TypeScript does", () => {
  assert.deepEqual(
    lint(String.raw`export type T = import("..\\..\\..\\other").T;`),
    [message]
  );
});

test("refuses a file path from the module's own location out of the package", () => {
  for (const code of [
    'new URL("../../../other/data.json", import.meta.url);',
    "new URL(`../../../other/${name}.ts`, import.meta.url);",
    'fileURLToPath(new URL("../../../", import.meta.url));',
    'join(import.meta.dirname, "../../../other");',
    'resolve(import.meta.dirname, "..", "..", "..", "other");',
    'path.join(__dirname, "../../..", name);',
    'path.resolve(dirname(fileURLToPath(import.meta.url)), "../../../other");',
    'path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), "../../../other");',
    'join(import.meta.dirname, "../../node_modules/@ayme-dev/other");',
  ])
    assert.deepEqual(lint(code), [pathMessage], code);
});

test("allows a file path that stays in the package, or is not built from the module's location", () => {
  for (const code of [
    'new URL("../../package.json", import.meta.url);',
    "new URL(`../${name}/fixture.ts`, import.meta.url);",
    'new URL("../../../other", "https://example.com/a/b/c/");',
    'new URL("file:///elsewhere", import.meta.url);',
    'join(import.meta.dirname, "fixtures", name);',
    'join(import.meta.dirname, "..", name, "../../../..");',
    'resolve(import.meta.dirname, "/tmp", "../x");',
    'join(process.cwd(), "../../../other");',
  ])
    assert.deepEqual(lint(code), [], code);
});
