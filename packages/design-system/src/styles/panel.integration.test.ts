// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import postcss from "postcss";
import { afterEach, expect, it } from "vitest";

const declared = (file: string) => {
  const rules: { selector: string; property: string; value: string }[] = [];
  postcss
    .parse(readFileSync(join(import.meta.dirname, file), "utf8"))
    .each((node) => {
      if (node.type !== "rule") return;
      node.walkDecls(({ prop, value }) => {
        rules.push({ selector: node.selector, property: prop, value });
      });
    });
  return rules;
};

afterEach(() => document.documentElement.removeAttribute("class"));

// panel.css comes after tokens.css, so a light value of it that also matched
// a dark `:root` would win over the dark one.
it("leaves every dark token its dark value on a page that is dark itself", () => {
  document.documentElement.className = "dark";
  const dark = new Set(
    [...declared("tokens.css"), ...declared("panel.css")]
      .filter(({ selector }) => selector === ".dark")
      .map(({ property }) => property)
  );
  const light = declared("panel.css").filter(
    ({ selector }) => selector !== ".dark"
  );

  expect(light.length).toBeGreaterThan(0);
  for (const { selector, property } of light) {
    expect(document.documentElement.matches(selector.split(",")[0]!)).toBe(
      false
    );
    expect(dark, property).toContain(property);
  }
});
