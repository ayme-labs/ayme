import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { Linter } from "eslint";
import vueClassRules from "./vue-class-rules.js";

const exampleVue = path.resolve(import.meta.dirname, "../../apps/example-vue");

/** The reports of `rule` for a `.vue` file with `code`, linted as the Vue example's lint script does. */
function lint(code, rule) {
  return new Linter({ cwd: exampleVue })
    .verify(code, vueClassRules, {
      filename: path.join(exampleVue, "src/Example.vue"),
    })
    .filter((message) => message.ruleId === `shadcn/${rule}`);
}

test("a class Tailwind does not generate, in a .vue template, is an error", () => {
  const reports = lint(
    `<template><div class="flex rounded-huge" /></template>\n`,
    "no-unknown-classes"
  );
  assert.equal(reports.length, 1);
  assert.equal(reports[0].severity, 2);
  assert.match(reports[0].message, /rounded-huge/);
});

test("a class bound in a .vue template is read too", () => {
  const reports = lint(
    `<template><div :class="cn('flex', 'text-md')" /></template>\n<script setup lang="ts">import { cn } from "@/lib/utils";</script>\n`,
    "no-unknown-classes"
  );
  assert.equal(reports.length, 1);
  assert.match(reports[0].message, /text-md/);
});

test("a class Tailwind generates passes in a .vue template", () => {
  assert.deepEqual(
    lint(
      `<template><div class="flex text-base text-muted-foreground" /></template>\n`,
      "no-unknown-classes"
    ),
    []
  );
});
