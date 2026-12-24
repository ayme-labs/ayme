import fs from "node:fs";
import { SourceMap } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPomCompiler } from "./index";
import {
  diagnosticsOf,
  positionOf,
} from "../../testing/compiler/pomCompileError.testSupport";

// Each test builds TypeScript Programs, which run several times slower on CI
// while the browser suites and the packed-consumer test run beside them.
vi.setConfig({ testTimeout: 15_000 });

const fixture = (name: string) =>
  fileURLToPath(new URL(`./fixtures/${name}.ts`, import.meta.url));
const source = (fileName: string) => fs.readFileSync(fileName, "utf8");
const tsconfigPath = fileURLToPath(
  new URL("./fixtures/tsconfig.json", import.meta.url)
);

/** The 1-based line of the source that the first line of the compiled
 * JavaScript holding `marker` maps to, through its inline source map. */
function mappedLine(code: string, marker: string): number | undefined {
  const lines = code.split("\n");
  const generated = lines.findIndex((line) => line.includes(marker));
  const inline =
    /\/\/# sourceMappingURL=data:application\/json;base64,(\S+)\s*$/.exec(code);
  if (generated < 0 || !inline) return undefined;
  const map = new SourceMap(
    JSON.parse(Buffer.from(inline[1]!, "base64").toString())
  );
  const entry = map.findEntry(generated, lines[generated]!.indexOf(marker));
  return "originalLine" in entry ? entry.originalLine + 1 : undefined;
}

