// The plain rules of building a project's Page Objects for Node: what the
// entry must export, and how a failed build is told. The build itself is in
// nodeBuild.ts.
import { join } from "node:path";
import { Effect } from "effect";
import type { Metafile, PartialMessage } from "esbuild";

import { SessionStartError } from "../../session/domain";

/**
 * One reason a module did not compile, as the project's Page Object
 * compiler states it: the file at fault and the 1-based line and column in
 * it as written, with that line's text, where it knows them.
 */
export type PomDiagnostic =
  | { readonly text: string; readonly file?: undefined }
  | { readonly text: string; readonly file: string; readonly line?: undefined }
  | {
      readonly text: string;
      readonly file: string;
      readonly line: number;
      /** Counted in UTF-16 code units of `lineText`. */
      readonly column: number;
      /** The line as written, without its line break. */
      readonly lineText: string;
    };

/**
 * The compiler's diagnostics for the module `compiled` as esbuild's errors,
 * so the build tells them with its own. One without a file is at
 * `compiled`: esbuild would put it at the import of that module.
 */
export function compileErrors(
  diagnostics: readonly PomDiagnostic[],
  compiled: string
): PartialMessage[] {
  return diagnostics.map((diagnostic) => {
    const { text } = diagnostic;
    if (diagnostic.file === undefined)
      return { text, location: { file: compiled } };
    if (diagnostic.line === undefined)
      return { text, location: { file: diagnostic.file } };
    const { file, line, column, lineText } = diagnostic;
    return {
      text,
      location: {
        file,
        line,
        // TypeScript counts the column from 1 in UTF-16 code units; esbuild
        // counts it from 0 in UTF-8 bytes.
        column: Buffer.byteLength(lineText.slice(0, column - 1)),
        // esbuild draws its code frame from this line, which it has not
        // loaded.
        lineText,
      },
    };
  });
}

/** Why the Session did not start: the Page Objects of `entry` did not
 * build, with the build's messages, as esbuild formats them, and the first
 * of its `errors` on one line, where it says where it is. */
export const buildFailed = (
  entry: string,
  messages: readonly string[],
  [first]: readonly PartialMessage[] = []
): SessionStartError =>
  new SessionStartError(
    `The Page Objects of ${entry} did not build:\n${messages
      .map((message) => message.trimEnd())
      .join("\n")}`,
    first?.text === undefined ? undefined : `${placeOf(first)}${first.text}`
  );

/** Where `message` is, as an editor names a place, followed by ": ": its
 * file, line and column, each counted from 1, and as much of them as
 * esbuild knows. esbuild counts a column from 0 in the UTF-8 bytes of the
 * line, so it is known only with the line's text. */
const placeOf = ({ location }: PartialMessage) => {
  if (!location?.file) return "";
  const { file, line, column, lineText } = location;
  const known = line ? [file, line] : [file];
  if (line && column !== undefined && lineText !== undefined)
    known.push(Buffer.from(lineText).subarray(0, column).toString().length + 1);
  return `${known.join(":")}: `;
};

/** The circle of imports `file` is in while it loads: from the first file that
 * waits for it and is behind its imports, on to `file` as that file reached it,
 * and back to one of them. So it names every waiting file that `file` can take
 * a class from. None when no waiting file is behind its imports, or no import
 * statement leads to it.
 *
 * Files load as their import statements lead to them from the entry, each
 * once those it imports have loaded, so the files on the way to `file` are
 * those that wait for it. */
const importCircle = (
  file: string,
  { inputs, outputs }: Metafile
): readonly string[] | undefined => {
  // An `import()` loads its file later.
  const importsOf = (name: string) =>
    inputs[name]?.imports
      .filter(({ kind }) => kind === "import-statement")
      .map(({ path }) => path) ?? [];

  const reached = new Set<string>();
  const wayTo = (from: string): readonly string[] | undefined => {
    if (from === file) return [file];
    reached.add(from);
    for (const next of importsOf(from)) {
      const way = reached.has(next) ? undefined : wayTo(next);
      if (way) return [from, ...way];
    }
    return undefined;
  };
  const entry = Object.values(outputs).find(({ entryPoint }) => entryPoint);
  const waiting = wayTo(entry!.entryPoint!)?.slice(0, -1);
  if (!waiting) return undefined;

  // Widens as it is walked: the shortest path from `file` to each file.
  const paths = new Map<string, readonly string[]>([[file, [file]]]);
  for (const [name, path] of paths)
    for (const next of importsOf(name))
      if (!paths.has(next)) paths.set(next, [...path, next]);
  const first = waiting.findIndex((name) => paths.has(name));
  if (first === -1) return undefined;
  const back = paths.get(waiting[first]!)!.slice(1);
  const closes = back.findIndex((name) => waiting.includes(name));
  return [...waiting.slice(first), file, ...back.slice(0, closes + 1)];
};

/** What to add to `cause`, which the built module threw as it loaded, when it
 * is a class that extends `undefined` in a file in a circle of imports: the
 * files of the circle, from `projectDir`, and how to break it. Whether the
 * class it extends is in one of them is for the reader to see, since it may
 * be undefined for another reason. Nothing where Node does not map stacks to
 * the source, as it does in a Session's process. */
export const circleAdvice = (
  cause: unknown,
  metafile: Metafile,
  projectDir: string
): string => {
  if (
    !(cause instanceof Error) ||
    !cause.message.startsWith("Class extends value undefined")
  )
    return "";
  const threw = / at .+/.exec(String(cause.stack))?.[0];
  const file = Object.keys(metafile.inputs).find((name) =>
    threw?.includes(`${join(projectDir, name)}:`)
  );
  const circle = file && importCircle(file, metafile);
  if (!circle) return "";
  return `. ${file} is in a circle of imports: ${circle.join(" → ")}. If the class it extends comes from another file of the circle, that file had not loaded yet. Then break the circle: import a class from its own file instead of an index file, a type with "import type", and a class only a method uses inside that method, with "await import(…)".`;
};

/** The Page Object classes the built `entry` lists as its default
 * export. Two different classes of one name are refused here, since the
 * registry tells classes apart by name and would leave one of them out. */
export const pageObjectClasses = (
  module: { readonly default?: unknown },
  entry: string
): Effect.Effect<readonly unknown[], SessionStartError> => {
  const listed = module.default;
  if (
    !Array.isArray(listed) ||
    !listed.every((item) => typeof item === "function")
  )
    return Effect.fail(
      new SessionStartError(
        `The default export of ${entry} is not an array of Page Object classes. List the project's Page Object classes in it: export default [Basket, Checkout];`
      )
    );
  const byName = new Map<string, unknown>();
  for (const model of listed as readonly { readonly name: string }[]) {
    const named = byName.get(model.name);
    if (named !== undefined && named !== model)
      return Effect.fail(
        new SessionStartError(
          `The default export of ${entry} lists two different classes named ${model.name}. ayme tells Page Object classes apart by name: rename one of them.`
        )
      );
    byName.set(model.name, model);
  }
  return Effect.succeed(listed);
};
