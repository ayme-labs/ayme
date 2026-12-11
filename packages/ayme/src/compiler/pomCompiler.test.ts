import fs from "node:fs";
import { SourceMap } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createPomCompiler } from "./index";
import {
  diagnosticsOf,
  positionOf,
} from "../../testing/compiler/pomCompileError.testSupport";

// Appended to what the transform generates, to fail its transpile alone.
const generated = vi.hoisted(() => ({ suffix: "" }));
// TypeScript's own failure, thrown when transpiling code with this marker.
const failsTranspile = "// TypeScript fails here.";
vi.mock("./transpilePomModule", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("./transpilePomModule")>();
  return {
    transpilePomModule: (
      code: string,
      fileName: string,
      ...rest: [originalLine?: (line: number) => number]
    ) => {
      if (code.includes(failsTranspile))
        throw new Error("Debug Failure. Output generation failed");
      return original.transpilePomModule(code, fileName, ...rest);
    },
  };
});
vi.mock("./transformPomModule", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("./transformPomModule")>();
  return {
    ...original,
    createPomTransform: (
      ...args: Parameters<typeof original.createPomTransform>
    ) => {
      const transform = original.createPomTransform(...args);
      return (...transformArgs: Parameters<typeof transform>) => {
        const transformed = transform(...transformArgs);
        return (
          transformed && {
            ...transformed,
            code: transformed.code + generated.suffix,
          }
        );
      };
    },
  };
});

// Each test builds TypeScript Programs, which run several times slower on CI
// while the browser suites and the packed-consumer test run beside them.
vi.setConfig({ testTimeout: 15_000 });

const fixture = (name: string) =>
  fileURLToPath(new URL(`./fixtures/${name}.ts`, import.meta.url));
const source = (fileName: string) => fs.readFileSync(fileName, "utf8");
const tsconfigPath = fileURLToPath(
  new URL("./fixtures/tsconfig.json", import.meta.url)
);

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

  describe("the JavaScript it emits maps a throw back to the line it is written on", () => {
    /** The 1-based line of the source that the first line of the compiled
     * JavaScript holding `marker` maps to, through its inline source map. */
    function mappedLine(code: string, marker: string): number | undefined {
      const lines = code.split("\n");
      const generated = lines.findIndex((line) => line.includes(marker));
      const inline =
        /\/\/# sourceMappingURL=data:application\/json;base64,(\S+)\s*$/.exec(
          code
        );
      if (generated < 0 || !inline) return undefined;
      const map = new SourceMap(
        JSON.parse(Buffer.from(inline[1]!, "base64").toString())
      );
      const entry = map.findEntry(generated, lines[generated]!.indexOf(marker));
      return "originalLine" in entry ? entry.originalLine + 1 : undefined;
    }

    const THROW = "throw new";
    const lineOfThrow = (fileName: string) =>
      source(fileName)
        .split("\n")
        .findIndex((line) => line.includes(THROW)) + 1;

    it.each(["throwingPresent/page", "throwingPresent/base"])(
      "in %s, whose own and imported lines the compiler shifts",
      (name) => {
        const fileName = fixture(name);
        const compiled = createPomCompiler({ tsconfigPath }).compile(
          fileName,
          source(fileName),
          { emit: "js" }
        );

        expect(mappedLine(compiled!.code, THROW)).toBe(lineOfThrow(fileName));
      }
    );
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

  it("names only the file of an error in code it generated", () => {
    const fileName = fixture("twoPagesPom");
    generated.suffix = "\nlet generated = ;\n";
    try {
      expect(
        diagnosticsOf(() =>
          createPomCompiler({ tsconfigPath }).compile(
            fileName,
            source(fileName),
            { emit: "js" }
          )
        )
      ).toEqual([{ text: "Expression expected.", file: fileName }]);
    } finally {
      generated.suffix = "";
    }
  });

  it("lets TypeScript's own failure on code it generated through as it is", () => {
    const fileName = fixture("twoPagesPom");
    generated.suffix = `\n${failsTranspile}\n`;
    try {
      expect(() =>
        createPomCompiler({ tsconfigPath }).compile(
          fileName,
          source(fileName),
          { emit: "js" }
        )
      ).toThrow(new Error("Debug Failure. Output generation failed"));
    } finally {
      generated.suffix = "";
    }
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

  it("hands each file's methods that are not tools to onSkipped", () => {
    const fileName = fixture("annotatedChildrenPom");
    const onSkipped = vi.fn();
    createPomCompiler({ tsconfigPath, onSkipped }).compile(
      fileName,
      source(fileName),
      { emit: "ts" }
    );

    expect(onSkipped).toHaveBeenCalledWith(fileName, expect.any(Array));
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
