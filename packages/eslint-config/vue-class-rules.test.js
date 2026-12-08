import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { ESLint } from "eslint";

const exampleVue = path.resolve(import.meta.dirname, "../../apps/example-vue");
const eslint = new ESLint({ cwd: exampleVue });

/** The reports of `rule` for a `.vue` file with `code` at `file`, linted with
 * the Vue example's own ESLint config. */
async function lint(code, rule, file = "src/Example.vue") {
  const [result] = await eslint.lintText(code, {
    filePath: path.join(exampleVue, file),
  });
  return result.messages.filter((message) => message.ruleId === rule);
}

test("a class Tailwind does not generate, in a .vue template, is an error", async () => {
  const reports = await lint(
    `<template><div class="flex rounded-huge" /></template>\n`,
    "shadcn/no-unknown-classes"
  );
  assert.equal(reports.length, 1);
  assert.equal(reports[0].severity, 2);
  assert.match(reports[0].message, /rounded-huge/);
});

test("a class bound in a .vue template is read too", async () => {
  const reports = await lint(
    `<template><div :class="cn('flex', 'text-md')" /></template>\n<script setup lang="ts">import { cn } from "@/lib/utils";</script>\n`,
    "shadcn/no-unknown-classes"
  );
  assert.equal(reports.length, 1);
  assert.match(reports[0].message, /text-md/);
});

test("a class Tailwind generates passes in a .vue template", async () => {
  assert.deepEqual(
    await lint(
      `<template><div class="flex text-base text-muted-foreground" /></template>\n`,
      "shadcn/no-unknown-classes"
    ),
    []
  );
});

const restyledButton = `<script setup lang="ts">import { Button } from "@/components/ui/button";</script>\n<template><Button class="p-4" /></template>\n`;

test("restyling a shadcn-vue component in the app's own components is an error", async () => {
  const reports = await lint(
    restyledButton,
    "shadcn/no-restyle",
    "src/components/Example.vue"
  );
  assert.equal(reports.length, 1);
  assert.equal(reports[0].severity, 2);
});

test("the copied shadcn-vue components may restyle each other", async () => {
  assert.deepEqual(
    await lint(
      restyledButton,
      "shadcn/no-restyle",
      "src/components/ui/button/Example.vue"
    ),
    []
  );
});

test("a misspelt colour class is an error in the copied shadcn-vue components", async () => {
  const [result] = await eslint.lintText(
    `<template><div class="flex bg-primarry" /></template>\n`,
    { filePath: path.join(exampleVue, "src/components/ui/button/Example.vue") }
  );
  const reports = result.messages.filter((message) =>
    message.ruleId?.startsWith("shadcn/")
  );
  assert.equal(reports.length, 1);
  assert.equal(reports[0].severity, 2);
  assert.match(reports[0].message, /bg-primarry/);
});

test("a report does not point at the design system's tokens, which the app does not use", async () => {
  const [report] = await lint(
    `<template><div class="rounded-huge" /></template>\n`,
    "shadcn/no-unknown-classes"
  );
  assert.doesNotMatch(report.message, /design-system/);
});

const cardTitle = (classes) =>
  `<script setup lang="ts">import { CardTitle } from "@/components/ui/card";</script>\n<template><CardTitle class="${classes}">Title</CardTitle></template>\n`;

test("a card title may take its heading level's size", async () => {
  assert.deepEqual(
    await lint(cardTitle("text-xl tracking-tight"), "shadcn/no-restyle"),
    []
  );
});

test("a card title's colour is still the component's", async () => {
  const reports = await lint(cardTitle("bg-muted"), "shadcn/no-restyle");
  assert.equal(reports.length, 1);
});

test("a disable comment in a .vue template silences the next line", async () => {
  const [result] = await eslint.lintText(
    `<script setup lang="ts">import { Button } from "@/components/ui/button";</script>\n<template>\n  <!-- eslint-disable-next-line shadcn/no-restyle -- the reason -->\n  <Button class="p-4" />\n</template>\n`,
    { filePath: path.join(exampleVue, "src/Example.vue") }
  );
  assert.deepEqual(result.messages, []);
});

test("a disable comment in a .vue template with nothing to silence is an error", async () => {
  const reports = await lint(
    `<template>\n  <!-- eslint-disable-next-line shadcn/no-restyle -- the reason -->\n  <div class="p-4" />\n</template>\n`,
    "vue/comment-directive"
  );
  assert.equal(reports.length, 1);
});
