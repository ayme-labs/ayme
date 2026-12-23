import type { ActionResult } from "../../page-state/domain";
import {
  isJsonPrimitive,
  type JsonValue,
  type ToolManifest,
} from "../../shared";

/** Above this many characters, a text is cut: it is there for an agent to
 * read, and Node's own limits still let a list of lists print millions. */
const MAX_TEXT = 4_000;
/** Two fields that every object of Playwright's own has, one after the other,
 * as Node prints them: where they show, so do pages of Playwright's insides,
 * whether of a Page returned or of a Page Object that holds one. */
const PLAYWRIGHT_INSIDES = /\b_type: '\w+',\s+_guid: '/;
/** How Playwright prints an APIResponse. Every header follows, which after a
 * login is the session cookie, so an agent is shown no more than this. */
const API_RESPONSE = /APIResponse: \d+ .*/;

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
  let json: JsonValue | undefined;
  try {
    if (fitsJson(value)) json = JSON.parse(JSON.stringify(value)) as JsonValue;
  } catch {
    // The action has run, so a value that throws when it is read, or is too
    // deep to walk, must not fail its Run.
  }
  return json;
}

/** Whether `value` is an instance of a class with one of `names`, or of one
 * that extends it. */
function isInstanceOf(names: readonly string[], value: unknown): boolean {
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

/** Whether `value`, which is not null, is an array or an object of no class. */
function isPlain(value: unknown): value is Record<string, unknown> {
  const proto: unknown = Object.getPrototypeOf(value);
  return Array.isArray(value) || proto === Object.prototype || proto === null;
}

/** `value` as Node prints it, or by its class alone where Node does not. */
function printed(value: unknown): string {
  return (
    nodePrints(() => readable(value)) ??
    (typeof value === "object" || typeof value === "function"
      ? classNameOf(value as object)
      : String(value))
  );
}

/**
 * What Node's `inspect` prints of the value `read` gives. Undefined when there
 * is no Node, as in the playground's page, or when reading or printing the
 * value throws.
 */
function nodePrints(read: () => unknown): string | undefined {
  let text: string | undefined;
  try {
    // Asked for here, since the playground's build has no node:util to import.
    text = process.getBuiltinModule("node:util").inspect(read());
  } catch {
    // The answer names the value's class instead.
  }
  return text;
}

/**
 * A copy of `value` for `inspect`, which prints it as it would `value` but for
 * two things that would bury the rest of it: an error is its message, without
 * its stack, and an instance that shows Playwright's insides is its class name
 * alone. Each instance prints only once `inspect` reaches it.
 */
function readable(
  value: unknown,
  copies = new Map<unknown, unknown>()
): unknown {
  if (
    (typeof value !== "object" && typeof value !== "function") ||
    value === null
  )
    return value;
  // A value that contains itself has a copy that does.
  if (copies.has(value)) return copies.get(value);
  const copy = emptyLike(value);
  if (!copy)
    return {
      [Symbol.for("nodejs.util.inspect.custom")]: () => {
        // As Node writes an error without a stack.
        if (value instanceof Error) return `[${String(value)}]`;
        const text = nodePrints(() => value);
        if (text === undefined || PLAYWRIGHT_INSIDES.test(text))
          return classNameOf(value);
        const response = API_RESPONSE.exec(text);
        if (!response) return text;
        return response.index === 0 ? response[0] : classNameOf(value);
      },
    };
  copies.set(value, copy);
  const read = (item: unknown) => readable(item, copies);
  if (value instanceof Map)
    for (const [key, item] of value)
      (copy as typeof value).set(read(key), read(item));
  if (value instanceof Set)
    for (const item of value) (copy as typeof value).add(read(item));
  // Copied as they are defined, so that a getter is printed, not run.
  const fields = Object.getOwnPropertyDescriptors(value) as Record<
    PropertyKey,
    PropertyDescriptor
  >;
  for (const key of Reflect.ownKeys(fields)) {
    const field = fields[key]!;
    if ("value" in field) field.value = read(field.value);
  }
  Object.defineProperties(copy, fields);
  // Last, since a class can have a `set` or an `add` of its own.
  return Object.setPrototypeOf(copy, Object.getPrototypeOf(value) as object);
}

/** An empty value of the kind `value` is, or undefined when it is an instance
 * of a class whose fields may not be all there is to it, such as a Date. */
function emptyLike(value: object): object | undefined {
  if (value instanceof Map) return new Map();
  if (value instanceof Set) return new Set();
  if (Array.isArray(value)) return [];
  return isPlain(value) ? {} : undefined;
}

/** The class of `value` as `inspect` writes one it does not open: `[Page]`. */
function classNameOf(value: object): string {
  const proto = Object.getPrototypeOf(value) as {
    constructor?: { name?: unknown };
  } | null;
  // Playwright's bundle renames its classes, to _Page or Browser2, and its
  // objects keep the name in _type. Otherwise read from the prototype: the
  // Page a Run hands an action is a proxy, which wraps the constructor it gives.
  const name =
    Object.hasOwn(value, "_guid") && "_type" in value
      ? value._type
      : proto?.constructor?.name;
  return `[${typeof name === "string" && name ? name : "object"}]`;
}
