import { Fragment, type Ref } from "react";
import { BanIcon, ChevronRightIcon } from "lucide-react";

import { cn } from "@ayme-dev/design-system/lib/utils";

import type { OnHover } from "../../navigation/domain";
import type { CollectionItem } from "../../runs/domain";
import { focusRing, pressable } from "../../shared/view";
import { canRun, itemsSummary, whyNot } from "../domain/availability";
import { pickByKey } from "./pickByKey";

/** The most items that can run that show without a scroll box. */
const unboxedItems = 8;

/** The items to pick from: those that can run, and the others by reason. */
export type ItemGroups = {
  container: Ref<HTMLDivElement>;
  runs: readonly CollectionItem[];
  refused: readonly {
    reason: string;
    /** How many items it holds; `shown` are those that show. */
    count: number;
    open: boolean;
    shown: readonly CollectionItem[];
    toggle: () => void;
  }[];
};

/**
 * Picks the item a rooted action runs on. The items that can't run it are
 * folded under their reason, and can be picked all the same.
 */
export function ItemPicker({
  items,
  groups: { container, runs, refused },
  target,
  goneItem,
  onPick,
  onHover,
}: {
  items: readonly CollectionItem[];
  groups: ItemGroups;
  /** The item picked, while it is on the page. */
  target: CollectionItem | undefined;
  /** The item picked, once it left the page while others are there. */
  goneItem: CollectionItem | undefined;
  onPick: (item: CollectionItem) => void;
  onHover?: OnHover;
}) {
  // Where Tab enters: the picked item, or the first that shows while none is.
  const first = [runs, ...refused.map(({ shown }) => shown)].flat()[0];
  const tabStop = (target ?? first)?.path;
  const chips = (shown: readonly CollectionItem[], boxed?: boolean) => (
    <div
      data-item-box={boxed}
      ref={showPicked}
      className={cn(
        // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
        "flex flex-wrap gap-1.5 empty:hidden",
        boxed && "max-h-37 overflow-auto rounded-md border border-input p-1.5"
      )}
    >
      {shown.map((candidate) => (
        <ItemChip
          key={candidate.id}
          item={candidate}
          on={candidate.path === target?.path}
          tabStop={candidate.path === tabStop}
          onPick={onPick}
          onHover={onHover}
        />
      ))}
    </div>
  );
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-1.5 text-xs">
        <span className="font-semibold">Instance</span>
        <span data-items-summary className="text-muted-foreground">
          {itemsSummary(items)}
        </span>
      </div>
      {items.length ? (
        <div
          ref={container}
          role="radiogroup"
          aria-label="Instance"
          className="flex flex-col gap-1.5"
          onKeyDown={pickByKey}
        >
          {chips(runs, runs.length > unboxedItems)}
          {/* One box for all the reasons, however many, keeps Run near. */}
          <div
            data-item-box="true"
            className="flex max-h-44 flex-col gap-1.5 overflow-auto empty:hidden"
          >
            {refused.map(({ reason, count, open, shown, toggle }) => (
              <div
                key={reason}
                // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
                className="flex flex-col gap-1.5 rounded-md border border-input p-1.5"
              >
                <button
                  type="button"
                  data-focus-key={reason}
                  aria-expanded={open}
                  className={cn(
                    // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
                    "flex items-start gap-1.5 rounded-sm text-left text-xs",
                    focusRing
                  )}
                  onClick={toggle}
                >
                  <ChevronRightIcon
                    className={cn(
                      // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
                      "mt-px size-3.5 flex-none text-muted-foreground",
                      // Stryker disable next-line StringLiteral,ConditionalExpression,LogicalOperator: Tailwind classes are styling, which no test reads.
                      open && "rotate-90"
                    )}
                    aria-hidden
                  />
                  <span className="flex min-w-0 flex-col wrap-anywhere">
                    <span className="font-semibold">Can't run · {count}</span>
                    <span className="text-muted-foreground">{reason}</span>
                  </span>
                </button>
                {/* Drawn anew as its group opens, to scroll to the picked item then. */}
                <Fragment key={String(open)}>{chips(shown)}</Fragment>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <p className="m-0 text-xs text-muted-foreground">
          No items are on the page.
        </p>
      )}
      <GoneItem item={goneItem} items={items} />
    </div>
  );
}

function ItemChip({
  item,
  on,
  tabStop,
  onPick,
  onHover,
}: {
  item: CollectionItem;
  on: boolean;
  tabStop: boolean;
  onPick: (item: CollectionItem) => void;
  onHover?: OnHover;
}) {
  const runs = canRun(item);
  return (
    <button
      type="button"
      role="radio"
      data-focus-key={item.id}
      aria-checked={on}
      // The arrow keys pass the group's button by, so the item says it too.
      aria-description={runs ? undefined : `Can't run: ${whyNot(item)}`}
      tabIndex={tabStop ? 0 : -1}
      className={cn(
        // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
        "inline-flex h-6.5 max-w-full items-center gap-1.25 rounded-full border border-input bg-background px-2.25 text-xs hover:border-ring",
        focusRing,
        pressable,
        // Stryker disable next-line StringLiteral,ConditionalExpression,LogicalOperator,BooleanLiteral: Tailwind classes are styling, which no test reads.
        !runs && "border-dashed text-muted-foreground",
        // Stryker disable next-line StringLiteral,ConditionalExpression,LogicalOperator: Tailwind classes are styling, which no test reads.
        on && "border-primary bg-primary/10 font-semibold text-primary"
      )}
      onClick={() => onPick(item)}
      onMouseEnter={() => onHover?.({ path: item.path })}
      onMouseLeave={() => onHover?.(undefined)}
    >
      {!runs && <BanIcon className="size-3 flex-none" aria-hidden />}
      <span className="flex-none font-mono">{item.name}</span>
      <span className="min-w-0 truncate" title={item.label}>
        {item.label}
      </span>
    </button>
  );
}

/** Scrolls the box these items are in to have the picked one in its middle. */
function showPicked(chips: HTMLElement | null) {
  const picked = chips?.querySelector<HTMLElement>('[aria-checked="true"]');
  const box = picked?.closest<HTMLElement>('[data-item-box="true"]');
  if (!box) return;
  box.scrollTop = picked!.offsetTop - box.offsetTop - box.clientHeight / 2;
}

/**
 * That the item the card ran on left the page, under those still there. A page
 * load gives every item a new id, so one that reads the same may be listed:
 * the card can't tell whether it is the same item, and must not call it gone.
 */
function GoneItem({
  item,
  items,
}: {
  item: CollectionItem | undefined;
  items: readonly CollectionItem[];
}) {
  if (!item) return null;
  const name = item.label || item.name;
  const lookalike = items.some((listed) =>
    item.label ? listed.label === item.label : listed.name === item.name
  );
  return (
    <p
      role="status"
      aria-label="Picked instance"
      className="m-0 text-xs wrap-anywhere text-muted-foreground"
    >
      {lookalike
        ? `The page changed, and the ${name} listed now may be another one. Pick an instance again.`
        : `${name} is no longer on the page. Pick another instance.`}
    </p>
  );
}
