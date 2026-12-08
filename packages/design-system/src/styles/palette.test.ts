import { readFileSync } from "node:fs";
import { join } from "node:path";

import tailwind from "@tailwindcss/postcss";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const styles = import.meta.dirname;

/** The palette steps palette.css declares, such as `--color-green-700`. */
const steps = [
  ...new Set(
    readFileSync(join(styles, "palette.css"), "utf8").match(
      /--color-[a-z]+-\d+(?=:)/g
    )
  ),
];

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
    "are all declared in %s",
    async (_, entry) => {
      const css = await compile(entry);
      expect(steps.length).toBeGreaterThan(0);
      for (const step of steps) expect(css, step).toContain(`${step}:`);
    },
    30_000
  );
});
