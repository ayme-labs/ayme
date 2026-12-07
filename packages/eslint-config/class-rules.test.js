import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { Linter } from "eslint";
import base from "./base.js";
import classRules from "./class-rules.js";

const packages = path.resolve(import.meta.dirname, "..");

/**
 * The reports of `rule` for `code`, linted as a file of `pkg` with the
 * blocking set on, the way that package's lint script runs it.
 */
function lint(
  code,
  rule,
  { pkg = "inspector", file = "src/Example.tsx" } = {}
) {
  const cwd = path.join(packages, pkg);
  return new Linter({ cwd })
    .verify(code, [...base, ...classRules], {
      filename: path.join(cwd, file),
    })
    .filter((message) => message.ruleId === `shadcn/${rule}`);
}

test("a class Tailwind does not generate is an error", () => {
  const reports = lint(
    `export const A = () => <div className="flex rounded-huge" />;\n`,
    "no-unknown-classes"
  );
  assert.equal(reports.length, 1);
  assert.equal(reports[0].severity, 2);
  assert.match(reports[0].message, /rounded-huge/);
});

test("a class from the design system's theme or the package's own passes", () => {
  assert.deepEqual(
    lint(
      `export const A = () => <div className="bg-primary text-muted-foreground h-header" />;\n`,
      "no-unknown-classes"
    ),
    []
  );
});

const button = `import { Button } from "@ayme-dev/design-system/components/button";\n`;

test("a design-system component's class built from a template string is an error", () => {
  const reports = lint(
    `${button}export const A = ({ tone }) => <Button className={\`text-\${tone}\`} />;\n`,
    "require-static-classes"
  );
  assert.equal(reports.length, 1);
  assert.equal(reports[0].severity, 2);
});

test("a component's classes chosen whole, by condition, pass", () => {
  assert.deepEqual(
    lint(
      `import { cn } from "@ayme-dev/design-system/lib/utils";\n${button}export const A = ({ on }) => <Button className={cn("mt-2", on && "w-full")} />;\n`,
      "require-static-classes"
    ),
    []
  );
});

test("a hard-coded colour on an element is an error", () => {
  for (const attribute of [
    'fill="#3b82f6"',
    'stroke="red"',
    'stopColor="oklch(0.5 0.1 200)"',
  ]) {
    const reports = lint(
      `export const A = () => <svg><path ${attribute} /></svg>;\n`,
      "no-raw-colors"
    );
    assert.equal(reports.length, 1, attribute);
    assert.equal(reports[0].severity, 2, attribute);
  }
});

test("a semantic colour, or the current text colour, passes", () => {
  assert.deepEqual(
    lint(
      `export const A = () => <svg className="bg-primary text-success border-border"><path fill="currentColor" /></svg>;\n`,
      "no-raw-colors"
    ),
    []
  );
});

test("a report names where the design system's tokens live", () => {
  const [report] = lint(
    `export const A = () => <div className="rounded-huge" />;\n`,
    "no-unknown-classes"
  );
  assert.match(
    report.message,
    /packages\/design-system\/src\/styles\/tokens\.css/
  );
});

test("a class one package's stylesheet declares is unknown in another", () => {
  const code = `export const A = () => <div className="h-header" />;\n`;
  assert.deepEqual(lint(code, "no-unknown-classes"), []);
  assert.equal(
    lint(code, "no-unknown-classes", { pkg: "recorder-window" }).length,
    1
  );
});
