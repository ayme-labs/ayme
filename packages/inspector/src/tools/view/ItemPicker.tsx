import { useLayoutEffect, useRef } from "react";

import { cn } from "@ayme-dev/design-system/lib/utils";

import type { OnHover } from "../../navigation/domain";
import type { CollectionItem } from "../../runs/domain";
import { focusRing, pressable } from "../../shared/view";
import { pickByKey } from "./pickByKey";

/** Picks the item a rooted action runs on. */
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
  // An item that leaves the page takes its chip away; focus on it moves to
  // the Tab stop.
  const picker = useRef<HTMLDivElement>(null);
  const hadFocus = hasFocus(picker.current);
  useLayoutEffect(() => {
    if (hadFocus && !hasFocus(picker.current))
      picker.current
        ?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')
        ?.focus();
  });
  return (
    <div ref={picker} className="flex flex-col gap-1">
      <span className="text-xs font-semibold">Instance</span>
      {items.length ? (
        <div
          role="radiogroup"
          aria-label="Instance"
          className="flex flex-wrap gap-1.5"
          onKeyDown={pickByKey}
        >
          {items.map((candidate) => (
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
      ) : (
        <p className="m-0 text-xs text-muted-foreground">
          No items are on the page.
        </p>
      )}
      <GoneItem item={goneItem} items={items} />
    </div>
  );
}

/** Whether `element` or something in it has focus. */
function hasFocus(element: HTMLElement | null) {
  const root = element?.getRootNode() as Document | ShadowRoot | undefined;
  return !!element?.contains(root?.activeElement ?? null);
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
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      tabIndex={tabStop ? 0 : -1}
      className={cn(
        // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
        "inline-flex h-6.5 max-w-full items-center gap-1.25 rounded-full border border-input bg-background px-2.25 text-xs hover:border-ring",
        focusRing,
        pressable,
        // Stryker disable next-line StringLiteral,ConditionalExpression,LogicalOperator: Tailwind classes are styling, which no test reads.
        on && "border-primary bg-primary/10 font-semibold text-primary"
      )}
      onClick={() => onPick(item)}
      onMouseEnter={() => onHover?.({ path: item.path })}
      onMouseLeave={() => onHover?.(undefined)}
    >
      <span className="flex-none font-mono">{item.name}</span>
      <span className="min-w-0 truncate" title={item.label}>
        {item.label}
      </span>
    </button>
  );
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
  return (
    // Always there, since a screen reader can miss what a live region says as
    // it appears. Empty, it takes no gap in the picker.
    <div
      role="status"
      aria-label="Picked instance"
      className={cn(!item && "sr-only")}
    >
      {item && (
        <p className="m-0 text-xs wrap-anywhere text-muted-foreground">
          {goneText(item, items)}
        </p>
      )}
    </div>
  );
}

function goneText(item: CollectionItem, items: readonly CollectionItem[]) {
  const name = item.label || item.name;
  const lookalike = items.some((listed) =>
    item.label ? listed.label === item.label : listed.name === item.name
  );
  return lookalike
    ? `The page changed, and the ${name} listed now may be another one. Pick an instance again.`
    : `${name} is no longer on the page. Pick another instance.`;
}
