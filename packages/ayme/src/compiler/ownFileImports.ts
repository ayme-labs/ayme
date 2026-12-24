import path from "node:path";

import { ts, type TypeScript } from "./typescriptApi";

/**
 * A transformer that turns each import of `fileName` through index files into
 * imports of the files that declare its names, so the module loads no index
 * file, and nothing else behind one. A name keeps the export its own file
 * gives it, such as `default`. An import stays as written when a name of it
 * is declared in a package, or in a file that does not export it.
 *
 * It runs on the JavaScript TypeScript emits, which has no import left of a
 * name used only as a type.
 */
export function ownFileImports(
  fileName: string,
  program: TypeScript.Program
): TypeScript.TransformerFactory<TypeScript.SourceFile> {
  const checker = program.getTypeChecker();
  const exportsOf = (file: TypeScript.SourceFile | undefined) => {
    const module = file && checker.getSymbolAtLocation(file);
    return module ? checker.getExportsOfModule(module) : [];
  };
  const declared = (symbol: TypeScript.Symbol) =>
    symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;

  const importsOf = (statement: TypeScript.Statement) => {
    const names =
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      !statement.importClause?.name &&
      statement.importClause?.namedBindings;
    if (!names || !ts.isNamedImports(names)) return [statement];

    const { resolvedModule } = ts.resolveModuleName(
      statement.moduleSpecifier.text,
      fileName,
      program.getCompilerOptions(),
      ts.sys
    );
    const imported = exportsOf(
      resolvedModule && program.getSourceFile(resolvedModule.resolvedFileName)
    );
    const byFile = new Map<string, TypeScript.ImportSpecifier[]>();
    for (const element of names.elements) {
      const name = (element.propertyName ?? element.name).text;
      const symbol = imported.find((symbol) => symbol.name === name);
      const target = symbol && declared(symbol);
      const file = target?.valueDeclaration?.getSourceFile();
      const exported = exportsOf(file).find(
        (symbol) => declared(symbol) === target
      );
      if (
        !file ||
        !exported ||
        file.isDeclarationFile ||
        program.isSourceFileFromExternalLibrary(file)
      )
        return [statement];
      const own = ts.factory.createImportSpecifier(
        false,
        ts.factory.createIdentifier(exported.name),
        element.name
      );
      byFile.set(file.fileName, [...(byFile.get(file.fileName) ?? []), own]);
    }
    return [...byFile].map(([file, elements]) =>
      ts.factory.createImportDeclaration(
        undefined,
        ts.factory.createImportClause(
          false,
          undefined,
          ts.factory.createNamedImports(elements)
        ),
        ts.factory.createStringLiteral(
          `./${path.relative(path.dirname(fileName), file).split(path.sep).join("/")}`
        )
      )
    );
  };

  return () => (file) =>
    ts.factory.updateSourceFile(file, file.statements.flatMap(importsOf));
}
