import { ts } from "./typescriptApi";

import { remapSourceLines } from "./lineMappings";
import { PomCompileError, typeScriptDiagnostic } from "./pomCompileError";

/** TypeScript's own comment that points a module at its source map file. */
const MAP_COMMENT = /\/\/# sourceMappingURL=.*\s*$/;

/**
 * Transpiles a module to JavaScript with fixed settings, for callers that
 * must return JavaScript, such as a Session's build, through the compiler's
 * `compile` and `transpile`. A byte order
 * mark `code` starts with is left out, as TypeScript leaves it out of a file
 * it reads, so an error's line and column are those an editor shows.
 *
 * With `originalLine`, the module ends with an inline source map to
 * `fileName`: `code` is the compiler's own text, not the file as written, so
 * `originalLine` says which line of the file each of its lines came from
 * (counted from 0), and a stack frame then names the line of the source.
 */
export function transpilePomModule(
  code: string,
  fileName: string,
  originalLine?: (line: number) => number
) {
  const result = ts.transpileModule(code.replace(/^\uFEFF/, ""), {
    fileName,
    reportDiagnostics: true,
    compilerOptions: {
      ...(originalLine && { sourceMap: true }),
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      experimentalDecorators: true,
      useDefineForClassFields: true,
      verbatimModuleSyntax: true,
    },
  });
  const errors = result.diagnostics?.filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error
  );
  if (errors?.length)
    throw new PomCompileError(errors.map(typeScriptDiagnostic));

  if (!originalLine) return result.outputText;
  const map = JSON.parse(result.sourceMapText!) as { mappings: string };
  map.mappings = remapSourceLines(map.mappings, originalLine);
  const encoded = Buffer.from(JSON.stringify(map)).toString("base64");
  return `${result.outputText.replace(MAP_COMMENT, "")}//# sourceMappingURL=data:application/json;base64,${encoded}\n`;
}
