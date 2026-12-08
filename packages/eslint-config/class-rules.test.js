import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { ESLint, Linter } from "eslint";
import base from "./base.js";
import classRules, { frozen } from "./class-rules.js";

const packages = path.resolve(import.meta.dirname, "..");

/**
 * The reports of `rule` for `code`, linted as a file of `pkg` with the
 * blocking set on, and the frozen set too when `withFrozen`, the way that
 * package's lint script runs it.
 */
function lint(
  code,
  rule,
  { pkg = "inspector", file = "src/Example.tsx", withFrozen = false } = {}
) {
  const cwd = path.join(packages, pkg);
  const config = [...base, ...classRules, ...(withFrozen ? frozen : [])];
  return new Linter({ cwd })
    .verify(code, config, {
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

// Checked against each surface's real stylesheet, so it fails if the palette
// is put back into the design system's theme.
test("a palette class is an error", () => {
  for (const pkg of ["inspector", "recorder-window"]) {
    const reports = lint(
      `export const A = () => <div className="text-green-700" />;\n`,
      "no-raw-colors",
      { pkg }
    );
    assert.equal(reports.length, 1, pkg);
    assert.equal(reports[0].severity, 2, pkg);
  }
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

/** The reports of a frozen `rule` for `code`. */
const lintFrozen = (code, rule, options = {}) =>
  lint(code, rule, { ...options, withFrozen: true });

test("restyling a design-system component is an error", () => {
  for (const className of ["p-4", "bg-primary", "text-lg", "rounded-full"]) {
    const reports = lintFrozen(
      `${button}export const A = () => <Button className="${className}" />;\n`,
      "no-restyle"
    );
    assert.equal(reports.length, 1, className);
    assert.equal(reports[0].severity, 2, className);
  }
});

test("placing a design-system component with layout classes passes", () => {
  assert.deepEqual(
    lintFrozen(
      `${button}export const A = () => <Button className="mt-2 w-full shrink-0" />;\n`,
      "no-restyle"
    ),
    []
  );
});

test("the design system's own components may style each other", async () => {
  const cwd = path.join(packages, "design-system");
  const [result] = await new ESLint({ cwd }).lintText(
    `${button}export const A = () => <Button className="p-4 bg-primary" />;\n`,
    { filePath: path.join(cwd, "src/components/example.tsx") }
  );
  assert.deepEqual(
    result.messages.filter(({ ruleId }) => ruleId === "shadcn/no-restyle"),
    []
  );
});

test("a package's own components folder gets no restyle exemption from the preset", () => {
  assert.equal(
    lintFrozen(
      `${button}export const A = () => <Button className="p-4" />;\n`,
      "no-restyle",
      { file: "src/components/example.tsx" }
    ).length,
    1
  );
});

test("an arbitrary size of type, spacing or colour is an error", () => {
  for (const className of [
    "text-[13px]",
    "p-[13px]",
    "gap-[7px]",
    "bg-[#3b82f6]",
  ]) {
    const reports = lintFrozen(
      `export const A = () => <div className="${className}" />;\n`,
      "no-arbitrary-values"
    );
    assert.equal(reports.length, 1, className);
    assert.equal(reports[0].severity, 2, className);
  }
});

test("arbitrary layout and motion values pass", () => {
  const layoutAndMotion = [
    "transition-[opacity,scale]",
    "grid-cols-[minmax(0,1fr)_auto]",
    "h-[calc(100%+12px)]",
    "pl-(--indent)",
  ];
  for (const className of layoutAndMotion) {
    assert.deepEqual(
      lintFrozen(
        `export const A = () => <div className="${className}" />;\n`,
        "no-arbitrary-values"
      ),
      [],
      className
    );
  }
});

test("an inline style is an error", () => {
  for (const style of [
    "{{ paddingLeft: 8 + depth * 16 }}",
    '{{ color: "red" }}',
    "{offsets(depth)}",
    "{sizes}",
  ]) {
    const reports = lintFrozen(
      `const offsets = (depth) => ({ left: depth });\nexport const A = ({ depth, sizes }) => <div style=${style} />;\n`,
      "no-inline-styles"
    );
    assert.equal(reports.length, 1, style);
    assert.equal(reports[0].severity, 2, style);
  }
});

test("a value computed at runtime, passed as a custom property, passes", () => {
  assert.deepEqual(
    lintFrozen(
      'export const A = ({ depth }) => <div className="pl-(--indent)" style={{ "--indent": `${8 + depth * 16}px` }} />;\n',
      "no-inline-styles"
    ),
    []
  );
});
