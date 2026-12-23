import { Tip } from "@ayme-dev/design-system/components/tip";
import { cn } from "@ayme-dev/design-system/lib/utils";

import { focusRing } from "./controls";

/**
 * A Page Object Model's class name inside a title, such as the `ListItem` of
 * `ListPage.items[0]: ListItem` or of `ListItem.archive`, as the way to the
 * model in the Model lens. It is named by the class name alone, so the title
 * it sits in reads as written.
 */
export function ModelLink({
  model,
  onOpen,
}: {
  model: string;
  onOpen: () => void;
}) {
  return (
    <Tip label="Open in Model">
      <button
        type="button"
        aria-description="Open in Model"
        className={cn(
          // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
          "cursor-pointer rounded-sm text-muted-foreground underline decoration-input underline-offset-3 transition-colors duration-(--duration-fast) ease-(--ease-out) hover:text-primary hover:decoration-current",
          focusRing
        )}
        onClick={onOpen}
      >
        {model}
      </button>
    </Tip>
  );
}
