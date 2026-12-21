import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const LOCAL_IMPORT =
  /(?:import|export)\s*(?:[^"']*?\sfrom\s*)?["'](\.\/[^"']+)["']|import\(\s*["'](\.\/[^"']+)["']\s*\)/g;
// Text only Playwright Lite carries. No entry bundles it: a Node Host
// drives its page through the Playwright it is handed.
const LITE_MARKER = "Target page, context or browser has been closed";

/** The built file's code and the code of the chunks it imports. */
function codeOf(file: string, seen = new Set<string>()): string {
  if (seen.has(file)) return "";
  seen.add(file);
  const code = readFileSync(join(dist, file), "utf8");
  return [
    code,
    ...[...code.matchAll(LOCAL_IMPORT)].map((match) =>
      codeOf((match[1] ?? match[2])!.slice(2), seen)
    ),
  ].join("\n");
}

it("the check reads a build: Playwright Lite's own carries its marker", () => {
  const lite = dirname(
    createRequire(import.meta.url).resolve("@ayme-dev/playwright-lite")
  );
  expect(
    readdirSync(lite).some(
      (file) =>
        file.endsWith(".mjs") &&
        readFileSync(join(lite, file), "utf8").includes(LITE_MARKER)
    )
  ).toBe(true);
});

it.each([
  ["index.mjs", "RuntimeStateError"],
  ["internal.mjs", "createNodeHost"],
  ["playwright.mjs", "createInPageHost"],
  ["inspector.mjs", "mergeInspectorState"],
])("the built %s carries no Playwright Lite", (entry, own) => {
  const code = codeOf(entry);
  expect(code).toContain(own);
  expect(code).not.toContain(LITE_MARKER);
});

const TYPESCRIPT_IMPORT =
  /from\s*["'](?:typescript|@typescript\/typescript6)["']|\(\s*["'](?:typescript|@typescript\/typescript6)["']\s*\)/;

it("the built ./compiler entry carries no Playwright Lite", () => {
  const code = codeOf("compiler.mjs");
  expect(code).toContain("createPomCompiler");
  expect(code).toMatch(TYPESCRIPT_IMPORT);
  expect(code).not.toContain(LITE_MARKER);
});

it("only the built ./compiler entry imports TypeScript", () => {
  const entries = [
    "index.mjs",
    "internal.mjs",
    "inspector.mjs",
    "playwright.mjs",
  ];
  expect(
    entries.filter((entry) => TYPESCRIPT_IMPORT.test(codeOf(entry)))
  ).toEqual([]);
});

/** The built files `file` reaches through its local imports, itself
 * included. */
function filesOf(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  const code = readFileSync(join(dist, file), "utf8");
  for (const match of code.matchAll(LOCAL_IMPORT))
    filesOf((match[1] ?? match[2])!.slice(2), seen);
  return seen;
}

// A compiled Page Object registers through ./internal, and a Node host reads
// the registration through ./playwright: a Session's Page Objects run only
// if both reach one copy of that store.
it("the built ./internal and ./playwright entries keep compiled Page Objects in one module", () => {
  const keepers = [...filesOf("playwright.mjs")].filter((file) =>
    readFileSync(join(dist, file), "utf8").includes(
      "has no compiler-derived ayme metadata"
    )
  );
  expect(keepers).toHaveLength(1);
  expect(filesOf("internal.mjs")).toContain(keepers[0]);
});
