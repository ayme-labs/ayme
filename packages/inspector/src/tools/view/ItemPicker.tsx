import { BanIcon } from "lucide-react";

import { cn } from "@ayme-dev/design-system/lib/utils";

import type { OnHover } from "../../navigation/domain";
import type { CollectionItem } from "../../runs/domain";
import { focusRing, pressable, Tip } from "../../shared/view";
import { canRun, itemsSummary, whyNot } from "../domain/availability";
import { pickByKey } from "./pickByKey";
import { ReasonLine } from "./ReasonLine";

/** The most items that show without a scroll box. */
const unboxedItems = 8;

/**
 * Picks the item a rooted action runs on. An item that can't run it is
 * marked, and can be picked all the same; the picked one's reason shows
 * under the items.
 */
export function ItemPicker({
  items,
  target,
  goneItem,
  onPick,
  onHover,
}: {
  items: readonly CollectionItem[];
  /** The item picked, while it is on the page. */
  target: CollectionItem | undefined;
  /** The item picked, once it left the page while others are there. */
  goneItem: CollectionItem | undefined;
  onPick: (item: CollectionItem) => void;
  onHover?: OnHover;
}) {
  // Where Tab enters: the picked item, or the first while none is.
  const tabStop = (target ?? items[0])?.path;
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
          ref={showPicked}
          role="radiogroup"
          aria-label="Instance"
          className={cn(
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "flex flex-wrap gap-1.5",
            items.length > unboxedItems &&
              "max-h-44 overflow-auto rounded-md border border-input p-1.5"
          )}
          onKeyDown={pickByKey}
        >
          {items.map((candidate) => (
            <ItemChip
              key={candidate.path}
              item={candidate}
              on={candidate.path === target?.path}
              tabStop={candidate.path === tabStop}
              onPick={onPick}
              onHover={onHover}
            />
          ))}
        </div>
      ) : (
        <p className="m-0 text-xs text-muted-foreground">
          No items are on the page.
        </p>
      )}
      {target && !canRun(target) && (
        <ReasonLine reason={whyNot(target)} item={target.name} />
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
    <Tip label={whyNot(item)} off={runs}>
      <button
        type="button"
        role="radio"
        aria-checked={on}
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
        // The focused item is the picked one, whose reason shows below: the
        // tooltip would cover it.
        onFocus={(event) => event.preventDefault()}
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
    </Tip>
  );
}

/** Scrolls the box, as it opens, to have the picked item in its middle. */
function showPicked(box: HTMLElement | null) {
  const picked = box?.querySelector<HTMLElement>('[aria-checked="true"]');
  if (!box || !picked) return;
  box.scrollTop =
    picked.offsetTop -
    box.offsetTop -
    (box.clientHeight - picked.offsetHeight) / 2;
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
