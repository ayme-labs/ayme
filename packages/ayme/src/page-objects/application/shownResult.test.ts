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

/** Stands for a Playwright Page, whose bundle renames the class. */
class _Page {
  readonly _type = "Page";
  readonly _guid = "page@1";
}

/** Data of the project's own, whose text is over 1,000 characters. */
class Report {
  constructor(readonly rows: readonly object[]) {}
}

const rows = Array.from({ length: 30 }, (_, id) => ({
  id,
  customer: "Ada Lovelace",
}));

class LineItems extends Array<bigint> {}
class Totals extends Map<string, bigint> {}
class Tags extends Set<bigint> {}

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
    [LineItems.of(1n, 2n), "LineItems(2) [ 1n, 2n ]"],
    [new Totals([["a", 1n]]), "Totals(1) [Map] { 'a' => 1n }"],
    [new Tags([1n]), "Tags(1) [Set] { 1n }"],
    [
      Object.defineProperty({ id: 1n }, "__proto__", {
        value: 2,
        enumerable: true,
      }),
      "{ id: 1n, ['__proto__']: 2 }",
    ],
  ])("is text, as Node prints the value: %o", (value, resultText) => {
    expect(shown(value)).toStrictEqual({ resultText });
  });

  it("prints a URL as Node does", () => {
    const url = new URL("https://shop.example/cart?open=1");

    expect(shown({ url })).toStrictEqual({ resultText: inspect({ url }) });
  });

  it("prints an instance of the project's own whole, however long, up to where any text is cut", () => {
    const { resultText } = shown({ report: new Report(rows) });

    expect(resultText!.length).toBeGreaterThan(1_000);
    expect(resultText).toContain("{ id: 29, customer: 'Ada Lovelace' }");
  });

  it.each([
    [new Error("The name is taken."), "[Error: The name is taken.]"],
    [new RangeError("Too many."), "[RangeError: Too many.]"],
    [
      Object.assign(new Error("Late."), { name: "TimeoutError" }),
      "[TimeoutError: Late.]",
    ],
    [new Error(""), "[Error]"],
  ])("prints an error's message without its stack: %o", (error, text) => {
    expect(shown({ saved: false, error }).resultText).toBe(
      `{ saved: false, error: ${text} }`
    );
  });

  describe("an error inside an instance of the project's own", () => {
    class SaveResult {
      declare parent?: SaveResult;
      constructor(readonly detail: unknown) {}
    }
    const taken = Object.assign(
      new Error("Taken.", { cause: new Error("Offline.") }),
      { code: "E_TAKEN" }
    );
    const nested = new SaveResult(taken);
    nested.parent = new SaveResult(nested);
    nested.parent.parent = nested;

    it.each([
      [new SaveResult(taken), "SaveResult { detail: [Error: Taken.] }"],
      [
        { result: new SaveResult([taken]) },
        "{ result: SaveResult { detail: [ [Error: Taken.] ] } }",
      ],
      [
        new SaveResult(new Map([["name", { taken }]])),
        "SaveResult { detail: Map(1) { 'name' => { taken: [Error: Taken.] } } }",
      ],
      [
        new SaveResult(new SaveResult(taken)),
        "SaveResult { detail: SaveResult { detail: [Error: Taken.] } }",
      ],
      [
        nested,
        "<ref *1> SaveResult { detail: [Error: Taken.], parent: SaveResult { detail: [Circular *1], parent: [Circular *1] } }",
      ],
      [
        new SaveResult({ at: new Date(0), taken }),
        "SaveResult { detail: { at: 1970-01-01T00:00:00.000Z, taken: [Error: Taken.] } }",
      ],
    ])("prints its message alone: %#", (value, text) => {
      const { resultText } = shown(value);

      expect(resultText!.replace(/\s+/g, " ")).toBe(text);
    });

    it("prints as an instance prints itself, where it does", () => {
      class Failure extends SaveResult {
        [inspect.custom]() {
          return `Failure\n    at line 1`;
        }
      }

      expect(shown(new Failure(taken)).resultText).toBe(
        "Failure\n    at line 1"
      );
    });
  });

  it.each([
    [dialog, "[Dialog]"],
    [new _Page(), "[Page]"],
    [{ steps: [{ dialog }] }, "{ steps: [ { dialog: [Dialog] } ] }"],
    [{ name: "a", dialog }, "{ name: 'a', dialog: [Dialog] }"],
    [
      new Map([["open", { dialogs: [dialog] }]]),
      "Map(1) { 'open' => { dialogs: [ [Dialog] ] } }",
    ],
    [new Map([[dialog, 1]]), "Map(1) { [Dialog] => 1 }"],
    [new Set([dialog]), "Set(1) { [Dialog] }"],
  ])(
    "names the class of Playwright's own object, and of an instance that holds one: %#",
    (value, resultText) => {
      expect(shown(value)).toStrictEqual({ resultText });
    }
  );

  it.each([
    [(response: object) => response, "APIResponse: 401 Unauthorized"],
    [(response: object) => new Report([response]), "[Report]"],
    [(response: object) => Object.assign(() => {}, { response }), "[Function]"],
    [
      (response: object) => ({ response }),
      "{ response: APIResponse: 401 Unauthorized }",
    ],
  ])(
    "shows an APIResponse's status without its headers, and no instance that holds one: %#",
    (holding, resultText) => {
      const response = {
        [inspect.custom]: () =>
          "APIResponse: 401 Unauthorized\n  Set-Cookie: sid=SECRET",
      };
      Object.setPrototypeOf(response, class APIResponse {}.prototype);

      expect(shown(holding(response))).toStrictEqual({ resultText });
      // Node versions write a field named by a symbol differently.
      const bySymbol = { id: 1n, [Symbol("login")]: holding(response) };
      expect(shown(bySymbol).resultText).not.toContain("SECRET");
    }
  );

  it("names a class of the project's own as the project does", () => {
    class _Row2 extends Dialog {
      _type = "a field of the project's own";
    }

    expect(shown(new _Row2(new _Page()))).toStrictEqual({
      resultText: "[_Row2]",
    });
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
    Object.assign(value, { page: new _Page() });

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
    // Node prints it as "Symbol(…)", 8 characters around the description.
    const text = (length: number) =>
      shown(Symbol("x".repeat(length - 8))).resultText;

    expect(text(4_000)).toBe(`Symbol(${"x".repeat(3_992)})`);
    expect(text(4_001)).toBe(
      `Symbol(${"x".repeat(3_993)}… (cut: 4000 of 4001 characters)`
    );
  });

  describe("a list longer than the 100 items Node prints", () => {
    const list = Array.from({ length: 250 }, (_, i) => BigInt(i));
    const scattered: unknown[] = [];
    for (let i = 0; i < 250; i++) scattered[i * 3] = BigInt(i);

    it.each([
      ["and says how many more there are", list],
      // Node aligns numbers to the right, unless the item after them is none.
      ["and lines them up", list.with(100, "a" as never)],
      ["with its empty places", scattered],
      ["with a field of its own", Object.assign([...list], { total: 5n })],
    ])("prints as Node prints it, %s", (_, value) => {
      expect(shown(value)).toStrictEqual({ resultText: inspect(value) });
    });

    it("is not read whole for every row that shares it", () => {
      const read = vi.fn(Reflect.getOwnPropertyDescriptor);
      const options = new Proxy(Array.from({ length: 3_000 }, String), {
        getOwnPropertyDescriptor: read,
      });
      const at = new Date(0);

      shown(Array.from({ length: 50 }, () => ({ at, options })));

      expect(read.mock.calls.length).toBeLessThan(50 * 200);
    });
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
    [
      "a field that throws",
      { name: "Ada", order: throwing },
      "{ name: 'Ada', order: { total: [Getter] } }",
    ],
    ["a list too deep to walk", deep, "[ [ [ [Array] ] ] ]"],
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
