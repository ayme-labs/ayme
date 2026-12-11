// The file and line of the user's code that threw, which a Session's
// failure line ends with. Node maps a stack's frames to the source only in a
// Session, so a stack that holds no frame in the project's folder, such as a
// browser's, gives none: the browser console maps its own.

function withSlashes(path: string): string {
  return path.replaceAll("\\", "/");
}

/** The file and line a frame of a stack names, whether it is
 * "at file:line:col" or "at fn (file:line:col)". */
function frameOf(line: string): { file: string; row: string } | undefined {
  // A frame of no function ends with its column, so it is told from a named
  // one, which ends with a parenthesis, before the parenthesis of a path can
  // be taken for the name's. The name's lazy match ends at the first " (",
  // and the greedy path at the last line and column.
  const match =
    /^\s*at (.+):(\d+):\d+$/.exec(line) ??
    /^\s*at .*? \((.+):(\d+):\d+\)$/.exec(line);
  return match ? { file: withSlashes(match[1]!), row: match[2]! } : undefined;
}

/**
 * The first frame of `stack` in the source of the project in `projectDir`,
 * as `path/relative/to/it.ts:line`; undefined when no frame is, and when
 * `stack` is no string or there is no `projectDir`. A file in
 * a `node_modules` folder is installed code, whichever folder holds it.
 */
export function codeLocation(
  stack: unknown,
  projectDir: string | undefined
): string | undefined {
  if (typeof stack !== "string" || projectDir === undefined) return undefined;
  const folder = `${withSlashes(projectDir).replace(/\/$/, "")}/`;
  for (const line of stack.split("\n")) {
    const frame = frameOf(line);
    if (!frame?.file.startsWith(folder)) continue;
    const relative = frame.file.slice(folder.length);
    if (!relative.split("/").includes("node_modules"))
      return `${relative}:${frame.row}`;
  }
  return undefined;
}
