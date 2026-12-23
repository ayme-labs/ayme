import { inspect } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";
import { shownResult } from "./shownResult";

afterEach(() => {
  vi.restoreAllMocks();
});

const shown = (value: unknown) => shownResult(value, {});

class Money {
  constructor(
    readonly amount: number,
    readonly currency: string
  ) {}
}

/** Stands for a Playwright Page: Node prints pages of its insides. */
class _Page {
  readonly channels = Array.from({ length: 90 }, (_, id) => ({
    id,
    kind: "channel",
  }));
}

class Dialog {
  constructor(readonly page: _Page) {}
}

const dialog = new Dialog(new _Page());

describe("a result shown as JSON", () => {
  it.each([
    [{ name: "Ada", tags: undefined }, { name: "Ada" }],
    [
      { address: { city: "London", zip: undefined } },
      { address: { city: "London" } },
    ],
    [
      [1, undefined, 3],
      [1, null, 3],
    ],
    ["{ total: NaN }", "{ total: NaN }"],
    [null, null],
  ])("is what JSON writes of the value: %o", (value, result) => {
    expect(shown(value)).toStrictEqual({ result });
  });

  it("holds an object the value has twice, which is no cycle", () => {
    const address = { city: "London" };

    expect(shown({ home: address, work: address })).toStrictEqual({
      result: { home: address, work: address },
    });
  });

  it("leaves out what JSON does not write of an array, such as a function on it", () => {
    const list = Object.assign([1], { read: () => {} });

    expect(shown(list)).toStrictEqual({ result: [1] });
  });

  it("takes an object without a prototype", () => {
    const bare = Object.assign(Object.create(null) as object, { a: 1 });

    expect(shown(bare)).toStrictEqual({ result: { a: 1 } });
  });
});

