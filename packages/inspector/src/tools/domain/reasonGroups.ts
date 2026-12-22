import { canRun, whyNot, type Judged } from "./availability";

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
