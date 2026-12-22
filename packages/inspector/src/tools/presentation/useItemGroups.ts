import { useState } from "react";

import type { CollectionItem } from "../../runs/domain";
import { useKeptFocus } from "../../shared/presentation";
import { canRun, whyNot } from "../domain/availability";
import { groupByReason } from "../domain/reasonGroups";
import { sameItem } from "../domain/sameItem";

/**
 * The items to pick from, by the reason they can't run. A group is folded
 * until the person opens it or the pick is in it; it then stays open when the
 * pick leaves it, so the arrow keys find the way back.
 */
export function useItemGroups(
  items: readonly CollectionItem[],
  /** The item picked, while the picker shows it. */
  picked: CollectionItem | undefined
) {
  const [opened, setOpened] = useState<ReadonlyMap<string, boolean>>(new Map());
  const container = useKeptFocus<HTMLDivElement>();
  const held = picked && !canRun(picked) ? whyNot(picked) : undefined;
  if (held !== undefined && !opened.has(held))
    setOpened(new Map(opened).set(held, true));
  const { runs, refused } = groupByReason(items, (item) => item);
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
