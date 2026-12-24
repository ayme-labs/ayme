import type { ActionResult } from "../../page-state/domain";
import {
  isJsonPrimitive,
  type JsonValue,
  type ToolManifest,
} from "../../shared";

/** Above this many characters, a text is cut: it is there for an agent to
 * read, and Node's own limits still let a list of lists print millions. */
const MAX_TEXT = 4_000;
/** Two fields that Playwright's objects for what is in the browser have, one
 * after the other, as Node prints them. Its other objects, such as a Keyboard,
 * hold one that has them, and so do most Page Objects: where the fields show,
 * so do pages of Playwright's insides. */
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

/** How a value says what `inspect` prints of it. */
const INSPECT = Symbol.for("nodejs.util.inspect.custom");
/** How many levels below a value `inspect` opens, unless told otherwise. */
const DEPTH = 2;
/** The items of a list `inspect` prints, unless told otherwise. */
const MAX_ITEMS = 100;

/**
 * A copy of `value` for `inspect`, which prints it as it would `value` but for
 * what would bury the rest of it or show a cookie: an error is its message
 * alone, an APIResponse its status, and an instance that shows Playwright's
 * insides its class name. An instance prints on its own, so one that is a level
 * deeper than `inspect` opens still shows its fields, and only once `inspect`
 * reaches it. Inside one, `inInstance`, others are copied like plain objects,
 * which ends at a value that contains itself: `above` has the copies of what
 * `value` is in.
 */
function readable(
  value: unknown,
  inInstance = false,
  levels = DEPTH,
  above: ReadonlyMap<unknown, unknown> = new Map()
): unknown {
  if (
    (typeof value !== "object" && typeof value !== "function") ||
    value === null
  )
    return value;
  if (above.has(value)) return above.get(value);
  const copy =
    emptyLike(value) ?? (inInstance && isItsFields(value) ? {} : undefined);
  if (!copy) return { [INSPECT]: () => instanceText(value) };
  // `inspect` names what is this deep without opening it.
  if (levels < 0) return value;
  const copies = new Map(above).set(value, copy);
  return filled(copy, value, (item) =>
    readable(item, inInstance, levels - 1, copies)
  );
}

/** `copy`, which is empty, with what `read` makes of all that is in `value`. */
function filled(
  copy: object,
  value: object,
  read: (item: unknown) => unknown
): unknown {
  if (value instanceof Map)
    for (const [key, item] of value)
      (copy as typeof value).set(read(key), read(item));
  if (value instanceof Set)
    for (const item of value) (copy as typeof value).add(read(item));
  for (const key of shownKeys(value)) {
    // Copied as it is defined, so that a getter is printed, not run.
    const field = Object.getOwnPropertyDescriptor(value, key)!;
    if ("value" in field) field.value = read(field.value);
    Object.defineProperty(copy, key, field);
  }
  // Last, since a class can have a `set` or an `add` of its own.
  return Object.setPrototypeOf(copy, Object.getPrototypeOf(value) as object);
}

/** The fields of `value`, without the items of a long list that `inspect` only
 * counts: many rows can share one, and each would copy it whole. */
function shownKeys(value: object): PropertyKey[] {
  const keys = Reflect.ownKeys(value);
  // A list's items come first, and then its length and its other fields.
  const items = Array.isArray(value) ? keys.indexOf("length") : 0;
  // To line the items up, `inspect` also looks at one more for the count of
  // the rest and for each other field.
  const kept = MAX_ITEMS + keys.length - items;
  if (items > kept) keys.splice(kept, items - kept);
  return keys;
}

/** What the answer shows of `value`, an instance of a class or a function. */
function instanceText(value: object): string {
  // As Node writes an error without a stack.
  if (value instanceof Error) return `[${String(value)}]`;
  const text = nodePrints(() => value);
  if (text === undefined || PLAYWRIGHT_INSIDES.test(text))
    return classNameOf(value);
  const response = API_RESPONSE.exec(text);
  if (response) return response.index === 0 ? response[0] : classNameOf(value);
  // Again, for the errors in its fields.
  return (
    nodePrints(() => (isItsFields(value) ? readable(value, true) : value)) ??
    text
  );
}

/** An empty value of the kind `value` is, or undefined when it is an instance
 * of a class, a Map, a Set or an array aside. */
function emptyLike(value: object): object | undefined {
  if (value instanceof Map) return new Map();
  if (value instanceof Set) return new Set();
  if (Array.isArray(value)) return [];
  return isPlain(value) ? {} : undefined;
}

/** Whether `inspect` prints the fields of `value`, an instance, and no more: a
 * Date or an Error has a tag of its own, and a URL its own way to print. */
function isItsFields(value: object): boolean {
  return (
    Object.prototype.toString.call(value) === "[object Object]" &&
    !(INSPECT in value)
  );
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
