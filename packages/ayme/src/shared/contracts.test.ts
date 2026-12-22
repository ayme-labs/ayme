import { describe, expect, it } from "vitest";
import { isJsonValue, notJson } from "./contracts";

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

describe("notJson", () => {
  class Row {}
  class Due_Date {}
  const nameless = Object.create(Object.create(null) as object) as object;
  const loop: Record<string, unknown> = {};
  loop.next = [loop];

  it.each([
    [new Row(), { path: "", what: "an instance of Row" }],
    [new Due_Date(), { path: "", what: "an instance of Due_Date" }],
    [nameless, { path: "", what: "a class instance" }],
    [new (class {})(), { path: "", what: "a class instance" }],
    [
      Object.create({ constructor: { name: 5 } }) as object,
      { path: "", what: "a class instance" },
    ],
    [() => {}, { path: "", what: "a function" }],
    [{ id: 1n }, { path: "id", what: "a bigint" }],
    [{ total: NaN }, { path: "total", what: "NaN" }],
    [[1, new Date(0)], { path: "[1]", what: "an instance of Date" }],
    [
      { rows: [{ "Due on": new Date(0) }] },
      { path: 'rows[0]["Due on"]', what: "an instance of Date" },
    ],
    [loop, { path: "next[0]", what: "an object that contains itself" }],
  ])(
    "names where a value is not JSON and what is there: %o",
    (value, found) => {
      expect(notJson(value)).toEqual(found);
    }
  );

  it("finds nothing in the way of an undefined field or item, which JSON leaves out or writes as null", () => {
    expect(notJson({ a: 1, b: undefined })).toBeUndefined();
    expect(notJson([1, undefined])).toBeUndefined();
  });

  it("ignores what JSON does not write of an array, such as a match's groups", () => {
    const list = Object.assign([1], { read: () => {} });

    expect(notJson(list)).toBeUndefined();
  });
});