describe("createPomCompiler", () => {
  it("compiles a Page Object Model to TypeScript that registers it, and names the files it read", () => {
    const fileName = fixture("twoPagesPom");
    const compiled = createPomCompiler({ tsconfigPath }).compile(
      fileName,
      source(fileName),
      { emit: "ts" }
    );

    expect(compiled?.code).toContain(
      "import { registerCompiledPom } from '@ayme-dev/ayme/internal';"
    );
    expect(compiled?.code).toMatch(/registerCompiledPom\(\w+, \{/);
    expect(compiled?.dependencies).toContain(fileName);
  });

  it("compiles to JavaScript when asked", () => {
    const fileName = fixture("twoPagesPom");
    const compiled = createPomCompiler({ tsconfigPath }).compile(
      fileName,
      source(fileName),
      { emit: "js" }
    );

    expect(compiled?.code).toContain("registerCompiledPom(");
    expect(compiled?.code).not.toMatch(/:\s*Locator\b/);
    expect(compiled?.code).not.toMatch(/^\s*@ayme/m);
  });

  it("imports no name used only as a type, though not marked as one, and keeps an import for its side effects", () => {
    const fileName = fixture("listPagePom");
    const text = [
      'import "./polyfill";',
      source(fileName)
        .replace("import type { Locator, Page }", "import { Locator, Page }")
        .replace("{ fieldLabel, listName }", "{ fieldLabel, Label, listName }"),
      "export const labelled = (label: Label) => label;",
    ].join("\n");

    const { code } = createPomCompiler({ tsconfigPath }).compile(
      fileName,
      text,
      { emit: "js" }
    )!;

    expect(code.split("\n").filter((line) => /^import\b/.test(line))).toEqual([
      'import { registerCompiledPom } from "@ayme-dev/ayme/internal";',
      'import "./polyfill";',
      'import { ayme } from "@ayme-dev/ayme";',
      'import { fieldLabel, listName } from "./listPagePomLabels";',
    ]);
  });

  describe("the JavaScript it emits maps a throw back to the line it is written on", () => {
    const THROW = "throw new";
    const lineOfThrow = (fileName: string) =>
      source(fileName)
        .split("\n")
        .findIndex((line) => line.includes(THROW)) + 1;

    it.each([
      { name: "throwingPresent/page", skipIndexFiles: false },
      { name: "throwingPresent/base", skipIndexFiles: false },
      { name: "throwingPresent/page", skipIndexFiles: true },
    ])(
      "in $name, whose own and imported lines the compiler shifts, with skipIndexFiles $skipIndexFiles",
      ({ name, skipIndexFiles }) => {
        const fileName = fixture(name);
        const compiled = createPomCompiler({ tsconfigPath }).compile(
          fileName,
          source(fileName),
          { emit: "js", skipIndexFiles }
        );

        expect(mappedLine(compiled!.code, THROW)).toBe(lineOfThrow(fileName));
      }
    );
  });

  describe("the JavaScript it emits", () => {
    const compile = (name: string, suffix = "") => {
      const fileName = fixture(name);
      return createPomCompiler({ tsconfigPath }).compile(
        fileName,
        source(fileName) + suffix,
        { emit: "js" }
      )!.code;
    };

    it("imports what registers the classes, and registers each class at the end", () => {
      const code = compile("throwingPresent/page");

      expect(code).toContain(
        'import { registerCompiledPom } from "@ayme-dev/ayme/internal";\n'
      );
      expect(code).toMatch(
        /\nregisterCompiledPom\(LoginPage, \{"className":"LoginPage",.*\}\);\n\/\/# sourceMappingURL=/
      );
    });

    it("leaves a byte order mark inside the source alone", () => {
      const code = compile(
        "throwingPresent/page",
        '\nexport const mark = "\uFEFF";\n'
      );

      expect(code).toMatch(/mark = "(\uFEFF|\\uFEFF)"/);
    });

    it("keeps a byte order mark in the TypeScript it emits, which is the source's text", () => {
      const fileName = fixture("throwingPresent/page");
      const compiled = createPomCompiler({ tsconfigPath }).compile(
        fileName,
        "\uFEFF" + source(fileName),
        { emit: "ts" }
      );

      expect(compiled!.code).toContain("\uFEFF");
    });
  });

  describe("an import through an index file", () => {
    const page = fixture("indexFiles/written");
    afterEach(() => fs.rmSync(page, { force: true }));

    /** The imports of project files in the JavaScript of a page that starts
     * with `imports` and uses each of `used`. */
    const importsOf = (
      imports: string,
      used: readonly string[],
      skipIndexFiles?: boolean
    ) => {
      const text = `import { ayme } from "@ayme-dev/ayme";\n${imports}\n\n@ayme\nexport class IndexPage {}\nexport const used = [${used.join(", ")}];\n`;
      fs.writeFileSync(page, text);
      const { code } = createPomCompiler({ tsconfigPath }).compile(page, text, {
        emit: "js",
        skipIndexFiles,
      })!;
      return code.split("\n").filter((line) => /^import .*"\.\//.test(line));
    };

    it("stays as written, whatever else is behind the index", () => {
      const written = 'import { Header } from "./index";';

      expect(importsOf(written, ["Header"])).toEqual([written]);
    });

    it("names, with skipIndexFiles, the file that declares each name and the export it has there", () => {
      expect(
        importsOf(
          'import {\n  Button,\n  Header,\n  Row as Item,\n  firstRow,\n} from ".";',
          ["Button", "Header", "Item", "firstRow"],
          true
        )
      ).toEqual([
        'import { Button as Button } from "./SubmitButton.ts";',
        'import { default as Header } from "./Header.ts";',
        'import { Row as Item, firstRow as firstRow } from "./table/rows.ts";',
      ]);
    });

    it("leaves out, with skipIndexFiles, a type and a class used only as one, marked or not", () => {
      expect(
        importsOf(
          'import { Header, Row, RowData, type Button } from "./index";\nexport const read = (row: Row, data: RowData, button: Button) => [row, data, button];',
          ["Header"],
          true
        )
      ).toEqual(['import { default as Header } from "./Header.ts";']);
    });

    it.each([
      [
        "a name of it is a package's",
        'import { Header, expect } from "./index";',
        ["Header", "expect"],
      ],
      [
        "a name of it stands for a whole file",
        'import { Header, allRows } from "./index";',
        ["Header", "allRows"],
      ],
      [
        "a name of it does not exist",
        'import { Header, Gone } from "./index";',
        ["Header", "Gone"],
      ],
      [
        "it takes a default export too",
        'import index, { Header } from "./index";',
        ["index", "Header"],
      ],
      ["it takes the whole index", 'import * as all from "./index";', ["all"]],
      ["it is for side effects", 'import "./index";', []],
    ])("stays as written with skipIndexFiles when %s", (_, written, used) => {
      expect(importsOf(written, used, true)).toEqual([written]);
    });
  });

  it("locates an unsupported parameter where it is declared in the source", () => {
    const fileName = fixture("unsupportedShapes/callablePom");
    expect(
      diagnosticsOf(() =>
        createPomCompiler({ tsconfigPath }).compile(
          fileName,
          source(fileName),
          { emit: "js" }
        )
      )
    ).toEqual([
      {
        text: `Unsupported Page Object Tool input type for CallablePom.run(callback): () => void. Compiled with ${tsconfigPath}.`,
        file: fileName,
        ...positionOf(fileName, "callback:"),
      },
    ]);
  });

  it("locates an unsupported parameter of an imported Child in the Child's file", () => {
    const page = fixture("importedUnsupportedChild/page");
    const child = fixture("importedUnsupportedChild/child");
    expect(
      diagnosticsOf(() =>
        createPomCompiler({ tsconfigPath }).compile(page, source(page), {
          emit: "js",
        })
      )
    ).toEqual([
      {
        text: `Unsupported Page Object Tool input type for Scheduler.schedule(at): Date. Compiled with ${tsconfigPath}.`,
        file: child,
        ...positionOf(child, "at: Date"),
      },
    ]);
  });

  it("locates a syntax error where it is in the source, not in the compiled module", () => {
    const fileName = fixture("twoPagesPom");
    const broken = source(fileName).replace(
      "return new ResultsPage();",
      "return new ResultsPage(;"
    );

    const thrown = diagnosticsOf(() =>
      createPomCompiler({ tsconfigPath }).compile(fileName, broken, {
        emit: "js",
      })
    );

    expect(thrown).toEqual([
      {
        text: "')' expected.",
        file: fileName,
        line: 16,
        column: 28,
        lineText: "    return new ResultsPage(;",
      },
    ]);
  });

  it("compiles with the tsconfig it is given, not the one it would find", () => {
    const missing = path.join(path.dirname(tsconfigPath), "missing.json");
    const fileName = fixture("twoPagesPom");
    expect(
      diagnosticsOf(() =>
        createPomCompiler({ tsconfigPath: missing }).compile(
          fileName,
          source(fileName),
          { emit: "ts" }
        )
      )
    ).toEqual([
      {
        text: expect.stringMatching(
          /^Could not read TypeScript project configuration: /
        ),
        file: missing,
      },
    ]);
  });

  it("leaves a module that declares no Page Object Model alone", () => {
    const compiler = createPomCompiler();
    const compile = () =>
      compiler.compile("/project/src/page.ts", "export const page = 1;\n", {
        emit: "js",
        onDependencies: () => {},
      });

    expect([compile(), compile()]).toEqual([null, null]);
  });

  it("transpiles any module to JavaScript", () => {
    expect(
      createPomCompiler().transpile(
        "/project/src/page.ts",
        "export const page: number = 1;\n"
      )
    ).toBe("export const page = 1;\n");
  });

  describe("initializes class fields as the project's tsconfig says", () => {
    let project: string;
    beforeEach(() => {
      // Inside the fixtures, so `@ayme-dev/ayme` resolves as in a project.
      project = fs.mkdtempSync(
        fileURLToPath(new URL("./fixtures/fields-", import.meta.url))
      );
    });
    afterEach(() => fs.rmSync(project, { recursive: true, force: true }));

    /** What a field gets that reads a constructor parameter property, which
     * a field the class defines is too early for. */
    async function fieldOf(
      compilerOptions: object,
      { base, model }: { base?: object; model: boolean }
    ) {
      const write = (name: string, config: object) =>
        fs.writeFileSync(path.join(project, name), JSON.stringify(config));
      if (base) write("base.json", { compilerOptions: base });
      write("tsconfig.json", {
        ...(base && { extends: "./base.json" }),
        compilerOptions: { skipLibCheck: true, ...compilerOptions },
      });
      const fileName = path.join(project, "page.ts");
      const code = `${model ? 'import { ayme } from "@ayme-dev/ayme";\n@ayme\n' : ""}export class Page {
  readonly title = this.page;
  constructor(private readonly page: string) {}
}\n`;
      fs.writeFileSync(fileName, code);
      const compiler = createPomCompiler();
      const js = model
        ? compiler.compile(fileName, code, { emit: "js" })!.code
        : compiler.transpile(fileName, code);
      const loaded = `const ayme = (type) => type, registerCompiledPom = () => {};\n${js.replace(/^import .*$/gm, "")}`;
      // The module under test is the compiler's output, so no literal names it.
      // eslint-disable-next-line no-restricted-syntax
      const { Page } = (await import(
        `data:text/javascript,${encodeURIComponent(loaded)}`
      )) as { Page: new (page: string) => { title?: string } };
      return new Page("the page").title;
    }

    it.each([
      ["a target older than ES2022", { target: "ES2020" }],
      [
        "useDefineForClassFields off",
        { target: "ES2022", useDefineForClassFields: false },
      ],
      ["either in the tsconfig it extends", {}, { target: "ES2020" }],
    ])(
      "in the constructor with %s",
      async (_, compilerOptions, base?: object) => {
        for (const model of [true, false])
          expect(
            await fieldOf(compilerOptions, { base, model }),
            model ? "a Page Object Model" : "a plain module"
          ).toBe("the page");
      }
    );

    it.each([
      ["target ES2022", { target: "ES2022" }],
      ["a newer target", { target: "ESNext" }],
      ["no target", {}],
      [
        "useDefineForClassFields on",
        { target: "ES2020", useDefineForClassFields: true },
      ],
    ])("before the constructor with %s", async (_, compilerOptions) => {
      for (const model of [true, false])
        expect(
          await fieldOf(compilerOptions, { model }),
          model ? "a Page Object Model" : "a plain module"
        ).toBeUndefined();
    });
  });

  it("derives a file's manifests", () => {
    const manifests = createPomCompiler({ tsconfigPath }).derivePomManifests(
      fixture("twoPagesPom")
    );

    expect(manifests.map((manifest) => manifest.className)).toContain(
      "SearchPage"
    );
  });

  describe("across edits", () => {
    let project: string | undefined;
    afterEach(() => {
      if (project) fs.rmSync(project, { recursive: true, force: true });
      project = undefined;
    });

    // Inside the fixtures, so `@ayme-dev/ayme` resolves as in a project.
    function writeProject(action: string) {
      project ??= fs.mkdtempSync(
        fileURLToPath(new URL("./fixtures/edits-", import.meta.url))
      );
      fs.writeFileSync(
        path.join(project, "base.ts"),
        `import { ayme } from "@ayme-dev/ayme";\n\n@ayme\nexport class Base {\n  @ayme.action\n  async ${action}(): Promise<void> {}\n}\n`
      );
      const page = path.join(project, "page.ts");
      fs.writeFileSync(
        page,
        'import { ayme } from "@ayme-dev/ayme";\nimport { Base } from "./base";\n\n@ayme\nexport class Page extends Base {}\n'
      );
      return page;
    }

    it("reads an edited dependency only after invalidate", () => {
      const page = writeProject("save");
      const compiler = createPomCompiler({ tsconfigPath });
      const compile = () =>
        compiler.compile(page, source(page), { emit: "ts" })?.code;
      expect(compile()).toContain('"toolName":"Page.save"');

      writeProject("publish");
      expect(compile()).toContain('"toolName":"Page.save"');

      compiler.invalidate();
      expect(compile()).toContain('"toolName":"Page.publish"');
    });

    it("tells the files a module reads each time, and looks for them only after invalidate", () => {
      const page = writeProject("save");
      const compiler = createPomCompiler({ tsconfigPath });
      const read = () => {
        let told: readonly string[] = [];
        const compiled = compiler.compile(page, source(page), {
          emit: "js",
          onDependencies: (files) => (told = files),
        });
        expect(told).toEqual(compiled!.dependencies);
        return told.filter((file) => file.startsWith(path.dirname(page)));
      };
      const base = path.join(path.dirname(page), "base.ts");
      const extra = path.join(path.dirname(page), "extra.ts");
      expect(read()).toEqual([base, page]);

      fs.writeFileSync(extra, "export {};\n");
      fs.appendFileSync(base, 'import "./extra";\n');
      expect(read()).toEqual([base, page]);

      compiler.invalidate();
      expect(read()).toEqual([base, extra, page]);
    });

    it("compiles an edited module as it now is", () => {
      const page = writeProject("save");
      const compiler = createPomCompiler({ tsconfigPath });
      const compile = (text: string) =>
        compiler.compile(page, text, { emit: "ts" })?.code;
      compile(source(page));

      expect(compile(`${source(page)}export const edited = 1;\n`)).toContain(
        "edited"
      );
    });
  });
});
