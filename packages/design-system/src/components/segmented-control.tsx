import * as React from "react";
import { RadioGroup as RadioGroupPrimitive } from "radix-ui";

import { cn } from "@ayme-dev/design-system/lib/utils";

/**
 * A row of options where one is selected: a radio group, so the arrow keys
 * move the selection and Tab enters and leaves the group at the selected
 * option. Always controlled, since every option is a view someone chose.
 */
function SegmentedControl<T extends string>({
  className,
  value,
  onValueChange,
  ...props
}: Omit<
  React.ComponentProps<typeof RadioGroupPrimitive.Root>,
  "value" | "defaultValue" | "onValueChange"
> & {
  value: T;
  onValueChange: (value: T) => void;
}) {
  return (
    <RadioGroupPrimitive.Root
      data-slot="segmented-control"
      className={cn(
        // Its own case and letter spacing, so it reads the same inside an
        // uppercase header.
        // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
        "inline-flex gap-0.5 rounded-md bg-muted p-0.5 tracking-normal normal-case",
        className
      )}
      value={value}
      // Items carry the values the caller gave, so each is a T.
      onValueChange={(next) => onValueChange(next as T)}
      {...props}
    />
  );
}

function SegmentedControlItem({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Item>) {
  return (
    <RadioGroupPrimitive.Item
      data-slot="segmented-control-item"
      className={cn(
        // Selected is the card colour, raised; in dark mode the card is
        // darker than the track, so it lightens with the foreground instead.
        // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
        "h-5.5 rounded-sm px-2 text-xs font-medium whitespace-nowrap text-muted-foreground transition-[scale,background-color,color,box-shadow] duration-fast ease-out outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 aria-checked:bg-card aria-checked:text-foreground aria-checked:shadow-xs dark:aria-checked:bg-foreground/15",
        className
      )}
      {...props}
    />
  );
}

export { SegmentedControl, SegmentedControlItem };
