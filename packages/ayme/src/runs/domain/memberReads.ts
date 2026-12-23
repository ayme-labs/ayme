import { itemPath, joinPath } from "../../shared";

/**
 * Where an object a Page Object handed out came from, noted when it was
 * read: a registered Page Object by its name, or the member of a Page
 * Object it was read from, with its place when the member is a collection.
 * An Interaction names its member from these notes, made at the time of the
 * call, so no page is read again for it.
 */
type MemberRead =
  | { registered: string }
  | {
      owner: object;
      member: string;
      /** Its place in the collection the member holds. */
      index?: number;
      /** The member is a Locator collection, whose elements get an index. */
      collection?: true;
    };

const reads = new WeakMap<object, MemberRead>();

/** Package-internal: notes that `instance` is the registered Page Object `name`. */
export function noteRegisteredPageObject(instance: object, name: string) {
  reads.set(instance, { registered: name });
}

/**
 * Package-internal: notes that `value` was read from the member `member` of
 * `owner`, and returns it. A collection's array notes each element at its
 * index, a promise its value once it settles, and a Locator collection is
 * noted as one, so an element taken from it is noted at its index.
 */
export function noteMemberRead<T>(
  owner: object,
  member: string,
  collection: boolean,
  value: T
): T {
  if (value instanceof Promise)
    return value.then((settled: unknown) =>
      noteMemberRead(owner, member, collection, settled)
    ) as T;
  if (Array.isArray(value)) {
    for (const [index, element] of value.entries())
      if (isObject(element)) note(element, { owner, member, index });
  } else if (isObject(value))
    note(value, { owner, member, ...(collection && { collection: true }) });
  return value;
}

/**
 * Package-internal: notes that `element`, taken from `locator` at `index`,
 * is that element of the Locator collection `locator` was read as.
 */
export function noteCollectionElement(
  locator: object,
  element: object,
  index: number
) {
  const read = reads.get(locator);
  if (read && "collection" in read)
    reads.set(element, { owner: read.owner, member: read.member, index });
}

/**
 * Package-internal: the path of the member `value` was read from, from the
 * registered Page Object it belongs to, e.g. "ListPage.items[1].nameButton";
 * undefined for a value no member of a registered Page Object handed out.
 */
export function memberPathOf(value: object): string | undefined {
  let path = "";
  // A Page Object that holds itself, directly or not, names no path.
  const seen = new Set<object>();
  for (let at: object = value; !seen.has(at);) {
    seen.add(at);
    const read = reads.get(at);
    if (!read) return undefined;
    if ("registered" in read) return joinPath(read.registered, path);
    path = joinPath(
      read.index === undefined
        ? read.member
        : itemPath(read.member, read.index),
      path
    );
    at = read.owner;
  }
  return undefined;
}

// A registered Page Object keeps its name when a member hands it out too.
function note(value: object, read: MemberRead) {
  if (!("registered" in (reads.get(value) ?? {}))) reads.set(value, read);
}

const isObject = (value: unknown): value is object =>
  (typeof value === "object" && value !== null) || typeof value === "function";
