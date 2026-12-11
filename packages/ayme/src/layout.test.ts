import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { expect, it, vi } from "vitest";

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const eslint = new ESLint({ cwd: packageRoot });

/** The lint messages for `code` as if it were the file at `path`. */
async function lint(path: string, code: string) {
  const [result] = await eslint.lintText(code, {
    filePath: join(packageRoot, path),
  });
  return result!.messages.map(({ message }) => message);
}

// Each import the layout refuses: the file, its code and the message.
const refusals: [path: string, code: string, message: string][] = [
  [
    "src/shared/misplaced.ts",
    'export * from "../../../core/src";',
    "A relative path may not leave the package",
  ],
  [
    "src/runs/domain/misplaced.ts",
    'export { createRunQueue } from "../application/run";',
    "domain may only depend on the allowed horizontal layers",
  ],
  [
    "src/runs/domain/misplaced.ts",
    'export type Context = import("../application/run").RunContext;',
    "domain may only depend on the allowed horizontal layers",
  ],
  [
    "src/tools/application/misplaced.ts",
    'export { getPomDefinitionText } from "../infrastructure/documentPageContext";',
    "application may only depend on the allowed horizontal layers",
  ],
  [
    "src/tools/application/misplaced.ts",
    'export { createPage } from "@ayme-dev/playwright-lite";',
    "Only a slice's infrastructure may use Playwright Lite.",
  ],
  [
    "src/tools/domain/misplaced.ts",
    'export type Lite = import("@ayme-dev/playwright-lite").Page;',
    "Only a slice's infrastructure may use Playwright Lite.",
  ],
  [
    "src/page-objects/application/misplaced.ts",
    'export { createPage } from "@ayme-dev/playwright-lite";',
    "Only a slice's infrastructure may use Playwright Lite.",
  ],
  [
    "src/page-state/application/misplaced.ts",
    "export const title = () => document.title;",
    "Only a slice's infrastructure may use the browser's globals.",
  ],
  [
    "src/page-state/domain/misplaced.ts",
    "export const width = () => window.innerWidth;",
    "Only a slice's infrastructure may use the browser's globals.",
  ],
  [
    "src/runs/application/misplaced.ts",
    "export const store = globalThis as object;",
    "Only a slice's infrastructure may use the browser's globals.",
  ],
  [
    "src/page-objects/domain/misplaced.ts",
    "export const href = () => location.href;",
    "Only a slice's infrastructure may use the browser's globals.",
  ],
  [
    "src/tools/application/misplaced.ts",
    "export const back = () => history.back();",
    "Only a slice's infrastructure may use the browser's globals.",
  ],
  [
    "src/tools/domain/misplaced.ts",
    "export const agent = () => navigator.userAgent;",
    "Only a slice's infrastructure may use the browser's globals.",
  ],
  [
    "src/runs/domain/misplaced.ts",
    "export const title = () => self.document.title;",
    "Only a slice's infrastructure may use the browser's globals.",
  ],
  [
    "src/runs/domain/misplaced.ts",
    'export const saved = () => localStorage.getItem("run");',
    "Only a slice's infrastructure may use the browser's globals.",
  ],
  [
    "src/tools/application/misplaced.ts",
    "export const title = () => document.title;",
    "Only a slice's infrastructure may use the browser's globals.",
  ],
  [
    "src/tools/application/misplaced.ts",
    'export { createRunQueue } from "../../runs/application/run";',
    "Import another slice through its front door",
  ],
  [
    "src/tools/infrastructure/misplaced.ts",
    'export { registerCustomTool } from "../application";',
    "Inside a slice, import the module itself, not the slice's front doors.",
  ],
  [
    "src/page-objects/application/misplaced.ts",
    'export { inPageDriver } from "../infrastructure/inPageDriver";',
    "application may only depend on the allowed horizontal layers",
  ],
  [
    "src/page-state/misplaced.ts",
    'export { createPage } from "../page-objects/infrastructure";',
    "page-state may only use in-page, shared, itself",
  ],
  [
    "src/page-state/misplaced.ts",
    'export type { ToolRunOptions } from "../runs/application";',
    "page-state may only use in-page, shared, itself",
  ],
  [
    "src/page-state/misplaced.ts",
    'export type Runtime = import("../runtime").Ayme;',
    "page-state may only use in-page, shared, itself",
  ],
  [
    "src/page-state/domain/misplaced.ts",
    'export { PageStateSession } from "../application/pageStateSession";',
    "domain may only depend on the allowed horizontal layers",
  ],
  [
    "src/page-state/application/misplaced.ts",
    'export { capturePageState } from "../infrastructure/pageState";',
    "application may only depend on the allowed horizontal layers",
  ],
  [
    "src/shared/misplaced.ts",
    'export { createAyme } from "../index";',
    "A slice may not use the package's entries.",
  ],
  [
    "src/shared/misplaced.ts",
    "export const load = () => import(`../runtime`);",
    "Name the module in import() with a string literal",
  ],
  [
    "src/tools/misplaced.ts",
    'export { createRunQueue } from "../runs/application/run";',
    "Import another slice through its front door",
  ],
  [
    "src/tools/misplaced.ts",
    'export type Context = import("../runs/application/run").RunContext;',
    "Import another slice through its front door",
  ],
  [
    "src/tools/misplaced.test.ts",
    'export type Context = import("../runs/application/run").RunContext;',
    "Import another slice through its front door",
  ],
  [
    "src/tools/misplaced.test.ts",
    'export const load = () => vi.importActual<typeof import("../runs/application/run")>("../runs");',
    "Import another slice through its front door",
  ],
  [
    "src/tools/misplaced.test.ts",
    "export const load = () => import(`../runs/application/run`);",
    "Name the module in import() with a string literal",
  ],
  [
    "src/tools/misplaced.ts",
    'export { startSession } from "../../testing/session.testSupport";',
    "Only test files may import test support",
  ],
  [
    "src/tools/misplaced.ts",
    'export { startSession } from "../../testing/session.testSupport.js";',
    "Only test files may import test support",
  ],
  [
    "src/tools/misplaced.ts",
    'import "./toolTypes.test";',
    "Only test code may use test code.",
  ],
  // The layer order across slices, through each layer's front door.
  [
    "src/tools/domain/misplaced.ts",
    'export { createPageObjectIdSource } from "../../page-objects/application";',
    "domain may only depend on the allowed horizontal layers",
  ],
  [
    "src/tools/domain/misplaced.ts",
    'export type Rooted = import("../../page-objects/application").RootedToolInstance;',
    "domain may only depend on the allowed horizontal layers",
  ],
  [
    "src/tools/domain/misplaced.ts",
    'export type { RunContext } from "../../runs/application";',
    "domain may only depend on the allowed horizontal layers",
  ],
  [
    "src/tools/application/misplaced.ts",
    'export { listRegisteredPoms } from "../../page-objects/infrastructure";',
    "application may only depend on the allowed horizontal layers",
  ],
  [
    "src/tools/application/misplaced.ts",
    'export const load = () => import("../../page-state/infrastructure");',
    "application may only depend on the allowed horizontal layers",
  ],
  // An exception lets its file use its door, and no other.
  [
    "src/page-objects/application/pomRegistry.ts",
    'export { demoModeOptions } from "../../runs/infrastructure";',
    "application may only depend on the allowed horizontal layers",
  ],
  [
    "src/tools/misplaced.ts",
    'export { createRunQueue } from "../runs";',
    "A layered slice has no index.ts",
  ],
  [
    "src/tools/misplaced.ts",
    'export { createRunQueue } from "../runs/index";',
    "A layered slice has no index.ts",
  ],
  [
    "src/misplaced.ts",
    'export { createPage } from "./page-objects";',
    "A layered slice has no index.ts",
  ],
  [
    "src/runtime/misplaced.test.ts",
    'export type Context = import("../runs").RunContext;',
    "A layered slice has no index.ts",
  ],
  [
    "src/page-state/application/misplaced.ts",
    'export { movesUntil } from "../domain/index";',
    "Inside a slice, import the module itself, not the slice's front doors.",
  ],
  // The in-page module: below every slice but shared, used only by a slice's
  // infrastructure and runtime, and the only code with DOM globals.
  [
    "src/page-state/domain/misplaced.ts",
    'export { inPage } from "../../in-page";',
    "Only a slice's infrastructure and runtime may use the in-page module.",
  ],
  [
    "src/tools/application/misplaced.ts",
    'export type InPage = import("../../in-page").InPage;',
    "Only a slice's infrastructure and runtime may use the in-page module.",
  ],
  [
    "src/runtime/misplaced.ts",
    'export { inPage } from "../in-page/host/inPage";',
    "Import another slice through its front door",
  ],
  [
    "src/shared/misplaced.ts",
    'export { inPage } from "../in-page";',
    "shared may only use itself",
  ],
  [
    "src/in-page/misplaced.ts",
    'export { browserPageState } from "../page-state/infrastructure";',
    "in-page may only use shared, itself",
  ],
  [
    "src/in-page/page/misplaced.ts",
    'export { createPage } from "@ayme-dev/playwright-lite";',
    "The in-page module uses only shared and @ayme-dev/core",
  ],
  [
    "src/in-page/host/misplaced.ts",
    "export const title = () => document.title;",
    "Only the in-page module's page part may use the browser's globals.",
  ],
  [
    "src/in-page/host/misplaced.ts",
    "export const store = globalThis as object;",
    "Only the in-page module's page part may use the browser's globals.",
  ],
  // Playwright Lite's internal entry, from any production file but the
  // allowlisted ones.
  [
    "src/tools/infrastructure/misplaced.ts",
    'export { generateLocator } from "@ayme-dev/playwright-lite/internal";',
    "Playwright Lite's internal entry",
  ],
  [
    "src/page-state/infrastructure/misplaced.ts",
    'export const load = () => import("@ayme-dev/playwright-lite/internal");',
    "Playwright Lite's internal entry",
  ],
  [
    "src/runtime/misplaced.ts",
    'export type Snapshot = import("@ayme-dev/playwright-lite/internal").AriaSnapshot;',
    "Playwright Lite's internal entry",
  ],
  [
    "src/misplaced.ts",
    'export { isPlaywrightLiteLocator } from "@ayme-dev/playwright-lite/internal";',
    "Playwright Lite's internal entry",
  ],
  // An allowlisted file may import the internal entry, but nothing else
  // there is let off.
  [
    "src/runs/infrastructure/pageInstrumentation.ts",
    'export const title = () => document.title;\nexport { browserPageState } from "../../page-state/infrastructure/pageState";',
    "Import another slice through its front door",
  ],
  // ayme by its package name, which would pass every rule above.
  [
    "src/runs/domain/misplaced.ts",
    'export { listRegisteredPoms } from "@ayme-dev/ayme/internal";',
    "ayme's source never imports ayme by its package name",
  ],
  [
    "src/tools/application/misplaced.ts",
    'export const load = () => import("@ayme-dev/ayme");',
    "ayme's source never imports ayme by its package name",
  ],
  [
    "src/runtime/misplaced.ts",
    'import type { Ayme } from "@ayme-dev/ayme";\nexport type Session = Ayme;',
    "ayme's source never imports ayme by its package name",
  ],
  [
    "src/page-state/domain/misplaced.test.ts",
    'export type Session = import("@ayme-dev/ayme/internal").InspectorPort;',
    "ayme's source never imports ayme by its package name",
  ],
  [
    "src/misplaced.ts",
    'export { createAyme } from "@ayme-dev/ayme";',
    "ayme's source never imports ayme by its package name",
  ],
  // ...from any file under src/, inside a known slice or not.
  [
    "src/other/misplaced.ts",
    'export { listRegisteredPoms } from "@ayme-dev/ayme/internal";',
    "ayme's source never imports ayme by its package name",
  ],
  [
    "src/other/misplaced.ts",
    'export const load = () => import("@ayme-dev/ayme");',
    "ayme's source never imports ayme by its package name",
  ],
  [
    "src/other/misplaced.ts",
    'import type { Ayme } from "@ayme-dev/ayme";\nexport type Session = Ayme;',
    "ayme's source never imports ayme by its package name",
  ],
  [
    "src/other/misplaced.test.ts",
    'export type Session = import("@ayme-dev/ayme/internal").InspectorPort;',
    "ayme's source never imports ayme by its package name",
  ],
  // ayme's own build output, which would pass every rule above too.
  [
    "src/runs/domain/misplaced.ts",
    'export { listRegisteredPoms } from "../../../dist/internal.mjs";',
    "ayme's source never imports its own build output",
  ],
  [
    "src/tools/application/misplaced.ts",
    'export const load = () => import("../../../dist/index.mjs");',
    "ayme's source never imports its own build output",
  ],
  [
    "src/runtime/misplaced.ts",
    'import type { Ayme } from "../../dist/index.mjs";\nexport type Session = Ayme;',
    "ayme's source never imports its own build output",
  ],
  [
    "src/page-state/domain/misplaced.test.ts",
    'export type Session = import("../../../dist/index.mjs").Ayme;',
    "ayme's source never imports its own build output",
  ],
  [
    "src/misplaced.ts",
    'export { mergeInspectorState } from "../dist/inspector.mjs";',
    "ayme's source never imports its own build output",
  ],
  [
    "src/other/misplaced.ts",
    'export { listRegisteredPoms } from "../../dist/internal.mjs";',
    "ayme's source never imports its own build output",
  ],
  // typescript, an optional peer, only in compiler, type imports included.
  [
    "src/runtime/misplaced.ts",
    'import ts from "typescript";\nexport const kind = ts.SyntaxKind;',
    "Only compiler imports typescript",
  ],
  [
    "src/page-objects/domain/misplaced.ts",
    'import type ts from "typescript";\nexport type Node = ts.Node;',
    "Only compiler imports typescript",
  ],
  [
    "src/shared/misplaced.ts",
    'export type Node = import("typescript").Node;',
    "Only compiler imports typescript",
  ],
  [
    "src/misplaced.ts",
    'export const load = () => import("typescript");',
    "Only compiler imports typescript",
  ],
  [
    "src/tools/application/misplaced.test.ts",
    'import ts from "typescript";\nexport const kind = ts.SyntaxKind;',
    "Only compiler imports typescript",
  ],
  [
    "testing/misplaced.ts",
    'export type Node = import("typescript").Node;',
    "Only compiler imports typescript",
  ],
  [
    "src/runtime/misplaced.ts",
    'import ts from "@typescript/typescript6";\nexport const kind = ts.SyntaxKind;',
    "Only compiler imports typescript",
  ],
  // compiler uses only shared and page-objects' domain...
  [
    "src/compiler/misplaced.ts",
    'export { createPage } from "../page-objects/infrastructure";',
    "compiler uses only shared and page-objects' domain.",
  ],
  [
    "src/compiler/misplaced.ts",
    'export type Rooted = import("../page-objects/application").RootedToolInstance;',
    "compiler uses only shared and page-objects' domain.",
  ],
  [
    "src/compiler/misplaced.ts",
    'export type { RunContext } from "../runs/application";',
    "compiler may only use page-objects, shared, itself",
  ],
  // ...and only the ./compiler entry uses compiler.
  [
    "src/misplaced.ts",
    'export { createPomCompiler } from "./compiler/index";',
    "Only the ./compiler entry uses compiler",
  ],
  [
    "src/internal.ts",
    'export type Compiler = import("./compiler/index").PomCompiler;',
    "Only the ./compiler entry uses compiler",
  ],
  // The ./compiler entry itself, which would bring compiler with it.
  [
    "src/index.ts",
    'export * from "./compiler.js";',
    "Only the ./compiler entry uses compiler",
  ],
  [
    "src/inspector.ts",
    'export const load = () => import("./compiler");',
    "Only the ./compiler entry uses compiler",
  ],
  [
    "src/runtime/misplaced.ts",
    'export type Compiler = import("../compiler/index").PomCompiler;',
    "runtime may only use tools",
  ],
  // @playwright/test in in-page for types only, on its host side.
  [
    "src/in-page/host/misplaced.ts",
    'import { expect } from "@playwright/test";\nexport { expect };',
    "The in-page module's host side takes only Playwright's types",
  ],
  [
    "src/in-page/host/misplaced.ts",
    'export const load = () => import("@playwright/test");',
    "The in-page module's host side takes only Playwright's types",
  ],
  [
    "src/in-page/page/misplaced.ts",
    'import type { Page } from "@playwright/test";\nexport type Target = Page;',
    "The in-page module uses only shared and @ayme-dev/core",
  ],
  [
    "src/in-page/misplaced.ts",
    'export type Target = import("@playwright/test").Page;',
    "The in-page module uses only shared and @ayme-dev/core",
  ],
  // import { type Page } leaves import {} from "@playwright/test" in the
  // build under verbatimModuleSyntax, which loads Playwright.
  [
    "src/in-page/host/misplaced.ts",
    'import { type Page } from "@playwright/test";\nexport type Target = Page;',
    "The in-page module's host side takes only Playwright's types",
  ],
  [
    "src/in-page/host/misplaced.ts",
    'export { expect } from "@playwright/test";',
    "The in-page module's host side takes only Playwright's types",
  ],
];

