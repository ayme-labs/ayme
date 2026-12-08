import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { cn } from "./utils";

const tokens = readFileSync(
  join(import.meta.dirname, "../styles/tokens.css"),
  "utf8"
);
/** The names tokens.css declares under `--<namespace>-*` in the theme. */
const named = (namespace: string) => [
  ...new Set(
    [...tokens.matchAll(new RegExp(`--${namespace}-([\\w-]+):`, "g"))].map(
      ([, name]) => name
    )
  ),
];

// A component's own classes come first and the caller's last, so the
// caller's must replace any of the same kind, the design system's own
// utilities included.
describe("cn", () => {
  it.each(named("transition-duration"))(
    "lets a caller's duration replace duration-%s, and the reverse",
    (name) => {
      expect(cn(`duration-${name}`, "duration-200")).toBe("duration-200");
      expect(cn("duration-200", `duration-${name}`)).toBe(`duration-${name}`);
    }
  );

  it.each(named("ease"))(
    "lets a caller's ease replace ease-%s, and the reverse",
    (name) => {
      expect(cn(`ease-${name}`, "ease-linear")).toBe("ease-linear");
      expect(cn("ease-linear", `ease-${name}`)).toBe(`ease-${name}`);
    }
  );

  it("treats text-2xs as a font size, not a colour", () => {
    expect(cn("text-2xs", "text-primary")).toBe("text-2xs text-primary");
    expect(cn("text-2xs", "text-sm")).toBe("text-sm");
    expect(cn("text-sm", "text-2xs")).toBe("text-2xs");
  });
});
