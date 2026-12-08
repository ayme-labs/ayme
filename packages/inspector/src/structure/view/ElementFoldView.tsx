import type { ReactNode } from "react";
import { ChevronRightIcon } from "lucide-react";

import { cn } from "@ayme-dev/design-system/lib/utils";

import { focusRing } from "../../shared/view";

/**
 * A Page Object's root element under the Page Object's detail, by its ref:
 * folded, so the Page Object reads first, until it is opened.
 */
export function ElementFoldView({
  elementRef,
  open,
  onToggle,
  children,
}: {
  elementRef: string;
  open: boolean;
  onToggle: () => void;
  /** What the element offers, shown while it is open. */
  children: ReactNode;
}) {
  return (
    <section aria-label="Element" className="grid grid-cols-1 gap-3">
      <button
        type="button"
        aria-expanded={open}
        className={cn(
          // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
          "flex items-center gap-1.5 rounded-sm text-left text-xs font-semibold tracking-wider text-muted-foreground uppercase hover:text-foreground",
          focusRing
        )}
        onClick={onToggle}
      >
        <ChevronRightIcon
          // Stryker disable next-line StringLiteral,ConditionalExpression,LogicalOperator: Tailwind classes are styling, which no test reads.
          className={cn("size-3.5", open && "rotate-90")}
          aria-hidden
        />
        Element · <span className="font-mono normal-case">{elementRef}</span>
      </button>
      {open && children}
    </section>
  );
}
