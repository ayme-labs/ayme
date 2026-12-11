// The `mappings` of a source map, whose source lines are renumbered: the
// compiler's JavaScript maps to the TypeScript it transpiled, and that text
// has lines of its own, so each is replaced by the line of the file as
// written (inlineSourceMap.ts). Base64 VLQ, as the source map spec has it.

const DIGITS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function decodeSegment(segment: string): number[] {
  const values: number[] = [];
  let value = 0;
  let shift = 0;
  for (const char of segment) {
    const digit = DIGITS.indexOf(char);
    value += (digit & 31) << shift;
    if (digit & 32) {
      shift += 5;
    } else {
      values.push(value & 1 ? -(value >> 1) : value >> 1);
      value = 0;
      shift = 0;
    }
  }
  return values;
}

function encodeValue(value: number): string {
  let rest = value < 0 ? (-value << 1) | 1 : value << 1;
  let encoded = "";
  do {
    const digit = rest & 31;
    rest >>>= 5;
    encoded += DIGITS[rest > 0 ? digit | 32 : digit];
  } while (rest > 0);
  return encoded;
}

/**
 * `mappings` with each source line `line` replaced by `originalLine(line)`,
 * both counted from 0. A segment that names no source stays as it is.
 */
export function remapSourceLines(
  mappings: string,
  originalLine: (line: number) => number
): string {
  // Every field but a generated column is relative to the segment before,
  // across lines.
  let line = 0;
  let remapped = 0;
  return mappings
    .split(";")
    .map((generatedLine) =>
      generatedLine
        .split(",")
        .map((segment) => {
          const values = decodeSegment(segment);
          if (values.length < 4) return segment;
          line += values[2]!;
          const next = originalLine(line);
          values[2] = next - remapped;
          remapped = next;
          return values.map(encodeValue).join("");
        })
        .join(",")
    )
    .join(";");
}