// ESLint loads the package config and its import resolver on first use.
it(
  "lint flags an import against the slice and layer layout",
  { timeout: 60_000 },
  async () => {
    for (const [path, code, message] of refusals)
      expect(await lint(path, `${code}\n`), `${path}: ${code}`).toEqual([
        expect.stringContaining(message),
      ]);
  }
);

it(
  "lint lets test code use any slice, through its index.ts",
  { timeout: 60_000 },
  async () => {
    expect(
      await lint(
        "src/page-state/misplaced.test.ts",
        'export { createAyme } from "../runtime";\n'
      )
    ).toEqual([]);
  }
);

it(
  "lint gives test support its slice's own files, and other slices through their front doors (ADR-0057)",
  { timeout: 60_000 },
  async () => {
    const own =
      'export { createRunQueue } from "../../src/runs/application/run";\n';
    const deep =
      'export { movesUntil } from "../../src/page-state/domain/cursors";\n';
    expect(await lint("testing/runs/placed.ts", own)).toEqual([]);
    expect(
      await lint(
        "testing/runs/placed.ts",
        'export { createAyme } from "../../src/runtime";\n'
      )
    ).toEqual([]);
    expect(await lint("testing/runs/misplaced.ts", deep)).toEqual([
      expect.stringContaining("Import another slice through its front door"),
    ]);
    // Outside a slice's folder, front doors only.
    expect(
      await lint("testing/misplaced.ts", own.replace("../../src", "../src"))
    ).toEqual([
      expect.stringContaining("Import another slice through its front door"),
    ]);
  }
);

