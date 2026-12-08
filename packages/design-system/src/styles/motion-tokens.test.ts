import { readFileSync } from "node:fs";
import { join } from "node:path";

import tailwind from "@tailwindcss/postcss";
import postcss from "postcss";
import { describe, expect, it } from "vitest";

const styles = import.meta.dirname;

/** The `--ease-*` variables tokens.css declares. */
const eases = [
  ...new Set(
    readFileSync(join(styles, "tokens.css"), "utf8").match(
      /--ease-[\w-]+(?=:)/g
    )
  ),
];

/** `entry` compiled by Tailwind with no class in use. */
async function compile(entry: string) {
  const { css } = await postcss([tailwind()]).process(entry, {
    from: join(styles, "motion-tokens.test.css"),
  });
  return css;
}

// Pages and ayme-private read the eases with var(), which Tailwind does not
// see, so each must be declared whether or not a class uses it.
describe("the ease variables", () => {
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
      expect(eases.length).toBeGreaterThan(0);
      for (const ease of eases) expect(css, ease).toContain(`${ease}:`);
    },
    30_000
  );
});
