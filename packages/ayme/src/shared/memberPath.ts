// How a Page Object Child's path is written, such as
// "ListPage.items[1].nameButton": the one place that builds or reads one,
// for the runtime and the Inspector alike, so a change to it stays here.

/**
 * `path` below `prefix`. Either may be empty: a path from the registered
 * Page Object is empty at that Page Object itself.
 */
export function joinPath(prefix: string, path: string): string {
  return prefix && path ? `${prefix}.${path}` : prefix || path;
}

/**
 * The path of one element of the collection at `collection`, or, with no
 * index, of whichever of them: "ListPage.items[]".
 */
export function itemPath(collection: string, index?: number): string {
  return `${collection}[${index ?? ""}]`;
}

/** What an observation names the root of the Page Object at `path` by. */
export function rootObservationPath(path: string): string {
  return joinPath(path, "root");
}

/**
 * The path of the target that is the Page Object Root of the instance at
 * `path`, e.g. "ListPage.items[0].@root". The segment is one no member is
 * named, so a member named `root` never shares a path with it.
 */
export function rootTargetPath(path: string): string {
  return joinPath(path, "@root");
}

/**
 * The path of the Page Object a member is declared on, and the member's own
 * segment, with its index when `path` is one of its elements:
 * "RunsTable.rows[1]" gives "RunsTable" and "rows[1]".
 */
export function splitMemberPath(path: string): {
  owner: string;
  member: string;
} {
  const dot = path.lastIndexOf(".");
  return {
    owner: path.slice(0, Math.max(dot, 0)),
    member: path.slice(dot + 1),
  };
}

/**
 * The paths above `path`, closest first: "A.items[1].b" gives "A.items[1]",
 * "A.items" and "A". Read from the path alone, so it answers for an object
 * that is gone from the page.
 */
export function parentPaths(path: string): string[] {
  const parent = path.replace(/(\.[^.[\]]+|\[\d+\])$/, "");
  return parent === path ? [] : [parent, ...parentPaths(parent)];
}

/** `path` as it reads from `ancestor`, one of the paths above it or itself. */
export function pathBelow(ancestor: string, path: string): string {
  return path.slice(ancestor.length).replace(/^\./, "");
}

/**
 * Whether `path` goes through a collection's element, whose index names it
 * only as the path was read.
 */
export function isCollectionElement(path: string): boolean {
  return /\[\d+\]/.test(path);
}
