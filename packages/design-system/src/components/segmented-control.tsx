import * as React from "react";
import { cva } from "class-variance-authority";

import { cn } from "@ayme-dev/design-system/lib/utils";

// Stryker disable StringLiteral,ObjectLiteral: the variant table is styling data; a test would only repeat each class list.
const controlVariants = cva("inline-flex gap-0.5 bg-muted", {
  variants: {
    size: { default: "rounded-md p-0.5", lg: "rounded-lg p-0.75" },
  },
});

const optionVariants = cva(
  // Selected is the card colour, raised; in dark mode the card is darker
  // than the track, so it lightens with the foreground instead.
  "py-0.5 text-xs font-medium text-muted-foreground transition-[scale,background-color,color,box-shadow] duration-fast ease-out focus-visible:outline-hidden hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.97] aria-checked:bg-card aria-checked:text-foreground aria-checked:shadow-xs dark:aria-checked:bg-foreground/15",
  {
    variants: {
      size: {
        default: "min-h-5.5 rounded-sm px-2",
        lg: "min-h-6.5 rounded-md px-2",
      },
      wrap: { true: "", false: "whitespace-nowrap" },
    },
  }
);
// Stryker restore StringLiteral,ObjectLiteral

/**
 * A row of options where one is selected: a radio group, so the arrow keys
 * move the selection and Tab enters and leaves the group at the selected
 * option. Always controlled, since every option is a view someone chose.
 *
 * It moves focus itself rather than through Radix's RadioGroup, whose roving
 * focus reads `document.activeElement`: inside a shadow root that is the host,
 * so one arrow press could move the selection twice.
 */
function SegmentedControl<T extends string>({
  "aria-label": label,
  value,
  onValueChange,
  options,
  size = "default",
  wrap = false,
  className,
}: {
  "aria-label": string;
  value: T;
  onValueChange: (value: T) => void;
  /** Inferred from `value` alone, so a misspelt option is a type error. */
  options: readonly { value: NoInfer<T>; label: React.ReactNode }[];
  size?: "default" | "lg";
  /** Lets a long label wrap inside its option, for labels the caller does not write. */
  wrap?: boolean;
  className?: string;
}) {
  // With nothing selected, Tab enters at the first option, as in a native
  // radio group.
  const tabStop = options.some((option) => option.value === value)
    ? value
    : options[0]?.value;

  function onKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number
  ) {
    const step = steps[event.key];
    // A modified arrow belongs to the browser or the page, Alt+Right for one.
    if (
      !step ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    if (next === index) return;
    // The radios are the group's children, in the order of `options`.
    (event.currentTarget.parentElement!.children[next] as HTMLElement).focus();
    onValueChange(options[next].value);
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      data-slot="segmented-control"
      className={cn(controlVariants({ size }), className)}
    >
      {options.map((option, index) => (
        <button
          key={option.value}
          // Not a submit button and no name, so inside a form it neither
          // submits it nor adds a field.
          type="button"
          role="radio"
          aria-checked={option.value === value}
          tabIndex={option.value === tabStop ? 0 : -1}
          data-slot="segmented-control-item"
          className={optionVariants({ size, wrap })}
          onClick={() => {
            if (option.value !== value) onValueChange(option.value);
          }}
          onKeyDown={(event) => onKeyDown(event, index)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

const steps: Partial<Record<string, 1 | -1>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

export { SegmentedControl };
