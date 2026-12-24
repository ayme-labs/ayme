import { join } from "node:path";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
  buildFailed,
  circleAdvice,
  compileErrors,
  pageObjectClasses,
} from "./builtEntry";

const entry = "/app/ayme/page-objects.ts";

class Basket {}
class Checkout {}

it("takes the classes the entry's default export lists", async () => {
  expect(
    await Effect.runPromise(
      pageObjectClasses({ default: [Basket, Checkout] }, entry)
    )
  ).toEqual([Basket, Checkout]);
});

it.each([[{}], [{ default: Basket }], [{ default: [Basket, "Checkout"] }]])(
  "refuses an entry whose default export is not an array of classes: %o",
  async (module) => {
    const error = await Effect.runPromise(
      Effect.flip(pageObjectClasses(module, entry))
    );
    expect(error.message).toBe(
      "The default export of /app/ayme/page-objects.ts is not an array of Page Object classes. List the project's Page Object classes in it: export default [Basket, Checkout];"
    );
  }
);

it("refuses an entry that lists two different classes of one name, and takes one listed twice", async () => {
  const Cart = { Basket: class {} }.Basket;
  const error = await Effect.runPromise(
    Effect.flip(pageObjectClasses({ default: [Basket, Cart] }, entry))
  );
  expect(error.message).toBe(
    "The default export of /app/ayme/page-objects.ts lists two different classes named Basket. ayme tells Page Object classes apart by name: rename one of them."
  );
  expect(
    await Effect.runPromise(
      pageObjectClasses({ default: [Basket, Basket] }, entry)
    )
  ).toEqual([Basket, Basket]);
});

it("says which entry did not build, above the build's own messages", () => {
  expect(
    buildFailed(entry, [
      'ayme/pom/Basket.ts:3:9: ERROR: Expected ";" but found "basket"\n',
      'ayme/pom/Checkout.ts:1:0: ERROR: Could not resolve "./Cart"\n',
    ]).message
  ).toBe(
    'The Page Objects of /app/ayme/page-objects.ts did not build:\nayme/pom/Basket.ts:3:9: ERROR: Expected ";" but found "basket"\nayme/pom/Checkout.ts:1:0: ERROR: Could not resolve "./Cart"'
  );
});

it("names the first error on one line, with where it is as an editor counts it, from 1 and in characters, as far as esbuild knows", () => {
  expect(
    buildFailed(
      entry,
      ["the formatted messages"],
      [
        {
          text: 'Expected ";" but found "basket"',
          location: {
            file: "ayme/pom/Basket.ts",
            line: 3,
            // The UTF-8 bytes of "é ", which are two characters.
            column: 3,
            lineText: "é basket = 1;",
          },
        },
        { text: "Could not resolve" },
      ]
    ).first
  ).toBe('ayme/pom/Basket.ts:3:3: Expected ";" but found "basket"');
  expect(
    buildFailed(
      entry,
      ["m"],
      [{ text: "Wrong.", location: { file: "a.ts", line: 2, column: 4 } }]
    ).first
  ).toBe("a.ts:2: Wrong.");
  expect(
    buildFailed(
      entry,
      ["m"],
      [{ text: "Wrong.", location: { file: "a.ts", line: 2, lineText: "x" } }]
    ).first
  ).toBe("a.ts:2: Wrong.");
  // esbuild's line 0 is no line: the place is the file.
  expect(
    buildFailed(
      entry,
      ["m"],
      [
        {
          text: "Wrong.",
          location: { file: "a.ts", line: 0, column: 0, lineText: "" },
        },
      ]
    ).first
  ).toBe("a.ts: Wrong.");
  expect(
    buildFailed(entry, ["m"], [{ text: "Wrong.", location: { file: "a.ts" } }])
      .first
  ).toBe("a.ts: Wrong.");
  expect(buildFailed(entry, ["m"], [{ text: "No entry." }]).first).toBe(
    "No entry."
  );
  expect(buildFailed(entry, ["m"]).first).toBeUndefined();
});

it("puts each of the compiler's diagnostics where it names, or at the module it compiled", () => {
  expect(
    compileErrors(
      [
        { text: "No tsconfig.json reaches the module." },
        { text: "The tsconfig is not valid.", file: "/app/ayme/tsconfig.json" },
        {
          text: "@ayme.action needs a method.",
          file: "/app/ayme/pom/Basket.ts",
          line: 4,
          column: 3,
          lineText: "  @ayme.action get total() {",
        },
      ],
      "/app/ayme/pom/Basket.ts"
    )
  ).toEqual([
    {
      text: "No tsconfig.json reaches the module.",
      location: { file: "/app/ayme/pom/Basket.ts" },
    },
    {
      text: "The tsconfig is not valid.",
      location: { file: "/app/ayme/tsconfig.json" },
    },
    {
      text: "@ayme.action needs a method.",
      location: {
        file: "/app/ayme/pom/Basket.ts",
        line: 4,
        // TypeScript counts from 1, esbuild from 0, in UTF-8 bytes.
        column: 2,
        lineText: "  @ayme.action get total() {",
      },
    },
  ]);
});

it("counts a column in the UTF-8 bytes before it, as esbuild does", () => {
  expect(
    compileErrors(
      [
        {
          text: "Wrong.",
          file: "/app/a.ts",
          line: 1,
          column: 5,
          lineText: "é = 1;",
        },
      ],
      "/app/a.ts"
    )[0]!.location
  ).toMatchObject({ column: 5 });
});

describe("the advice on a class that extends undefined", () => {
  // The circles it names are tested on real builds, in
  // nodeBuild.integration.test.ts.
  const imports = (...paths: string[]) => ({
    bytes: 1,
    imports: paths.map((path) => ({ path, kind: "import-statement" as const })),
  });
  const metafile = {
    inputs: {
      "Shop.ts": imports("Base.ts"),
      "Base.ts": imports("Cart.ts"),
      "Cart.ts": imports("Base.ts"),
    },
    outputs: {
      "page-objects.mjs": {
        ...{ bytes: 1, inputs: {}, imports: [], exports: [] },
        entryPoint: "Shop.ts",
      },
    },
  };
  const thrown = (frame: string, message = "Class extends value undefined") => {
    const error = new TypeError(message);
    error.stack = `TypeError: ${message}\n${frame}\n    at run (node:internal:5:1)`;
    return error;
  };
  const inFile = (name: string) =>
    `    at <anonymous> (${join("/app", name)}:5:8)`;
  const advice = (cause: unknown) => circleAdvice(cause, metafile, "/app");

  it("names the circle of the file it threw in", () => {
    expect(advice(thrown(inFile("Cart.ts")))).toContain(
      ": Cart.ts → Base.ts → Cart.ts. "
    );
  });

  const stackless = new TypeError("Class extends value undefined");
  delete stackless.stack;
  it.each([
    ["the error is another", thrown(inFile("Cart.ts"), "boom")],
    ["the value thrown is no error", "boom"],
    ["the error has no stack", stackless],
    [
      "it threw outside the build, though a file of it is further up",
      thrown(`    at node_modules/ui/index.js:1:1\n${inFile("Cart.ts")}`),
    ],
  ])("is none when %s", (_, cause) => {
    expect(advice(cause)).toBe("");
  });
});