it(
  "lint lets a slice's infrastructure and tests use the browser, and domain and application name its types",
  { timeout: 60_000 },
  async () => {
    const allowed: [path: string, code: string][] = [
      [
        "src/tools/infrastructure/misplaced.ts",
        'export { createPage } from "@ayme-dev/playwright-lite";\nexport const title = () => document.title;',
      ],
      [
        "src/tools/application/misplaced.test.ts",
        "export const title = () => document.title;",
      ],
      ["src/page-state/domain/misplaced.ts", "export type Target = Element;"],
      [
        "src/runs/application/misplaced.ts",
        "export const last = (history: string[]) => history.at(-1);",
      ],
      // The in-page module's page part runs in the document.
      [
        "src/in-page/page/misplaced.ts",
        'export const title = () => document.title;\nexport const store = globalThis as object;\nexport { waitForSettled } from "@ayme-dev/core/structural-observation";',
      ],
      [
        "src/in-page/host/misplaced.ts",
        'export type { Page } from "@playwright/test";\nexport { AymeError } from "../../shared";',
      ],
      [
        "src/in-page/host/misplaced.ts",
        'export type Target = import("@playwright/test").Locator;',
      ],
      // Tests are let off: they may use any slice and package.
      [
        "src/in-page/host/misplaced.test.ts",
        'import { expect } from "@playwright/test";\nexport { expect };',
      ],
      [
        "src/misplaced.test.ts",
        'export { createPomCompiler } from "./compiler/index";',
      ],
      // compiler takes typescript, shared and page-objects' domain, and the
      // ./compiler entry takes compiler.
      [
        "src/compiler/misplaced.ts",
        'import ts from "typescript";\nexport const kind = ts.SyntaxKind;\nexport type { PageObjectId } from "../page-objects/domain";\nexport { AymeError } from "../shared";',
      ],
      [
        "src/compiler.ts",
        'export { createPomCompiler } from "./compiler/index";',
      ],
    ];
    for (const [path, code] of allowed)
      expect(await lint(path, `${code}\n`), `${path}: ${code}`).toEqual([]);
  }
);

