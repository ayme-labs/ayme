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

/** A built module: its code, and what esbuild tells of its files. */
export type BuiltModule = {
  readonly code: string;
  readonly metafile: Pick<Metafile, "inputs">;
};

/** The shortest circle of imports from `file` back to it, past the files
 * that `loaded` before it. */
const importCircle = (
  file: string,
  inputs: Metafile["inputs"],
  loaded: readonly string[]
): readonly string[] | undefined => {
  const seen = new Set(loaded);
  const paths = [[file]];
  for (const path of paths)
    for (const { path: next, kind } of inputs[path.at(-1)!]?.imports ?? []) {
      // An `import()` loads its file later.
      if (kind === "dynamic-import") continue;
      if (next === file) return [...path, file];
      if (seen.has(next)) continue;
      seen.add(next);
      paths.push([...path, next]);
    }
  return undefined;
};

/** What to add to `cause`, which the built module threw as it loaded, when a
 * class in a circle of imports loaded before the class it extends: the files
 * of the circle, from `projectDir`, and how to break it. Nothing where Node
 * does not map stacks to the source, as it does in a Session's process. */
export const circleAdvice = (
  cause: unknown,
  { code, metafile: { inputs } }: BuiltModule,
  projectDir: string
): string => {
  if (
    !(cause instanceof Error) ||
    !cause.message.startsWith("Class extends value undefined")
  )
    return "";
  const files = Object.keys(inputs);
  const [, threw = ""] = cause.stack?.split(/^\s+at /m) ?? [];
  const file = files.find((name) =>
    threw.includes(`${join(projectDir, name)}:`)
  );
  if (file === undefined) return "";
  // esbuild writes each file's name above its code, in the order they load.
  // It writes the name above the file's imports of packages too, which it puts
  // before all code and ends with an empty line. An index file has no code, so
  // it is never among those loaded before.
  const order = [
    ...code.matchAll(/^\/\/ (.+)\n(?:import .*\n)*(?!import |\n)/gm),
  ].map(([, name]) => name!);
  const loaded = order.slice(0, order.indexOf(file));
  const circle = importCircle(file, inputs, loaded);
  if (!circle) return "";
  return `. ${file} loaded before the class it extends, because these files import each other: ${circle.join(" → ")}. Break the circle: import a class from its own file instead of an index file, a type with "import type", and a class only a method uses inside that method, with "await import(…)".`;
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
