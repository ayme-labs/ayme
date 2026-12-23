import type { ActionResult } from "../../page-state/domain";
import {
  isJsonPrimitive,
  type JsonValue,
  type ToolManifest,
} from "../../shared";

/** Above this many characters, a text is cut: it is there for an agent to
 * read, and Node's own limits still let a list of lists print millions. */
const MAX_TEXT = 4_000;
/** Above this many, an instance is named by its class alone. A Playwright
 * Page, or a Page Object that holds one, prints 9,000 or more, all of it
 * Playwright's insides; a Date, a URL or a small class of the project's own
 * prints fewer than 300. */
const MAX_INSTANCE_TEXT = 1_000;

/**
 * What `value`, which `tool`'s action returned, puts in its answer: the value
 * as JSON, or the text Node prints of it when JSON has no form for it, as
 * Playwright MCP's `browser_evaluate` answers.
 */
export function shownResult(
  value: unknown,
  { returnPoms }: Pick<ToolManifest, "returnPoms">
): Pick<ActionResult, "result" | "resultText"> {
  if (value === undefined) return {};
  const result = asJson(value);
  if (result !== undefined) return { result };
  // The tool's description names the Page Objects the action may return, and
  // the Page Object Tree shows them, so a text would tell the agent nothing.
  if (returnPoms && isInstanceOf(returnPoms, value)) return {};
  const text = printed(value);
  return {
    resultText:
      text.length > MAX_TEXT
        ? `${text.slice(0, MAX_TEXT)}… (cut: ${MAX_TEXT} of ${text.length} characters)`
        : text,
  };
}

/** `value` as JSON writes it, or undefined when JSON cannot hold it. */
function asJson(value: unknown): JsonValue | undefined {
  // The action has run, so a value that throws when it is read, or is too deep
  // to walk, must not fail its Run.
  try {
    if (!fitsJson(value)) return undefined;
    return JSON.parse(JSON.stringify(value)) as JsonValue;
  } catch {
    return undefined;
  }
}

/** Whether `value` is an instance of a class with one of `names`, or of one
 * that extends it. */
function isInstanceOf(names: readonly string[], value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  for (
    let proto = Object.getPrototypeOf(value) as object | null;
    proto;
    proto = Object.getPrototypeOf(proto) as object | null
  )
    if (names.includes(proto.constructor?.name)) return true;
  return false;
}

/**
 * Whether JSON can hold `value`. An undefined field or item does not keep it
 * from that, since JSON leaves such a field out and writes such an item as
 * null: unlike `isJsonValue`, whose type has no undefined.
 */
function fitsJson(
  value: unknown,
  ancestors: ReadonlySet<unknown> = new Set()
): boolean {
  if (value === undefined || isJsonPrimitive(value)) return true;
  if (!isPlain(value) || ancestors.has(value)) return false;
  const within = new Set([...ancestors, value]);
  // JSON writes an array's items alone, not what else is set on it.
  const inside = Array.isArray(value) ? value : Object.values(value);
  return inside.every((item) => fitsJson(item, within));
}

/** Whether `value` is an array or an object of no class. */
function isPlain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return Array.isArray(value) || proto === Object.prototype || proto === null;
}

/** `value` as Node prints it, or by its class alone where Node does not. */
function printed(value: unknown): string {
  return (
    nodePrints(() => withShortInstances(value)) ??
    (typeof value === "object" || typeof value === "function"
      ? classNameOf(value)
      : String(value))
  );
}

/**
 * What Node's `inspect` prints of the value `read` gives. Undefined when there
 * is no Node, as in the playground's page, or when reading or printing the
 * value throws.
 */
function nodePrints(read: () => unknown): string | undefined {
  // Asked for here, since the playground's build has no node:util to import.
  if (typeof process === "undefined") return undefined;
  try {
    return process.getBuiltinModule?.("node:util")?.inspect(read());
  } catch {
    return undefined;
  }
}

/**
 * A copy of `value` whose instances print their own text, or their class name
 * alone when that text is long, so one Page in a value does not bury the rest
 * of it. Each prints only once `inspect` reaches it.
 */
function withShortInstances(
  value: unknown,
  copies = new Map<unknown, unknown>()
): unknown {
  if (typeof value !== "object" || value === null) return value;
  // A value that contains itself has a copy that does.
  if (copies.has(value)) return copies.get(value);
  const short = (item: unknown) => withShortInstances(item, copies);
  if (isPlain(value)) {
    // Assigned whole first, which keeps an array's length and the fields that
    // are named by a symbol.
    const copy = Object.assign(
      (Array.isArray(value)
        ? new Array(value.length)
        : Object.create(Object.getPrototypeOf(value))) as typeof value,
      value
    );
    copies.set(value, copy);
    for (const key of Object.keys(value)) copy[key] = short(value[key]);
    return copy;
  }
  if (value instanceof Map) {
    const copy = new Map<unknown, unknown>();
    copies.set(value, copy);
    for (const [key, item] of value) copy.set(short(key), short(item));
    return copy;
  }
  if (value instanceof Set) {
    const copy = new Set<unknown>();
    copies.set(value, copy);
    for (const item of value) copy.add(short(item));
    return copy;
  }
  const copy = {
    [Symbol.for("nodejs.util.inspect.custom")]: () => {
      const text = nodePrints(() => value);
      return text !== undefined && text.length <= MAX_INSTANCE_TEXT
        ? text
        : classNameOf(value);
    },
  };
  copies.set(value, copy);
  return copy;
}

/** The class of `value` as `inspect` writes one it does not open: `[Page]`. */
function classNameOf(value: unknown): string {
  // Read from the prototype: the Page a Run hands an action is a proxy, which
  // wraps the constructor it gives.
  const proto = Object.getPrototypeOf(value) as {
    constructor?: { name?: unknown };
  } | null;
  const name = proto?.constructor?.name;
  // esbuild, which bundles Playwright, renames its Page to _Page.
  return `[${typeof name === "string" && name ? name.replace(/^_/, "") : "object"}]`;
}