it(
  "lint lets a layer use the layers it may of another slice, and shared",
  { timeout: 60_000 },
  async () => {
    const allowed: [path: string, code: string][] = [
      [
        "src/tools/domain/misplaced.ts",
        'export type { PageStateCapture } from "../../page-state/domain";\nexport { callers } from "../../shared";',
      ],
      [
        "src/tools/application/misplaced.ts",
        'export { createPageObjectIdSource } from "../../page-objects/application";\nexport type Capture = import("../../page-state/domain").PageStateCapture;',
      ],
      [
        "src/tools/infrastructure/misplaced.ts",
        'export const load = () => import("../../page-state/infrastructure");',
      ],
      [
        "src/runtime/misplaced.ts",
        'export { browserPageState } from "../page-state/infrastructure";',
      ],
      [
        "src/misplaced.ts",
        'export { createPage } from "./page-objects/infrastructure";',
      ],
      [
        "src/tools/domain/misplaced.test.ts",
        'export { listRegisteredPoms } from "../../page-objects/infrastructure";',
      ],
      [
        "src/page-state/infrastructure/misplaced.ts",
        'export { inPage } from "../../in-page";',
      ],
      [
        "src/runtime/misplaced.ts",
        'export type InPage = import("../in-page").InPage;',
      ],
      [
        "src/page-state/domain/misplaced.test.ts",
        'export { inPage } from "../../in-page";',
      ],
    ];
    for (const [path, code] of allowed)
      expect(await lint(path, `${code}\n`), `${path}: ${code}`).toEqual([]);
  }
);

