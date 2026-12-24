import { describe, expect, it } from "vitest";
import { isJsonValue, type PomLocatorMemberManifest } from "./contracts";

describe("isJsonValue", () => {
  it("accepts plain objects and arrays", () => {
    expect(isJsonValue({ a: 1, b: [true, null, "x"] })).toBe(true);
    expect(isJsonValue([1, "two", { three: 3 }])).toBe(true);
  });

  it("rejects objects with non-JSON values nested inside", () => {
    expect(isJsonValue({ fn: () => {} })).toBe(false);
    expect(isJsonValue({ n: NaN })).toBe(false);
  });

  it("rejects cyclic objects", () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    expect(isJsonValue(a)).toBe(false);
  });

  it("rejects cyclic arrays", () => {
    const a: unknown[] = [1];
    a.push(a);
    expect(isJsonValue(a)).toBe(false);
  });

  it("accepts repeated shared references (DAG, not cycle)", () => {
    const shared = { n: 1 };
    expect(isJsonValue({ a: shared, b: shared })).toBe(true);
  });
});

describe("a Locator child's manifest", () => {
  it("must say whether the Locator is one element or a collection", () => {
    const undeclared = {
      memberName: "rows",
      kind: "locator",
      access: "field",
    } as const;
    // @ts-expect-error A reader could not tell which of the two it is.
    const manifest: PomLocatorMemberManifest = undeclared;
    expect(manifest.collection).toBeUndefined();
  });
});
