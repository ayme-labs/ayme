/** Whether a call would run it now, and why not when there is a reason. */
export type Judged = { available?: boolean; reason?: string };

/** Whether it can run; what the registry has not observed yet is not refused. */
export const canRun = ({ available }: Judged) => available !== false;

export const whyNot = ({ reason }: Judged) => reason || "No reason given.";

/** How a tool stands across the items it runs on, as the Inspector says it. */
export type ToolAvailability = {
  /** Whether it can run, on one of its items at least. */
  available: boolean;
  /** Why it can't, when its items share one reason. */
  reason?: string;
  /** How many of its items it can run on, when that is not all: "35 of 40". */
  count?: string;
  /** All of it as a sentence; none when nothing stands in the way. */
  sentence?: string;
};

/**
 * A tool's availability, counted over the `items` it runs on. The items come
 * from one look at the page, so a tool's row and its picker agree. The tool's
 * own `reason` is its first item's alone, so items that differ are counted.
 */
export function toolAvailability({
  items = [],
  ...tool
}: Judged & { items?: readonly Judged[] }): ToolAvailability {
  const can = items.filter(canRun).length;
  if (can > 0 && can < items.length) {
    const count = `${can} of ${items.length}`;
    return {
      available: true,
      count,
      sentence: `Can run on ${count} items`,
    };
  }
  // From here on the items stand alike, so the first speaks for all.
  if (canRun(items[0] ?? tool)) return { available: true };
  const none =
    items.length > 1
      ? `Can't run on any of ${items.length} items`
      : "Can't run";
  const reasons = new Set((items.length ? items : [tool]).map(whyNot));
  if (reasons.size > 1)
    return {
      available: false,
      sentence: `${none}, for ${reasons.size} reasons`,
    };
  const [reason] = reasons;
  return { available: false, reason, sentence: `${none}: ${reason}` };
}

/** What the picker says above its items; nothing when each can run, or one alone can't. */
export function itemsSummary(items: readonly Judged[]): string | undefined {
  const { available, count } = toolAvailability({ items });
  if (count) return `Can run on ${count}`;
  return available || items.length < 2
    ? undefined
    : `Can't run on any of ${items.length}`;
}
