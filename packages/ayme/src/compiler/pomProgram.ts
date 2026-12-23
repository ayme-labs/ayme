import path from "node:path";

import { ts, type TypeScript } from "./typescriptApi";

import { PomCompileError, typeScriptDiagnostic } from "./pomCompileError";

export type PomProjectOptions = {
  tsconfigPath?: string;
};

/** The TypeScript project a Page Object Model module compiles with. */
export function pomProjectConfig(
  fileName: string,
  options: PomProjectOptions = {}
) {
  return projectConfigFor(path.resolve(fileName), options);
}

export function createPomProgram(
  fileName: string,
  options: PomProjectOptions = {},
  config = pomProjectConfig(fileName, options)
) {
  return ts.createProgram({
    rootNames: [...new Set([...config.fileNames, path.resolve(fileName)])],
    options: {
      ...config.options,
      noEmit: true,
    },
  });
}

export function pomProgramDependencies(
  fileName: string,
  options: PomProjectOptions = {}
) {
  const absoluteFileName = path.resolve(fileName);
  const dependencies = new Set<string>();
  const report = (dependency: string) =>
    dependencies.add(path.resolve(dependency));
  const config = projectConfigFor(absoluteFileName, options, report);

  for (const projectFile of config.fileNames) report(projectFile);
  walkImportedModules(absoluteFileName, config.options, report);
  return [...dependencies].sort();
}

/**
 * Whether source text carries the Page Object decorator `@ayme`. The
 * `@ayme-dev/...` import specifiers do not count.
 */
export function carriesPomMarker(source: string) {
  return /@ayme\b(?!-)/.test(source);
}

/**
 * Whether a module's transitive local imports include one that carries a Page
 * Object decorator. It walks imports as `pomProgramDependencies` does, without
 * adding the project's root files. Without a tsconfig, imports resolve with
 * TypeScript's defaults; an unreadable tsconfig throws, as the Program build
 * for the same file would.
 */
export function importsPomModule(
  fileName: string,
  options: PomProjectOptions = {}
) {
  const absoluteFileName = path.resolve(fileName);
  const compilerOptions = projectCompilerOptions(absoluteFileName, options);
  let found = false;
  walkImportedModules(absoluteFileName, compilerOptions, (_, source) => {
    found ||= source !== undefined && carriesPomMarker(source);
  });
  return found;
}

/** The compiler options of the module's project, none without a tsconfig. */
export function projectCompilerOptions(
  fileName: string,
  options: PomProjectOptions
): TypeScript.CompilerOptions {
  const absoluteFileName = path.resolve(fileName);
  return projectConfigPath(absoluteFileName, options)
    ? projectConfigFor(absoluteFileName, options).options
    : {};
}

/** Calls `onImport` once per transitive local import, with its text if readable. */
function walkImportedModules(
  fileName: string,
  compilerOptions: TypeScript.CompilerOptions,
  onImport: (fileName: string, source: string | undefined) => void,
  visited = new Set<string>()
) {
  const absoluteFileName = path.resolve(fileName);
  if (visited.has(absoluteFileName)) return;
  visited.add(absoluteFileName);

  const source = ts.sys.readFile(absoluteFileName);
  if (visited.size > 1) onImport(absoluteFileName, source);
  if (source === undefined) return;

  const importedFiles = ts.preProcessFile(source, true, true).importedFiles;
  for (const importedFile of importedFiles) {
    const resolved = ts.resolveModuleName(
      importedFile.fileName,
      absoluteFileName,
      compilerOptions,
      ts.sys
    ).resolvedModule;
    if (!resolved || resolved.isExternalLibraryImport) continue;

    walkImportedModules(
      resolved.resolvedFileName,
      compilerOptions,
      onImport,
      visited
    );
  }
}

function projectConfigPath(fileName: string, options: PomProjectOptions) {
  return options.tsconfigPath
    ? path.resolve(options.tsconfigPath)
    : ts.findConfigFile(
        path.dirname(fileName),
        ts.sys.fileExists,
        "tsconfig.json"
      );
}

function projectConfigFor(
  fileName: string,
  options: PomProjectOptions,
  onConfigFile?: (fileName: string) => void
): TypeScript.ParsedCommandLine {
  const configPath = projectConfigPath(fileName, options);
  if (!configPath)
    throw new PomCompileError([
      {
        text: "Could not find a tsconfig.json for this module.",
        file: fileName,
      },
    ]);

  let config = parseConfig(configPath, onConfigFile);
  if (config.fileNames.length === 0) {
    // A solution-style tsconfig (`"files": []` plus `references`, as
    // create-vite writes) has no compiler options of its own. Like `tsc -b`
    // and editors, compile with the referenced project that includes the POM.
    config =
      config.projectReferences
        ?.map((reference) =>
          parseConfig(ts.resolveProjectReferencePath(reference), onConfigFile)
        )
        .find((referenced) =>
          referenced.fileNames.some((name) => path.resolve(name) === fileName)
        ) ?? config;
  }

  const error = config.errors[0];
  if (error)
    throw configError(
      path.resolve(config.options.configFilePath as string),
      error
    );
  return config;
}

function parseConfig(
  configPath: string,
  onConfigFile?: (fileName: string) => void
) {
  onConfigFile?.(path.resolve(configPath));
  let text: string | undefined;
  // `readConfigFile` reports a file it cannot read and a JSON syntax error,
  // which parsing the source file below does not.
  const { error } = ts.readConfigFile(
    configPath,
    (fileName) => (text = ts.sys.readFile(fileName))
  );
  if (error) throw configError(configPath, error);
  // Parsed as a source file, an option's error is located in it, as `tsc` locates it.
  const configFile = ts.parseJsonText(configPath, text ?? "");

  const parseHost: TypeScript.ParseConfigHost = onConfigFile
    ? {
        ...ts.sys,
        readFile(fileName) {
          const contents = ts.sys.readFile(fileName);
          if (contents !== undefined) onConfigFile(path.resolve(fileName));
          return contents;
        },
      }
    : ts.sys;
  return ts.parseJsonSourceFileConfigFileContent(
    configFile,
    parseHost,
    path.dirname(configPath),
    undefined,
    configPath
  );
}

function configError(configPath: string, diagnostic: TypeScript.Diagnostic) {
  const located = typeScriptDiagnostic(diagnostic);
  return new PomCompileError([
    {
      ...(located.file === undefined ? { file: configPath } : located),
      text: `Could not read TypeScript project configuration: ${located.text}`,
    },
  ]);
}