describe("a result JSON has no form for", () => {
  it("prints an array's empty places and a field named by a symbol, as Node does", () => {
    const sparse = [1n];
    sparse.length = 3;
    const value = { sparse, [Symbol("mark")]: 1 };

    expect(shown(value)).toStrictEqual({ resultText: inspect(value) });
  });

  const cycle: Record<string, unknown> = { name: "a" };
  cycle.self = cycle;
  const mapInItself = new Map<string, unknown>();
  mapInItself.set("self", mapInItself);
  const setInItself = new Set<unknown>();
  setInItself.add(setInItself);

  it.each([
    [{ paidAt: new Date(0) }, "{ paidAt: 1970-01-01T00:00:00.000Z }"],
    [{ totals: new Map([["a", 1]]) }, "{ totals: Map(1) { 'a' => 1 } }"],
    [new Set(["a"]), "Set(1) { 'a' }"],
    [{ total: NaN, tags: undefined }, "{ total: NaN, tags: undefined }"],
    [NaN, "NaN"],
    [{ id: 1n }, "{ id: 1n }"],
    [() => {}, "[Function (anonymous)]"],
    [[new Money(5, "EUR")], "[ Money { amount: 5, currency: 'EUR' } ]"],
    [cycle, "<ref *1> { name: 'a', self: [Circular *1] }"],
    [mapInItself, "<ref *1> Map(1) { 'self' => [Circular *1] }"],
    [setInItself, "<ref *1> Set(1) { [Circular *1] }"],
    [{ id: 1n, parent: null }, "{ id: 1n, parent: null }"],
  ])("is text, as Node prints the value: %o", (value, resultText) => {
    expect(shown(value)).toStrictEqual({ resultText });
  });

  it("prints a URL as Node does", () => {
    const url = new URL("https://shop.example/cart?open=1");

    expect(shown({ url })).toStrictEqual({ resultText: inspect({ url }) });
  });

  it.each([
    [dialog, "[Dialog]"],
    [new _Page(), "[Page]"],
    [{ name: "a", dialog }, "{ name: 'a', dialog: [Dialog] }"],
    [
      new Map([["open", { dialogs: [dialog] }]]),
      "Map(1) { 'open' => { dialogs: [ [Dialog] ] } }",
    ],
    [new Map([[dialog, 1]]), "Map(1) { [Dialog] => 1 }"],
    [new Set([dialog]), "Set(1) { [Dialog] }"],
  ])(
    "names the class of an instance whose insides are long: %#",
    (value, resultText) => {
      expect(shown(value)).toStrictEqual({ resultText });
    }
  );

  it("prints an instance of 1,000 characters, and names the class of a longer one", () => {
    class Due_Date {
      constructor(readonly length: number) {}
      [inspect.custom]() {
        return "x".repeat(this.length);
      }
    }

    expect(shown(new Due_Date(1_000)).resultText).toBe("x".repeat(1_000));
    expect(shown(new Due_Date(1_001)).resultText).toBe("[Due_Date]");
  });

  it("names the class of an instance whose own printing throws, beside the rest of the value", () => {
    class Broken {
      [inspect.custom]() {
        throw new Error("no");
      }
    }

    expect(shown({ name: "a", broken: new Broken() })).toStrictEqual({
      resultText: "{ name: 'a', broken: [Broken] }",
    });
  });

  it.each([
    Object.create(Object.create(null) as object) as object,
    new (class {})(),
    Object.create({ constructor: { name: 5 } }) as object,
  ])("calls an instance without a class name an object: %#", (value) => {
    Object.assign(value, { page: new _Page().channels });

    expect(shown(value)).toStrictEqual({ resultText: "[object]" });
  });

  it("cuts a long text, and says so", () => {
    const { resultText } = shown({ at: 1n, note: "x".repeat(9_000) });

    expect(resultText).toHaveLength(
      4_000 + "… (cut: 4000 of 9022 characters)".length
    );
    expect(resultText).toMatch(
      /^\{\n {2}at: 1n,\n {2}note: 'x+… \(cut: 4000 of \d+ characters\)$/
    );
  });

  it("keeps a text of the length it cuts at whole", () => {
    const around = inspect({ at: 1n, note: "" }).length;
    const whole = (length: number) =>
      shown({ at: 1n, note: "x".repeat(length) }).resultText;

    expect(around).toBeLessThan(4_000);
    const broken = whole(3_000)!.length - 3_000;
    expect(whole(4_000 - broken)).not.toContain("cut:");
    expect(whole(4_001 - broken)).toContain("(cut: 4000 of 4001 characters)");
  });

  it("prints what a value with very many instances shows without reading the rest", () => {
    const read = vi.fn(() => "a row");
    class Row {
      [inspect.custom] = read;
    }

    shown(Array.from({ length: 5_000 }, () => new Row()));

    expect(read.mock.calls.length).toBeLessThan(1_000);
  });
});

describe("a result that cannot be read, of an action that ran", () => {
  const throwing = {
    get total() {
      throw new Error("no");
    },
  };
  const deep: unknown[] = [];
  let inner = deep;
  for (let depth = 0; depth < 50_000; depth++) {
    const next: unknown[] = [];
    inner.push(next);
    inner = next;
  }
  const unwritten = Object.defineProperty({ a: 1 }, "toJSON", {
    value: () => undefined,
  });

  it.each([
    ["a field that throws", throwing, "[Object]"],
    ["one inside a Map", new Map([["a", throwing]]), "[Map]"],
    ["a list too deep to walk", deep, "[Array]"],
    ["a value that writes itself as nothing", unwritten, "{ a: 1 }"],
  ])("still answers, for %s", (_, value, resultText) => {
    expect(shown(value)).toStrictEqual({ resultText });
  });
});

describe("a result in a page, which has no Node to print it", () => {
  it.each([
    [new Date(0), "[Date]"],
    [{ at: new Date(0) }, "[Object]"],
    [Object.assign(Object.create(null) as object, { id: 1n }), "[object]"],
    [() => {}, "[Function]"],
    [NaN, "NaN"],
    [1n, "1"],
  ])("names its class: %o", (value, resultText) => {
    vi.spyOn(process, "getBuiltinModule").mockReturnValue(undefined as never);

    expect(shown(value)).toStrictEqual({ resultText });
  });
});

describe("what an action returned nothing for", () => {
  it("has no result", () => {
    expect(shown(undefined)).toStrictEqual({});
  });
});

describe("a Page Object the action is declared to return", () => {
  const tool = { returnPoms: ["Dialog"] };

  it("gets no word, since the Page Object Tree shows it", () => {
    expect(shownResult(dialog, tool)).toStrictEqual({});
  });

  it.each([
    [[dialog], "[ [Dialog] ]"],
    [{ dialog }, "{ dialog: [Dialog] }"],
  ])("is named in a value that holds it: %#", (value, resultText) => {
    expect(shownResult(value, tool)).toStrictEqual({ resultText });
  });

  it("gets no word either when it is of a class that extends the declared one", () => {
    class ConfirmDialog extends Dialog {}

    expect(
      shownResult(new ConfirmDialog(dialog.page), {
        returnPoms: ["AccountPage", "Dialog"],
      })
    ).toStrictEqual({});
  });

  it.each([
    [new Date(0), "1970-01-01T00:00:00.000Z"],
    [NaN, "NaN"],
    [
      Object.create(Object.create(null) as object),
      "Object <[Object: null prototype] {}> {}",
    ],
  ])(
    "does not silence what is returned in its place: %o",
    (value, resultText) => {
      expect(shownResult(value, tool)).toStrictEqual({ resultText });
    }
  );

  it("gets its word from an action that declares none", () => {
    expect(shownResult(dialog, { returnPoms: [] })).toStrictEqual({
      resultText: "[Dialog]",
    });
  });
});
