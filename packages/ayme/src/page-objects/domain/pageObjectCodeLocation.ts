// The file and line of the user's code that threw, which a Session's
// failure line ends with. Node maps a stack's frames to the source only in a
// Session, so a stack that holds no frame in the project's folder, such as a
// browser's, gives none: the browser console maps its own.

function withSlashes(path: string): string {
  return path.replaceAll("\\", "/");
}

/** The file and line a frame of a stack names, whether it is
 * "at fn (file:line:col)" or "at file:line:col". */
function frameOf(line: string): { file: string; row: string } | undefined {
  // The function's lazy match ends at the first " (", so a path with a
  // parenthesis in it stays whole, and the greedy path ends at the last
  // line and column.
  const match = /^\s*at (?:.*? \()?(.+):(\d+):\d+/.exec(line);
  return match && { file: withSlashes(match[1]!), row: match[2]! };
}

/**
 * The first frame of `stack` in the source of the project in `projectDir`,
 * as `path/relative/to/it.ts:line`; undefined when no frame is. A file in
 * a `node_modules` folder is installed code, whichever folder holds it.
 */
export function codeLocation(
  stack: string | undefined,
  projectDir: string
): string | undefined {
  if (stack === undefined) return undefined;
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
