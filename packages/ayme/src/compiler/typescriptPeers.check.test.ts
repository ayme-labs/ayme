import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { TYPESCRIPT6 } from "./typescriptApi";
import { SUPPORTED_TYPESCRIPT } from "./typescriptPeer";

describe("assertSupportedTypeScript", () => {
  it("matches the package's peer range", () => {
    const manifest = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf8")
    ) as { peerDependencies: Record<string, string> };
    expect(manifest.peerDependencies.typescript).toBe(SUPPORTED_TYPESCRIPT);
  });
});

describe("compilerApi", () => {
  // Browser-only installs download no TypeScript (ADR-0075).
  it("is an optional peer of the package, never a dependency", () => {
    const manifest = JSON.parse(
      readFileSync(new URL("../../package.json", import.meta.url), "utf8")
    ) as {
      dependencies?: Record<string, string>;
      peerDependencies: Record<string, string>;
      peerDependenciesMeta: Record<string, { optional?: boolean }>;
    };
    expect(manifest.dependencies?.[TYPESCRIPT6]).toBeUndefined();
    expect(manifest.peerDependencies[TYPESCRIPT6]).toBe("^6.0.2");
    expect(manifest.peerDependenciesMeta[TYPESCRIPT6]?.optional).toBe(true);
  });
});
