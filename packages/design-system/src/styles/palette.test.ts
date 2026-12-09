import { join } from "node:path";

import tailwind from "@tailwindcss/postcss";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const styles = import.meta.dirname;

// The names are a contract with ayme-private, so they are listed here rather
// than read from palette.css: a renamed or deleted step fails.
const families = [
  "red",
  "orange",
  "yellow",
  "green",
  "cyan",
  "blue",
  "purple",
  "pink",
  "gray",
  "neutral",
];
const shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const steps = families.flatMap((family) =>
  shades.map((shade) => `--color-${family}-${shade}`)
);

/** The custom properties `css` declares for `selector`, such as `:host`. */
function declaredFor(css: string, selector: string) {
  const names = new Set<string>();
  postcss.parse(css).walkRules((rule) => {
    if (rule.selectors.includes(selector))
      rule.walkDecls((decl) => void names.add(decl.prop));
  });
  return names;
}

/** `entry` compiled by Tailwind with no class in use. */
async function compile(entry: string) {
  const { css } = await postcss([tailwind()]).process(entry, {
    from: join(styles, "palette.test.css"),
  });
  return css;
}

// ayme-private reads the palette with var() about 1,500 times, which
// Tailwind does not see, so every step must be declared whether or not
// anything uses it.
describe("the palette variables", () => {
  it.each([
    ["a page's build", '@import "./globals.css";\n'],
    [
      "a shadow root's build",
      '@import "tailwindcss" source(none);\n@import "./theme.css";\n',
    ],
  ])(
    "are all declared for the document and a shadow root in %s",
    async (_, entry) => {
      const css = await compile(entry);
      for (const selector of [":root", ":host"]) {
        const declared = declaredFor(css, selector);
        expect(
          steps.filter((step) => !declared.has(step)),
          selector
        ).toEqual([]);
      }
    },
    30_000
  );
});