// The layer rule's options, as lint applies them to a layered slice's file.
const layerRule = "horizontal-boundaries/dependencies";
type Exception = {
  from: { file: { path: string } };
  allow: { to: { file: { path: string } } };
};
type LayerPolicy = { allow?: unknown; disallow?: unknown };
type LayerOptions = { policies: LayerPolicy[] };
async function layerRuleOptions() {
  const config = (await eslint.calculateConfigForFile(
    join(packageRoot, "src/runs/domain/file.ts")
  )) as { rules?: Record<string, [unknown, LayerOptions?]> };
  const options = config.rules?.[layerRule]?.[1];
  // The layer rule itself, so a lookup that finds nothing cannot pass.
  expect(
    options?.policies.filter((policy) => policy.disallow),
    `lint's config has no ${layerRule} policies`
  ).toEqual(expect.arrayContaining([expect.anything()]));
  return options!;
}

/** A module's path without its index.ts or extension, as an import names it. */
const asImported = (path: string) => path.replace(/(\/index)?(\.[jt]s)?$/, "");

/**
 * Whether lint, with the layer rule's `options` but without `exception`,
 * refuses an import of the exception's own door in its file: `code`, or the
 * file on disk.
 */
async function refusesItsDoor(
  options: LayerOptions,
  exception: Exception,
  code?: string
) {
  const file = join(packageRoot, exception.from.file.path);
  const text = code ?? readFileSync(file, "utf8");
  const without = new ESLint({
    cwd: packageRoot,
    overrideConfig: {
      files: [exception.from.file.path],
      rules: {
        [layerRule]: [
          "error",
          {
            ...options,
            policies: options.policies.filter((policy) => policy !== exception),
          },
        ],
      },
    },
  });
  const [result] = await without.lintText(text, { filePath: file });
  const lines = text.split("\n");
  const offset = (line: number, column: number) =>
    lines.slice(0, line - 1).join("\n").length +
    (line > 1 ? 1 : 0) +
    column -
    1;
  const door = asImported(join(packageRoot, exception.allow.to.file.path));
  return result!.messages.some((message) => {
    if (message.ruleId !== layerRule) return false;
    // The import the refusal reports, ending in the module it names.
    const reported = text.slice(
      offset(message.line, message.column),
      offset(message.endLine ?? message.line, message.endColumn ?? Infinity)
    );
    const specifier = [...reported.matchAll(/["']([^"']+)["']/g)].at(-1)?.[1];
    return (
      specifier !== undefined &&
      asImported(resolve(dirname(file), specifier)) === door
    );
  });
}

