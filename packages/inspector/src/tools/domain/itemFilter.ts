import type { CollectionItem } from "../../runs/domain";
import { canRun, whyNot } from "./availability";
import { sameItem } from "./sameItem";

/** The most items the picker lists without a filter above them. */
export const unfilteredItems = 8;

/** The items to list, and how many of them the filter found. */
export type FilteredItems = {
  shown: readonly CollectionItem[];
  found: number;
};

/**
 * The items whose name, text or reason holds the `query`, in page order. The
 * picked one is listed whatever the query, since Run acts on it. A few items
 * have no filter, so a query typed while there were more leaves them be.
 */
export function filterItems(
  items: readonly CollectionItem[],
  query: string,
  picked: CollectionItem | undefined
): FilteredItems {
  const needle =
    items.length > unfilteredItems ? query.trim().toLowerCase() : "";
  const found = new Set(
    items.filter((item) => textOf(item).toLowerCase().includes(needle))
  );
  return {
    shown: items.filter(
      (item) => found.has(item) || (picked && sameItem(item, picked))
    ),
    found: found.size,
  };
}

/** What the picker shows of an item. */
function textOf(item: CollectionItem) {
  const text = `${item.name} ${item.label}`;
  return canRun(item) ? text : `${text} ${whyNot(item)}`;
}
