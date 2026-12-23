import { SourceMap } from "node:module";

import { describe, expect, it } from "vitest";

import { diagnosticsOf } from "../../testing/compiler/pomCompileError.testSupport";
import { transpilePomModule } from "./transpilePomModule";
import { ts, type TypeScript } from "./typescriptApi";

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

  it("leaves out imported names used only as types, and keeps a side-effect import and a decorator's", () => {
    const code = [
      'import "./polyfill";',
      'import { ayme } from "@ayme-dev/ayme";',
      'import { Locator, Page } from "@playwright/test";',
      'import { Row, RowData } from "./Row";',
      "@ayme",
      "export class OrdersPage {",
      "  constructor(readonly page: Page) {}",
      "  row(root: Locator): Row { return new Row(root); }",
      "  read(): RowData { return this.row(this.page.locator('li')).read(); }",
      "}",
    ].join("\n");

    const imports = transpilePomModule(code, "/work/ayme/pom/OrdersPage.ts")
      .split("\n")
      .filter((line) => line.startsWith("import "));

    expect(imports).toEqual([
      'import "./polyfill";',
      'import { ayme } from "@ayme-dev/ayme";',
      'import { Row } from "./Row";',
    ]);
  });

  it("ends with an inline source map of the lines as written, only when it is given a transformer to run first", () => {
    const fileName = "/work/ayme/pom/PlainPage.ts";
    const code = "const first = 1;\nconst second = 2;\n";
    const addsALine: TypeScript.TransformerFactory<TypeScript.SourceFile> =
      () => (file) =>
        ts.factory.updateSourceFile(file, [
          ts.factory.createExpressionStatement(
            ts.factory.createIdentifier("added()")
          ),
          ...file.statements,
        ]);

    expect(transpilePomModule(code, fileName)).not.toContain(
      "sourceMappingURL"
    );

    const mapped = transpilePomModule(code, fileName, addsALine);
    const inline =
      /\n\/\/# sourceMappingURL=data:application\/json;base64,(\S+)\s*$/.exec(
        mapped
      );
    expect(mapped.match(/sourceMappingURL/g)).toHaveLength(1);
    const map = new SourceMap(
      JSON.parse(Buffer.from(inline![1]!, "base64").toString())
    );
    const generated = mapped.split("\n");
    const at = generated.findIndex((line) => line.includes("second"));
    const entry = map.findEntry(at, generated[at]!.indexOf("second"));
    // Source line 2, though the added statement shifts it down in the output.
    expect(entry).toMatchObject({ originalLine: 1 });
  });
});
