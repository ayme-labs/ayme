import { describe, expect, it } from "vitest";
import { isJsonValue } from "./contracts";

describe("isJsonValue", () => {
  it("accepts plain objects and arrays", () => {
    expect(isJsonValue({ a: 1, b: [true, null, "x"] })).toBe(true);
    expect(isJsonValue([1, "two", { three: 3 }])).toBe(true);
  });

  it("rejects objects with non-JSON values nested inside", () => {
    expect(isJsonValue({ fn: () => {} })).toBe(false);
    expect(isJsonValue({ n: NaN })).toBe(false);
  });

  it("rejects undefined, in a field and an item too, since its type has none", () => {
    expect(isJsonValue(undefined)).toBe(false);
    expect(isJsonValue({ a: 1, b: undefined })).toBe(false);
    expect(isJsonValue([1, undefined])).toBe(false);
  });

  it("accepts an object without a prototype", () => {
    const bare = Object.assign(Object.create(null) as object, { a: 1 });
    expect(isJsonValue(bare)).toBe(true);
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
