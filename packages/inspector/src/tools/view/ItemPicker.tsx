import { cn } from "@ayme-dev/design-system/lib/utils";

import type { OnHover } from "../../navigation/domain";
import type { CollectionItem } from "../../runs/domain";
import { focusRing, pressable } from "../../shared/view";
import { canRun, itemsSummary, whyNot } from "../domain/availability";
import { unfilteredItems, type FilteredItems } from "../domain/itemFilter";
import { inputClass } from "./ArgumentsFormView";
import { pickByKey } from "./pickByKey";

/**
 * Picks the item a rooted action runs on, from a list. An item that can't run
 * it says why under its name, and can be picked all the same.
 */
export function ItemPicker({
  items,
  filtered: { shown, found },
  query,
  setQuery,
  target,
  goneItem,
  onPick,
  onHover,
}: {
  items: readonly CollectionItem[];
  /** Those of them the filter leaves. */
  filtered: FilteredItems;
  query: string;
  setQuery: (query: string) => void;
  /** The item picked, while it is on the page. */
  target: CollectionItem | undefined;
  /** The item picked, once it left the page while others are there. */
  goneItem: CollectionItem | undefined;
  onPick: (item: CollectionItem) => void;
  onHover?: OnHover;
}) {
  const many = items.length > unfilteredItems;
  // Where Tab enters: the picked item, or the first while none is.
  const tabStop = target ?? shown[0];
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-1.5 text-xs">
        <span className="font-semibold">Instance</span>
        <span data-items-summary className="text-muted-foreground">
          {itemsSummary(items)}
        </span>
      </div>
      {many && (
        <input
          type="search"
          aria-label="Filter instances"
          placeholder="Filter instances"
          className={inputClass}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          // In the card's form Enter would press Run.
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
      )}
      {items.length ? (
        <div
          // Drawn anew for another query, so it scrolls to the picked item again.
          key={query}
          ref={showPicked}
          role="radiogroup"
          aria-label="Instance"
          className={cn(
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "flex flex-col rounded-md border border-input p-1",
            many && "max-h-56 overflow-auto"
          )}
          onKeyDown={pickByKey}
        >
          {shown.map((candidate) => (
            <ItemRow
              key={candidate.path}
              item={candidate}
              on={candidate.path === target?.path}
              tabStop={candidate.path === tabStop?.path}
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
      {items.length > 0 && !found && (
        <p role="status" className="m-0 text-xs text-muted-foreground">
          No instance matches the filter.
        </p>
      )}
      <GoneItem item={goneItem} items={items} />
    </div>
  );
}

function ItemRow({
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
      aria-checked={on}
      tabIndex={tabStop ? 0 : -1}
      className={cn(
        // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
        "flex w-full flex-none items-start gap-2 rounded-sm px-2 py-1.25 text-left text-xs hover:bg-muted",
        focusRing,
        pressable,
        on && "bg-primary/10 hover:bg-primary/10"
      )}
      onClick={() => onPick(item)}
      onMouseEnter={() => onHover?.({ path: item.path })}
      onMouseLeave={() => onHover?.(undefined)}
    >
      <span
        aria-hidden
        className={cn(
          // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
          "mt-px size-3.5 flex-none rounded-full border border-input bg-background",
          on && "border-4 border-primary"
        )}
      />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span
          className={cn(
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "flex min-w-0 gap-1.5",
            !runs && "text-muted-foreground",
            on && "font-semibold text-primary"
          )}
        >
          <span className="flex-none font-mono">{item.name}</span>
          <span className="min-w-0 truncate" title={item.label}>
            {item.label}
          </span>
        </span>
        {!runs && (
          <span
            data-item-reason
            className={cn(
              // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
              "wrap-anywhere text-muted-foreground",
              !on && "line-clamp-2"
            )}
          >
            {whyNot(item)}
          </span>
        )}
      </span>
    </button>
  );
}

/** Scrolls the box, as it opens, to a picked item below its edge. */
function showPicked(box: HTMLElement | null) {
  const picked = box?.querySelector('[aria-checked="true"]');
  if (!box || !picked) return;
  const below =
    picked.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
  if (below > 0) box.scrollTop += below + 6;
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
