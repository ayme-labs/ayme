import { describe, expect, it } from "vitest";

import { diagnosticsOf } from "../../testing/compiler/pomCompileError.testSupport";
import { transpilePomModule } from "./transpilePomModule";

describe("transpilePomModule", () => {
  it("names the line and column of each syntax error", () => {
    const fileName = "/work/ayme/pom/PlainPage.ts";

    expect(
      diagnosticsOf(() => transpilePomModule("const { = 1 } = {};\n", fileName))
    ).toEqual([
      {
        text: "Property destructuring pattern expected.",
        file: fileName,
        line: 1,
        column: 9,
        lineText: "const { = 1 } = {};",
      },
      {
        text: "':' expected.",
        file: fileName,
        line: 1,
        column: 13,
        lineText: "const { = 1 } = {};",
      },
    ]);
  });

  it("leaves a byte order mark out of a syntax error's line and column, as TypeScript does reading the file", () => {
    const fileName = "/work/ayme/pom/PlainPage.ts";

    expect(
      diagnosticsOf(() =>
        transpilePomModule("\uFEFFconst value = ;\n", fileName)
      )
    ).toEqual([
      {
        text: "Expression expected.",
        file: fileName,
        line: 1,
        column: 15,
        lineText: "const value = ;",
      },
    ]);
  });

  it("ends with an inline source map to the file, whose lines the caller renumbers, only when it is given those", () => {
    const fileName = "/work/ayme/pom/PlainPage.ts";
    const code = "const first = 1;\nconst second = 2;\n";

    expect(transpilePomModule(code, fileName)).not.toContain(
      "sourceMappingURL"
    );

    const mapped = transpilePomModule(code, fileName, (line) => line + 10);
    const inline =
      /\n\/\/# sourceMappingURL=data:application\/json;base64,(\S+)\n$/.exec(
        mapped
      );
    expect(mapped.match(/sourceMappingURL/g)).toHaveLength(1);
    expect(
      JSON.parse(Buffer.from(inline![1]!, "base64").toString())
    ).toMatchObject({
      sources: ["PlainPage.ts"],
      // The first generated line holds nothing; the next is source line 10,
      // and the one after it is the line below.
      mappings: expect.stringMatching(/^;AAUA,[^;]*;AAC/),
    });
  });
});
