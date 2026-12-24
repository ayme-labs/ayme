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
  const { factory, SymbolFlags } = ts;
  const checker = program.getTypeChecker();
  const imported = checker.getSymbolsInScope(
    program.getSourceFile(fileName)!,
    SymbolFlags.Alias
  );
  const declared = (symbol: TypeScript.Symbol) =>
    symbol.flags & SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;

  /** The project's file that declares the import `name`, and the export it
   * has there. */
  const ownExport = (name: string) => {
    // The module also imports what registers it, which its file does not.
    const symbol = imported.find((symbol) => symbol.name === name);
    const target = symbol && declared(symbol);
    const file = target?.valueDeclaration?.getSourceFile();
    if (
      !file ||
      file.isDeclarationFile ||
      program.isSourceFileFromExternalLibrary(file)
    )
      return undefined;
    const exported = checker
      .getExportsOfModule(checker.getSymbolAtLocation(file)!)
      .find((symbol) => declared(symbol) === target);
    return exported && { file: file.fileName, name: exported.name };
  };

  const importsOf = (statement: TypeScript.Statement) => {
    const clause = ts.isImportDeclaration(statement) && statement.importClause;
    const names = clause && !clause.name && clause.namedBindings;
    if (!names || !ts.isNamedImports(names)) return [statement];

    const byFile = new Map<string, TypeScript.ImportSpecifier[]>();
    for (const { name } of names.elements) {
      const own = ownExport(name.text);
      if (!own) return [statement];
      byFile.set(own.file, [
        ...(byFile.get(own.file) ?? []),
        factory.createImportSpecifier(
          false,
          factory.createIdentifier(own.name),
          name
        ),
      ]);
    }
    return [...byFile].map(([file, elements]) =>
      factory.createImportDeclaration(
        undefined,
        factory.createImportClause(
          false,
          undefined,
          factory.createNamedImports(elements)
        ),
        factory.createStringLiteral(
          `./${path.relative(path.dirname(fileName), file).split(path.sep).join("/")}`
        )
      )
    );
  };

  return () => (file) =>
    factory.updateSourceFile(file, file.statements.flatMap(importsOf));
}
