import type { PomManifest } from "../shared";
import type { Replacement } from "./rewritePomImports";
import { ts, type TypeScript } from "./typescriptApi";

/** The module a compiled Page Object Model registers itself with. */
export const REGISTRATION_MODULE = "@ayme-dev/ayme/internal";

/** Gives `node` and everything under it no position, so it is not mapped to
 * the file it was never written in. */
function detach(node: TypeScript.Node): void {
  ts.setTextRange(node, { pos: -1, end: -1 });
  ts.forEachChild(node, detach);
}

/** The statements of `text`, standing in the source map for `original`. */
function standingIn(
  text: string,
  original: TypeScript.Statement,
  file: TypeScript.SourceFile
): TypeScript.Statement[] {
  const range = { pos: original.getStart(file), end: original.end };
  // With parents, which TypeScript needs to record the node's emit data.
  return ts
    .createSourceFile("rewritten.ts", text, ts.ScriptTarget.Latest, true)
    .statements.map((statement) => {
      detach(statement);
      ts.setSourceMapRange(statement, range);
      ts.setEmitFlags(statement, ts.EmitFlags.NoNestedSourceMaps);
      return statement;
    });
}

function registrationImport(): TypeScript.Statement {
  const { factory } = ts;
  return factory.createImportDeclaration(
    undefined,
    factory.createImportClause(
      false,
      undefined,
      factory.createNamedImports([
        factory.createImportSpecifier(
          false,
          undefined,
          factory.createIdentifier("registerCompiledPom")
        ),
      ])
    ),
    factory.createStringLiteral(REGISTRATION_MODULE)
  );
}

/** A call that registers `manifest`'s class. The manifest is JSON, which is
 * JavaScript already, so it is printed as it is. */
function registration(manifest: PomManifest): TypeScript.Statement {
  return ts.factory.createExpressionStatement(
    ts.factory.createIdentifier(
      `registerCompiledPom(${manifest.className}, ${JSON.stringify(manifest)})`
    )
  );
}

/**
 * A transformer that makes a Page Object Model module register its classes,
 * as the compiler's TypeScript output does: it imports `registerCompiledPom`,
 * replaces each import in `replacements` with the text given, and calls
 * `registerCompiledPom` for each of `manifests` at the end. What it adds has
 * no position of its own, so TypeScript maps every other line to the file as
 * written.
 */
export function registerPomModule(
  manifests: readonly PomManifest[],
  replacements: readonly Replacement[]
): TypeScript.TransformerFactory<TypeScript.SourceFile> {
  return () => (file) => {
    const statements = file.statements.flatMap((statement) => {
      const replacement = replacements.find(
        ({ start, end }) =>
          start === statement.getStart(file) && end === statement.end
      );
      return replacement
        ? standingIn(replacement.text, statement, file)
        : [statement];
    });
    return ts.factory.updateSourceFile(file, [
      registrationImport(),
      ...statements,
      ...manifests.map(registration),
    ]);
  };
}
