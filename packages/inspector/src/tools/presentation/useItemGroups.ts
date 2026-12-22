import { useState } from "react";

import type { CollectionItem } from "../../runs/domain";
import { useKeptFocus } from "../../shared/presentation";
import { canRun, whyNot } from "../domain/availability";
import { groupByReason, movedReasons } from "../domain/reasonGroups";
import { sameItem } from "../domain/sameItem";

/**
 * The items to pick from, by the reason they can't run. A group is folded
 * until the person opens it or the pick is in it; it then stays open when the
 * pick leaves it, so the arrow keys find the way back. A group whose reason
 * changes its words stays as it was, open or folded.
 */
export function useItemGroups(
  items: readonly CollectionItem[],
  /** The item picked, while the picker shows it. */
  picked: CollectionItem | undefined
) {
  const { runs, refused } = groupByReason(items, (item) => item);
  const [seen, setSeen] = useState({
    items,
    refused,
    moved: new Map() as ReadonlyMap<string, string>,
  });
  const [opened, setOpened] = useState<ReadonlyMap<string, boolean>>(new Map());
  const container = useKeptFocus<HTMLDivElement>(seen.moved);
  if (items !== seen.items) {
    const moved = movedReasons(seen.refused, refused);
    setSeen({ items, refused, moved });
    setOpened(renamed(opened, moved));
  } else if (picked && !canRun(picked) && !opened.has(whyNot(picked)))
    setOpened(new Map(opened).set(whyNot(picked), true));
  return {
    container,
    runs,
    refused: refused.map(({ reason, members }) => {
      const open = opened.get(reason) === true;
      return {
        reason,
        count: members.length,
        open,
        // Run acts on the picked item, so folding its group leaves it in view.
        shown: open
          ? members
          : members.filter((item) => picked && sameItem(item, picked)),
        toggle: () => setOpened(new Map(opened).set(reason, !open)),
      };
    }),
  };
}

/** Which groups are open, once their reasons changed their words. */
function renamed(
  opened: ReadonlyMap<string, boolean>,
  moved: ReadonlyMap<string, string>
) {
  const next = new Map(opened);
  for (const [was, now] of moved) {
    const open = next.get(was);
    next.delete(was);
    // A group that was there already keeps its own state.
    if (open !== undefined && !next.has(now)) next.set(now, open);
  }
  return next;
}
