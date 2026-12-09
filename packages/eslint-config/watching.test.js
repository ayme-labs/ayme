import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { Linter } from "eslint";
import base from "./base.js";
import {
  fileMessage,
  noFileWatching,
  noPageWatching,
  pageMessage,
  plugin,
} from "./watching.js";

const linter = new Linter();
const page = [...base, ...noPageWatching({ ignores: ["src/driver.ts"] })];
const files = [...base, ...noFileWatching({ files: ["src/compiler/**"] })];

/** Whether `config` refuses `code` in `filename`, with `message` each time. */
function refused(config, message, code, filename) {
  const all = linter.verify(code, config, { filename });
  // Code that does not parse would count as not refused.
  assert.deepEqual(
    all.filter(({ fatal }) => fatal),
    [],
    code
  );
  const reported = all.filter(({ ruleId }) => ruleId?.startsWith(`${plugin}/`));
  for (const report of reported)
    assert.ok(report.message.endsWith(message), report.message);
  return reported.length > 0;
}

test("each refusal cites an ADR that exists", () => {
  for (const message of [pageMessage, fileMessage]) {
    const [adr] = /docs\/adr\/[\w-]+\.md/.exec(message);
    assert.ok(fs.existsSync(new URL(`../../${adr}`, import.meta.url)), adr);
  }
});

test("source that may not watch the page reaches no page global, timer, observer or listener", () => {
  for (const code of [
    "export const title = document.title;\n",
    'export const onServer = typeof window === "undefined";\n',
    "export const frame = globalThis.requestAnimationFrame;\n",
    "new MutationObserver(() => {}).observe(null, {});\n",
    "new ResizeObserver(() => {});\n",
    "setInterval(() => {}, 100);\n",
    "setTimeout(() => {}, 0);\n",
    'addEventListener("click", () => {});\n',
    // Through an element a framework hands over.
    "export const page = (element: Element) => element.ownerDocument;\n",
    'export const view = (root: Document) => root["defaultView"];\n',
    "export const poll = (view: Window) => view.setInterval(() => {}, 100);\n",
    'export const listen = (element: Element) => element.addEventListener("click", () => {});\n',
  ])
    assert.ok(refused(page, pageMessage, code, "src/index.ts"), code);
});

test("a listener on something handed in, a local of a global's name, a test and an exempt file are not refused", () => {
  for (const [code, filename] of [
    [
      'export const stopOn = (signal: AbortSignal, stop: () => void) => signal.addEventListener("abort", stop);\n',
      "src/index.ts",
    ],
    [
      "export const last = (history: string[]) => history.at(-1);\n",
      "src/index.ts",
    ],
    ["export const title = document.title;\n", "src/index.browser.test.ts"],
    ["export const title = document.title;\n", "src/fixtures/app.ts"],
    ["setTimeout(() => {}, 50);\n", "src/driver.ts"],
  ])
    assert.ok(!refused(page, pageMessage, code, filename), code);
});

test("the compiler reaches no file watcher and no timer", () => {
  for (const code of [
    'import { watch } from "node:fs";\nexport { watch };\n',
    'import { watch } from "node:fs/promises";\nexport { watch };\n',
    'import { watchFile } from "fs";\nexport { watchFile };\n',
    'import chokidar from "chokidar";\nexport { chokidar };\n',
    'import { setTimeout } from "node:timers/promises";\nexport { setTimeout };\n',
    'export const watcher = import("chokidar");\n',
    'import fs from "node:fs";\nfs.watch(".", () => {});\n',
    'import fs from "node:fs";\nexport const { watchFile } = fs;\n',
    'import ts from "typescript";\nexport const start = ts.createWatchProgram;\n',
    'import { createWatchProgram } from "typescript";\nexport { createWatchProgram };\n',
    'import ts from "typescript";\nexport const start = ts.sys.watchDirectory;\n',
    'import fs from "node:fs";\nfs["watch"](".", () => {});\n',
    'import fs from "node:fs";\nexport const { "watch": observe } = fs;\n',
    "setInterval(() => {}, 100);\n",
    "export const poll = globalThis.setInterval;\n",
  ])
    assert.ok(
      refused(files, fileMessage, code, "src/compiler/pomProgram.ts"),
      code
    );
  assert.ok(
    refused(
      files,
      fileMessage,
      'import fs from "node:fs";\nfs.watch(".", () => {});\n',
      "src/compiler/pomProgram.mts"
    )
  );
});

test("reading a file, naming files for the bundler to watch, code outside the compiler and a test are not refused", () => {
  for (const [code, filename] of [
    [
      'import fs from "node:fs";\nexport const text = fs.readFileSync("a", "utf8");\n',
      "src/compiler/pomProgram.ts",
    ],
    [
      'export const tell = (context: { addWatchFile(id: string): void }) => context.addWatchFile("a");\nexport const result = { watchFiles: ["a"] };\n',
      "src/compiler/pomProgram.ts",
    ],
    ["setTimeout(() => {}, 0);\n", "src/runs/domain/run.ts"],
    ["setTimeout(() => {}, 0);\n", "src/compiler/pomProgram.test.ts"],
    [
      'import { watch } from "node:fs";\nexport { watch };\n',
      "src/compiler/__tests__/watch.ts",
    ],
  ])
    assert.ok(!refused(files, fileMessage, code, filename), code);
});
