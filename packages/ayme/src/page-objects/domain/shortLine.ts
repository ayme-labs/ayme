// How long a line of the Page Object Tree may be, and the cuts that keep it so.

/** The longest line the tree and a change of it show. */
export const MAX_LINE_LENGTH = 200;

// Whole characters as a reader sees them: a cut inside an emoji, which is
// several code units and often several code points, would print as `�`.
const characters = new Intl.Segmenter();

/** The whole characters in the first `length` code units of `text`. */
export function start(text: string, length: number): string {
  return text.slice(0, characters.segment(text).containing(length)!.index);
}

/** The whole characters in the last `length` code units of `text`. */
export function end(text: string, length: number): string {
  const from = text.length - length;
  const { index, segment } = characters.segment(text).containing(from)!;
  return text.slice(index === from ? from : index + segment.length);
}

/** `line` cut to {@link MAX_LINE_LENGTH}, with `…` for its end when it was longer. */
export function shortLine(line: string): string {
  return line.length <= MAX_LINE_LENGTH
    ? line
    : `${start(line, MAX_LINE_LENGTH - 1)}…`;
}
