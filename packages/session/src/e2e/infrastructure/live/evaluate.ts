// A function of ayme's called in the page's own world over DevTools, with
// what crosses kept as Playwright keeps it: the in-page module tells
// `undefined` from `null` in lists, which JSON alone does not.

/** Written into the call, so it runs in the page and closes over nothing. */
const toWire = `(value) => JSON.stringify(value, (_, each) => each === undefined ? { __ayme: "undefined" } : each)`;

const isUndefined = (value: unknown): boolean =>
  (value as { __ayme?: unknown } | null)?.__ayme === "undefined";

/** `value`, plain data, as the source of a JavaScript literal. */
export function literal(value: unknown): string {
  if (value === undefined) return "undefined";
  if (Array.isArray(value)) return `[${value.map(literal).join(",")}]`;
  if (typeof value === "object" && value !== null)
    return `{${Object.entries(value)
      .map(([key, each]) => `${JSON.stringify(key)}:${literal(each)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

/** The expression that calls `fn` with `args`, each the source of an
 * expression, and answers as {@link fromWire} reads it. */
export const callSource = (fn: string, args: readonly string[]): string =>
  `(async () => (${toWire})(await (${fn})(${args.join(",")})))()`;

export function fromWire(answer: string | undefined): unknown {
  if (answer === undefined) return undefined;
  const plain = (value: unknown): unknown => {
    if (isUndefined(value)) return undefined;
    if (Array.isArray(value)) return value.map(plain);
    if (typeof value === "object" && value !== null)
      return Object.fromEntries(
        Object.entries(value).map(([key, each]) => [key, plain(each)])
      );
    return value;
  };
  return plain(JSON.parse(answer));
}
