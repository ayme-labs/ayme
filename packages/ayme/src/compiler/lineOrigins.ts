// Which line of the file as written each line of its text came from, once
// the compiler replaced parts of it: a source map reads from the lines of the
// text TypeScript transpiles, which the compiler changed first.

type Replacement = { start: number; end: number; text: string };

const newlines = (text: string) => text.split("\n").length - 1;

/**
 * For each line of `code` with `replacements` applied, counted from 0, the
 * line of `code` it came from. A line of a replacement is the line its
 * replaced text starts on.
 */
export function lineOriginsAfter(
  code: string,
  replacements: readonly Replacement[]
): number[] {
  const origins = [0];
  let original = 0;
  let at = 0;
  const unchanged = (text: string) => {
    for (let count = newlines(text); count > 0; count--)
      origins.push(++original);
  };
  for (const { start, end, text } of [...replacements].sort(
    (left, right) => left.start - right.start
  )) {
    unchanged(code.slice(at, start));
    for (let count = newlines(text); count > 0; count--) origins.push(original);
    original += newlines(code.slice(start, end));
    at = end;
  }
  unchanged(code.slice(at));
  return origins;
}
