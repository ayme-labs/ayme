import type { PomManifest } from "../shared";
import { ts, type TypeScript } from "./typescriptApi";

/** The module a compiled Page Object Model registers itself with. */
export const REGISTRATION_MODULE = "@ayme-dev/ayme/internal";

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
 * as the compiler's TypeScript output does: it imports `registerCompiledPom`
 * and calls it for each of `manifests` at the end. What it adds has no
 * position of its own, so TypeScript maps every other line to the file as
 * written.
 */
export function registerPomModule(
  manifests: readonly PomManifest[]
): TypeScript.TransformerFactory<TypeScript.SourceFile> {
  return () => (file) =>
    ts.factory.updateSourceFile(file, [
      registrationImport(),
      ...file.statements,
      ...manifests.map(registration),
    ]);
}
