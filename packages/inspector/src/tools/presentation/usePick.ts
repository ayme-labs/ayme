import { useState } from "react";

import type { CollectionItem } from "../../runs/domain";
import { sameItem } from "../domain/sameItem";

/**
 * The item a rooted action's card runs on: its view's `item`, or the first
 * of `items` that can run it, else the first, until the person picks. It is
 * chosen once, when the picker first shows, and kept as the item itself, so
 * a page that changes never puts another item in its place.
 */
export function usePick(
  item: CollectionItem | undefined,
  items: readonly CollectionItem[],
  /** Whether the card shows its picker, once its view has no item. */
  shown: boolean
) {
  const [kept, setPick] = useState<CollectionItem>();
  const start =
    item ??
    items.find((candidate) => candidate.available !== false) ??
    items[0];
  if (!kept && start && (item || shown)) setPick(start);
  const pick = kept ?? start;
  const onViewItem = item !== undefined && sameItem(item, pick);
  const target = onViewItem
    ? item
    : items.find((candidate) => sameItem(candidate, pick));
  // Once it is gone the card names it, by the text the person last saw.
  if (target && target !== pick) setPick(target);
  return {
    /** The item as it last was on the page; until the picker shows, where it would start. */
    pick,
    setPick,
    /** The picked item as it is on the page now. */
    target,
    /** Whether it is the item of the card's own view. */
    onViewItem,
    /** The picked item, once it left the page while others are there. */
    goneItem: target || !items.length ? undefined : pick,
  };
}
