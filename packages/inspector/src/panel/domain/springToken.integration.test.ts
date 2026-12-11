import { describe, expect, it } from "vitest";
import css from "virtual:ayme-inspector-css";

import { spring, springEasing } from "./motion";

// Integration test: the panel's spring against the stylesheet the workspace's
// Tailwind compiles for it.

describe("springEasing", () => {
  // The design system's tokens.css keeps a copy, which the Inspector's
  // stylesheet ships minified.
  it("is the spring the panel's stylesheet carries", () => {
    const numbers = (value = "") => value.match(/-?\d*\.?\d+/g)?.map(Number);
    const token = /--ease-spring:\s*(linear\([^)]*\))/.exec(css)?.[1];
    const [, amount, unit] =
      /--duration-spring:\s*([\d.]+)(m?s)/.exec(css) ?? [];

    expect(numbers(token)).toEqual(numbers(springEasing()));
    expect(Number(amount) * (unit === "s" ? 1000 : 1)).toBe(spring.duration);
  });
});
