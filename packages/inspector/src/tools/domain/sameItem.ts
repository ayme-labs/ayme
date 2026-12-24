import type { CollectionItem } from "../../runs/domain";

/**
 * Whether two reads of the page give the same item. A path with a position in
 * it, such as "ListPage.items[1]", names whatever is there now, so the
 * Page Object id tells. Any other path names one Page Object, which gets a new
 * id each time it comes back, as a dialog does, so the path tells.
 */
export function sameItem(
  one: CollectionItem | undefined,
  other: CollectionItem | undefined
): boolean {
  if (!one || !other) return one === other;
  return (
    one.id === other.id || (one.path === other.path && !one.path.includes("["))
  );
}
