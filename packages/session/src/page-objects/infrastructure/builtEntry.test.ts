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

describe("the advice on a class that loaded before the class it extends", () => {
  /** A built module of files that load in the order given, each with what it
   * imports, and a package. index.ts has no code. As esbuild writes it, the
   * imports of packages come before all code, and those of the first file
   * that has code share one name with it. */
  const built = (
    files: Record<string, readonly string[]>,
    kind: "import-statement" | "dynamic-import" = "import-statement"
  ) => {
    const names = Object.keys(files);
    const [first, ...rest] = names.filter((name) => name !== "index.ts");
    return {
      code: [
        ...names
          .filter((name) => name !== first)
          .map((name) => `// ${name}\nimport "a-package";\n`),
        `// ${first}\nimport "a-package";\ncode();\n`,
        ...rest.map((name) => `// ${name}\ncode();\n`),
      ].join("\n"),
      metafile: {
        inputs: Object.fromEntries(
          Object.entries(files).map(([name, imports]) => [
            name,
            { bytes: 1, imports: imports.map((path) => ({ path, kind })) },
          ])
        ),
      },
    };
  };
  const thrown = (file: string, message = "Class extends value undefined") => {
    const error = new TypeError(message);
    error.stack = `TypeError: ${message}\n    at <anonymous> (${join("/app", file)}:5:8)\n    at ModuleJob.run (node:internal/modules/esm/module_job:561:25)`;
    return error;
  };
  const CIRCLE = {
    "index.ts": ["Base.ts", "Cart.ts"],
    "Cart.ts": ["Base.ts"],
    "Base.ts": ["index.ts"],
  };

  it("names the circle through the base, not a shorter one through a file that had loaded", () => {
    const files = { "Part.ts": ["Cart.ts"], ...CIRCLE };
    files["Cart.ts"] = ["Part.ts", "Base.ts"];

    expect(circleAdvice(thrown("Cart.ts"), built(files), "/app")).toContain(
      ": Cart.ts → Base.ts → index.ts → Cart.ts. "
    );
  });

  it.each([
    ["the error is another", thrown("Cart.ts", "boom"), built(CIRCLE)],
    ["the value thrown is no error", "boom", built(CIRCLE)],
    ["the stack names no file of the build", thrown("Shop.ts"), built(CIRCLE)],
    [
      "no imports go in a circle",
      thrown("Cart.ts"),
      built({ "Cart.ts": ["Base.ts"], "Base.ts": [] }),
    ],
    [
      "the circle has an import() in it",
      thrown("Cart.ts"),
      built(CIRCLE, "dynamic-import"),
    ],
  ])("is none when %s", (_, cause, module) => {
    expect(circleAdvice(cause, module, "/app")).toBe("");
  });
});
