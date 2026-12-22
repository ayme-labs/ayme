// What a Page Object of an e2e project is handed: e2e's own `screen`, and
// Locators that are e2e's own but also tell ayme's runtime which elements
// they match, as Playwright's do.

/** What an e2e Locator carries for e2e itself, which the runner reads off
 * it too: how it finds its elements, and the engine it finds them with. */
type Internals = {
  readonly expression: unknown;
  readonly context: {
    readonly engine: {
      readonly screen: string | undefined;
      operation(): unknown;
      readonly session: {
        locateNodes(
          expression: unknown,
          call: unknown
        ): Promise<readonly { readonly ref: object }[]>;
      };
    };
  };
};
const INTERNALS = Symbol.for("e2e.locatorInternals.v1");
const LOCATOR = Symbol.for("e2e.locator");

export const internalsOf = (value: unknown): Internals | undefined =>
  typeof value === "object" && value !== null
    ? (value as { [INTERNALS]?: Internals })[INTERNALS]
    : undefined;

const isLocator = (value: unknown): value is object =>
  typeof value === "object" &&
  value !== null &&
  LOCATOR in value &&
  internalsOf(value) !== undefined;

/** Evaluates `fn` with the elements of `nodes`, in document order. */
export type OnElements = (
  screen: string | undefined,
  nodes: readonly { readonly ref: object }[],
  fn: string,
  arg: unknown
) => Promise<unknown>;

/**
 * `screen` with every Locator it, or a Locator of it, hands out extended
 * with what ayme's runtime asks of a Playwright Locator and e2e's lacks:
 * `evaluateAll`, a `locator` that searches inside it, and a `toString` that
 * says how it was written. Everything else is e2e's.
 */
export function handedScreen<Screen extends object>(
  screen: Screen,
  onElements: OnElements
): Screen {
  const extended = (locator: object): object => {
    const { expression, context } = internalsOf(locator)!;
    const added: Record<string, unknown> = {
      async evaluateAll(fn: (...args: never[]) => unknown, arg?: unknown) {
        const { engine } = context;
        const nodes = await engine.session.locateNodes(
          expression,
          engine.operation()
        );
        return onElements(engine.screen, nodes, String(fn), arg);
      },
      locator: (selector: string) =>
        wrap(
          (
            screen as unknown as {
              locator(css: string, options: { within: object }): object;
            }
          ).locator(selector, { within: locator })
        ),
      // e2e keeps its own wording of a Locator to itself, on `label`.
      toString: () => String((locator as { label?: unknown }).label),
    };
    return new Proxy(locator, {
      get: (target, property) =>
        typeof property === "string" && Object.hasOwn(added, property)
          ? added[property]
          : member(target, property),
      has: (target, property) =>
        (typeof property === "string" && Object.hasOwn(added, property)) ||
        property in target,
    });
  };
  const wrap = (value: unknown): unknown => {
    if (isLocator(value)) return extended(value);
    if (Array.isArray(value)) return value.map(wrap);
    if (value instanceof Promise) return value.then(wrap);
    return value;
  };
  const member = (target: object, property: PropertyKey) => {
    const found: unknown = Reflect.get(target, property, target);
    return typeof found === "function"
      ? (...args: unknown[]) => wrap(Reflect.apply(found, target, args))
      : found;
  };
  return new Proxy<Screen>(screen, { get: member });
}