it(
  "every exception to the layer order still names an import of its door lint would refuse",
  { timeout: 120_000 },
  async () => {
    const options = await layerRuleOptions();
    // eslint.config.js's exceptions are the rule's only allow policies.
    for (const exception of options.policies.filter((policy) => policy.allow)) {
      const { from, allow } = exception as Exception;
      expect(
        await refusesItsDoor(options, exception as Exception),
        `${from.file.path} no longer imports ${allow.to.file.path} against the layer order: remove its exception from eslint.config.js`
      ).toBe(true);
    }
  }
);

it(
  "an exception is stale when its file breaks the layer order only through another door",
  { timeout: 60_000 },
  async () => {
    const options = await layerRuleOptions();
    const exception: Exception = {
      from: { file: { path: "src/tools/application/misplaced.ts" } },
      allow: {
        to: { file: { path: "src/page-state/infrastructure/index.ts" } },
      },
    };
    const all = { ...options, policies: [...options.policies, exception] };
    expect(
      await refusesItsDoor(
        all,
        exception,
        'export { browserPageState } from "../../page-state/infrastructure";\n'
      )
    ).toBe(true);
    expect(
      await refusesItsDoor(
        all,
        exception,
        'export { listRegisteredPoms } from "../../page-objects/infrastructure";\nexport { getPomDefinitionText } from "../infrastructure/documentPageContext";\n'
      )
    ).toBe(false);
  }
);

it(
  "every file allowed Playwright Lite's internal entry still imports it",
  { timeout: 60_000 },
  async () => {
    const config = (await eslint.calculateConfigForFile(
      join(packageRoot, "src/runs/domain/file.ts")
    )) as {
      rules?: Record<string, [unknown, { policies: LayerPolicy[] }?]>;
    };
    const allowed = (config.rules?.["lite-internal/dependencies"]?.[1]
      ?.policies ?? []) as { from?: { file?: { path?: string } } }[];
    const files = allowed.flatMap(({ from }) =>
      from?.file?.path ? [from.file.path] : []
    );
    // The rule itself, so a lookup that finds nothing cannot pass.
    expect(config.rules?.["lite-internal/dependencies"]).toBeDefined();
    for (const file of files)
      expect(
        readFileSync(join(packageRoot, file), "utf8"),
        `${file} no longer imports @ayme-dev/playwright-lite/internal: remove it from eslint.config.js's allowlist`
      ).toContain('"@ayme-dev/playwright-lite/internal"');
  }
);

