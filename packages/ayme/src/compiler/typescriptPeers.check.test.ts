import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { TYPESCRIPT6 } from "./typescriptApi";
import { SUPPORTED_TYPESCRIPT } from "./typescriptPeer";

const manifest = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8")
) as {
  dependencies?: Record<string, string>;
  peerDependencies: Record<string, string>;
  peerDependenciesMeta: Record<string, { optional?: boolean }>;
};

it("the compiler's TypeScript range matches the package's peer range", () => {
  expect(manifest.peerDependencies.typescript).toBe(SUPPORTED_TYPESCRIPT);
});

// Browser-only installs download no TypeScript (ADR-0065).
it("the TypeScript 6 compatibility package is an optional peer of the package, never a dependency", () => {
  expect(manifest.dependencies?.[TYPESCRIPT6]).toBeUndefined();
  expect(manifest.peerDependencies[TYPESCRIPT6]).toBe("^6.0.2");
  expect(manifest.peerDependenciesMeta[TYPESCRIPT6]?.optional).toBe(true);
});
