import type { CollectionItem } from "../../runs/domain";
import { canRun, whyNot, type Judged } from "./availability";
import { sameItem } from "./sameItem";

/** Those that can't run for one reason. */
export type ReasonGroup<T> = { reason: string; members: T[] };

/** Those that can run, and the others by reason. */
export type ByReason<T> = { runs: T[]; refused: ReasonGroup<T>[] };

/**
 * Tools or items by the reason they can't run, as `judge` gives it. Each
 * group keeps the order given, and the groups that of their first members.
 */
export function groupByReason<T>(
  all: readonly T[],
  judge: (one: T) => Judged
): ByReason<T> {
  const refused = new Map<string, T[]>();
  const runs: T[] = [];
  for (const one of all) {
    const judged = judge(one);
    if (canRun(judged)) {
      runs.push(one);
      continue;
    }
    const reason = whyNot(judged);
    refused.set(reason, [...(refused.get(reason) ?? []), one]);
  }
  return {
    runs,
    refused: [...refused].map(([reason, members]) => ({ reason, members })),
  };
}

/**
 * For each reason no group has any more, the one its items have now, as when
 * a reason counts the seconds left. One whose items can all run has none.
 */
export function movedReasons(
  before: readonly ReasonGroup<CollectionItem>[],
  after: readonly ReasonGroup<CollectionItem>[]
): ReadonlyMap<string, string> {
  const moved = new Map<string, string>();
  for (const { reason, members } of before) {
    if (after.some((group) => group.reason === reason)) continue;
    const now = after.find((group) =>
      group.members.some((item) => members.some((old) => sameItem(old, item)))
    );
    if (now) moved.set(reason, now.reason);
  }
  return moved;
}
