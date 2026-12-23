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
      "throwingPresent/page",
      "throwingPresent/base",
      "throwingPresent/collapsedImport",
    ])("in %s, whose own and imported lines the compiler shifts", (name) => {
      const fileName = fixture(name);
      const compiled = createPomCompiler({ tsconfigPath }).compile(
        fileName,
        source(fileName),
        { emit: "js" }
      );

      expect(mappedLine(compiled!.code, THROW)).toBe(lineOfThrow(fileName));
    });
  });

  describe("the JavaScript it emits", () => {
    const compile = (name: string, prefix = "", suffix = "") => {
      const fileName = fixture(name);
      return createPomCompiler({ tsconfigPath }).compile(
        fileName,
        prefix + source(fileName) + suffix,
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

    it("maps an import it rewrote to the line the import starts on", () => {
      const fileName = fixture("throwingPresent/collapsedImport");
      const start =
        source(fileName)
          .split("\n")
          .findIndex((line) => line === "import {") + 1;

      expect(
        mappedLine(compile("throwingPresent/collapsedImport"), "./safe")
      ).toBe(start);
    });

    it("rewrites the imports of a source that starts with a byte order mark as it does without it", () => {
      const code = compile("throwingPresent/collapsedImport", "\uFEFF");

      expect(code).toContain('from "./safe"');
      expect(code).not.toContain("./barrel");
    });

    it("leaves a byte order mark inside the source alone", () => {
      const code = compile(
        "throwingPresent/collapsedImport",
        "",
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

  it("rewrites a multiline import of a barrel into one line of the module it names, which the lines after it must not follow", () => {
    const fileName = fixture("throwingPresent/collapsedImport");
    const compiled = createPomCompiler({ tsconfigPath }).compile(
      fileName,
      source(fileName),
      { emit: "js" }
    );

    expect(compiled!.code).toContain('from "./safe"');
    expect(compiled!.code).not.toContain("./barrel");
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
    expect(
      createPomCompiler().compile(
        "/project/src/page.ts",
        "export const page = 1;\n",
        { emit: "js" }
      )
    ).toBeNull();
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
  });
});
