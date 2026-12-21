import { describe, expect, it } from "vitest";

import { assertSupportedTypeScript } from "./typescriptPeer";

describe("assertSupportedTypeScript", () => {
  it("accepts the versions in the range", () => {
    for (const version of [
      "5.4.5",
      "5.9.3",
      "6.0.3",
      "6.1.0-dev.20261101",
      "7.0.2",
    ])
      expect(() => assertSupportedTypeScript(version)).not.toThrow();
  });

  it("names a version outside the range, and the range", () => {
    for (const version of ["4.9.5", "5.3.3", "8.0.0"])
      expect(() => assertSupportedTypeScript(version)).toThrow(
        new Error(
          `[ayme] TypeScript ${version} is installed, and the Page Object compiler supports TypeScript >=5.4 <8.`
        )
      );
  });
});