it(
  "every in-page host file allowed the browser's globals still reads the slot through them",
  { timeout: 60_000 },
  async () => {
    const files = readdirSync(join(packageRoot, "src/in-page/host")).filter(
      (file) => file.endsWith(".ts") && !/\.test\.ts$/.test(file)
    );
    const allowed: string[] = [];
    for (const file of files) {
      const config = (await eslint.calculateConfigForFile(
        join(packageRoot, "src/in-page/host", file)
      )) as { rules?: Record<string, unknown[]> };
      const refused = JSON.stringify(config.rules?.["no-restricted-globals"]);
      if (!refused?.includes("Only the in-page module's page part"))
        allowed.push(file);
    }
    // Every host file is refused the browser's globals, and the allowlist the
    // migration used is empty.
    expect(files.length).toBeGreaterThan(0);
    expect(allowed).toEqual([]);
  }
);

/** Every slice under src/ that lint holds to the layer order, and the layer
 * folders it knows, read from the layer rule's options. */
async function layeredSlices() {
  const src = join(packageRoot, "src");
  const slices = readdirSync(src, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const layered: string[] = [];
  const layers = new Set<string>();
  for (const slice of slices) {
    const config = (await eslint.calculateConfigForFile(
      join(src, slice, "domain", "file.ts")
    )) as { rules?: Record<string, [unknown, LayerOptions?]> };
    const options = config.rules?.[layerRule]?.[1];
    if (!options) continue;
    layered.push(slice);
    for (const policy of options.policies as {
      from?: { element?: { types?: string } };
    }[])
      if (policy.from?.element?.types) layers.add(policy.from.element.types);
  }
  return { layered, layers };
}

it(
  "every file of a layered slice sits in a layer folder, so the slice has no index.ts",
  { timeout: 60_000 },
  async () => {
    const { layered, layers } = await layeredSlices();
    // The rule itself, so a lookup that finds nothing cannot pass.
    expect(layered).toContain("page-state");
    expect([...layers]).toContain("domain");
    const outside = layered.flatMap((slice) =>
      readdirSync(join(packageRoot, "src", slice), {
        recursive: true,
        withFileTypes: true,
      })
        .filter((entry) => entry.isFile())
        .map((entry) =>
          relative(join(packageRoot, "src"), join(entry.parentPath, entry.name))
        )
        // A file at the slice's top is outside every layer folder; a deeper
        // one is in the folder its path starts with.
        .filter((path) => {
          const [, first, ...rest] = path.split(sep);
          return !rest.length || !layers.has(first!);
        })
    );
    expect(outside, "files outside a layer folder").toEqual([]);
  }
);

// An entry is what package.json exports, and the build makes only the
// entries tsdown.config.ts lists.
it(
  "every entry sits at the top of src/ and is listed in tsdown.config.ts",
  { timeout: 60_000 },
  async () => {
    // The config as tsdown reads it, spreads and all. By path, so the
    // typecheck does not follow it into the build's own modules.
    const { default: tsdown } = await vi.importActual<{
      default: { entry: string | string[] | Record<string, string> };
    }>("../tsdown.config.ts");
    // Each entry's source, and the name of the file the build makes of it: a
    // list names it after its source, a map by its key.
    const entries =
      typeof tsdown.entry === "object" && !Array.isArray(tsdown.entry)
        ? Object.entries(tsdown.entry)
        : [tsdown.entry]
            .flat()
            .map((source): [string, string] => [
              basename(source, ".ts"),
              source,
            ]);
    const listed = entries.map(([, source]) => source.replace(/^\.\//, ""));
    const built = entries.map(([name]) => name);
    const { exports } = JSON.parse(
      readFileSync(join(packageRoot, "package.json"), "utf8")
    ) as { exports: Record<string, { import: string }> };
    // Each export's built file, by the name the build gives it.
    const exported = Object.values(exports).map(({ import: file }) =>
      file.replace(/^\.\/dist\/(.+)\.mjs$/, "$1")
    );
    expect(exported.length).toBeGreaterThan(0);
    for (const entry of listed)
      expect(entry, `${entry} is not at the top of src/`).toMatch(
        /^src\/[^/]+\.ts$/
      );
    expect(built).toEqual(expect.arrayContaining(exported));
  }
);

it(
  "every folder of src/ is a slice eslint.config.js lists",
  { timeout: 60_000 },
  async () => {
    const config = (await eslint.calculateConfigForFile(
      join(packageRoot, "src/index.ts")
    )) as {
      rules?: Record<
        string,
        [
          unknown,
          {
            policies: { from: { element: { captured: { slice: string } } } }[];
          }?,
        ]
      >;
    };
    const listed = (
      config.rules?.["slice-boundaries/dependencies"]?.[1]?.policies ?? []
    ).map(({ from }) => from.element.captured.slice);
    // The rule itself, so a lookup that finds nothing cannot pass.
    expect(listed).toContain("compiler");
    const folders = readdirSync(join(packageRoot, "src"), {
      withFileTypes: true,
    })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(
      folders.filter((folder) => !listed.includes(folder)),
      "folders of src/ that are no slice: lint holds them to no slice's rules"
    ).toEqual([]);
  }
);

// Page Object Code runs only in pageObjectCode.ts (eslint.config.js).
const pageObjectCodeRule = "page-object-code/dependencies";
const pageObjectCodeRefusal = "Run Page Object Code through pageObjectCode.ts";

it(
  "lint refuses the raw accessors of Page Object Code outside its module, in every form of import, and lets that module and tests use them",
  { timeout: 60_000 },
  async () => {
    const raw = "../domain/rawPageObjectCode";
    const refused: [path: string, code: string][] = [
      [
        "src/page-objects/application/misplaced.ts",
        `import { modelOption } from "${raw}";\nexport const read = modelOption;`,
      ],
      [
        "src/page-objects/application/misplaced.ts",
        `import * as code from "${raw}";\nexport const read = code.modelOption;`,
      ],
      [
        "src/page-objects/application/misplaced.ts",
        `export const load = () => import("${raw}");`,
      ],
      [
        "src/page-objects/application/misplaced.ts",
        `import { declaresRoot, modelOption } from "${raw}";\nexport const read = [declaresRoot, modelOption];`,
      ],
      [
        "src/page-objects/domain/misplaced.ts",
        'import { availabilityPredicateOf } from "./rawPageObjectCode";\nexport const read = availabilityPredicateOf;',
      ],
      // The exceptions take only what they need.
      [
        "src/page-objects/application/pomPredicates.ts",
        `import { availabilityPredicateOf, modelOption } from "${raw}";\nexport const read = [availabilityPredicateOf, modelOption];`,
      ],
      [
        "src/page-objects/application/pomPredicates.ts",
        `import * as code from "${raw}";\nexport const read = code.availabilityPredicateOf;`,
      ],
      [
        "src/page-objects/domain/decorators.ts",
        'import { modelOption } from "./rawPageObjectCode";\nexport const read = modelOption;',
      ],
    ];
    for (const [path, code] of refused)
      expect(await lint(path, `${code}\n`), `${path}: ${code}`).toEqual([
        expect.stringContaining(pageObjectCodeRefusal),
      ]);
    const allowed: [path: string, code: string][] = [
      [
        "src/page-objects/application/pageObjectCode.ts",
        `import * as code from "${raw}";\nexport const read = code.modelOption;\nexport const load = () => import("${raw}");`,
      ],
      [
        "src/page-objects/application/misplaced.test.ts",
        `import { modelOption } from "${raw}";\nexport const read = modelOption;`,
      ],
      // Whether a class declares a root is read without running it.
      [
        "src/page-objects/application/misplaced.ts",
        `import { declaresRoot } from "${raw}";\nexport const read = declaresRoot;`,
      ],
      [
        "src/page-objects/application/pomPredicates.ts",
        `import { availabilityPredicateOf } from "${raw}";\nexport const read = availabilityPredicateOf;`,
      ],
      [
        "src/page-objects/domain/decorators.ts",
        'import { keepAvailabilityPredicate, keepModelOptions } from "./rawPageObjectCode";\nexport const keep = [keepAvailabilityPredicate, keepModelOptions];',
      ],
    ];
    for (const [path, code] of allowed)
      expect(await lint(path, `${code}\n`), `${path}: ${code}`).toEqual([]);
  }
);

it(
  "every exception to Page Object Code's module still reaches a raw accessor lint would refuse",
  { timeout: 120_000 },
  async () => {
    const config = (await eslint.calculateConfigForFile(
      join(packageRoot, "src/runtime/file.ts")
    )) as {
      rules?: Record<
        string,
        [unknown, { policies: { allow?: unknown; from?: unknown }[] }?]
      >;
    };
    const allowed = (config.rules?.[pageObjectCodeRule]?.[1]?.policies ?? [])
      .flatMap((policy) =>
        policy.allow && policy.from
          ? [(policy.from as { file: { path: string } }).file.path]
          : []
      )
      .filter((path) => basename(path) !== "pageObjectCode.ts");
    expect(allowed).toEqual(expect.arrayContaining([expect.anything()]));
    for (const path of allowed) {
      // The file's own imports, read as if it were another file beside it.
      const code = readFileSync(join(packageRoot, path), "utf8");
      expect(
        await lint(join(dirname(path), "misplaced.ts"), code),
        `${path} no longer reaches a raw accessor of Page Object Code: remove its exception from eslint.config.js`
      ).toEqual(
        expect.arrayContaining([expect.stringContaining(pageObjectCodeRefusal)])
      );
    }
  }
);
