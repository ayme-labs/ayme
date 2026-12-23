import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@ayme-dev/design-system/lib/utils";

// Stryker disable StringLiteral,ObjectLiteral: the variant table is styling data; a test would only repeat each class list.
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-[scale,background-color,border-color,color,box-shadow] duration-fast ease-out motion-safe:not-aria-disabled:active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 aria-disabled:cursor-default aria-disabled:opacity-70 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 focus-visible:outline-hidden focus-visible:border-ring focus-visible:ring-ring focus-visible:ring-2 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-xs hover:bg-primary/90",
        destructive:
          "bg-destructive text-white shadow-xs hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/60",
        outline:
          "border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground shadow-xs hover:bg-secondary/80",
        // Pressed is primary-tinted, since the hover colour is the neutral
        // one, and hover applies only while unpressed, so a pressed Button
        // still looks pressed under the pointer.
        ghost:
          "not-aria-pressed:hover:bg-accent not-aria-pressed:hover:text-accent-foreground dark:not-aria-pressed:hover:bg-accent/50 aria-pressed:bg-primary/10 aria-pressed:text-primary",
        // A ghost that stays grey until it is hovered, for the small controls
        // of a panel that the panel's content should outrank.
        quiet:
          "text-muted-foreground not-aria-pressed:hover:bg-muted not-aria-pressed:hover:text-foreground aria-pressed:bg-primary/10 aria-pressed:text-primary",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2 has-[>svg]:px-3",
        sm: "h-8 rounded-md gap-1.5 px-3 has-[>svg]:px-2.5",
        xs: "h-6 gap-1.5 rounded-md px-2 text-xs has-[>svg]:px-2.5",
        lg: "h-10 rounded-md px-6 has-[>svg]:px-4",
        icon: "size-9",
        // Pressed, it shrinks further: 0.97 of 28px is under a pixel.
        "icon-sm":
          "size-7 motion-safe:active:scale-95 [&_svg:not([class*='size-'])]:size-3.5",
        "icon-xs":
          "size-6 motion-safe:active:scale-95 [&_svg:not([class*='size-'])]:size-3.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);
// Stryker restore StringLiteral,ObjectLiteral

/**
 * `loading` turns the button off while what it started is under way. Unlike
 * with `disabled`, which it stands in for, the button keeps the focus and can
 * still show a tooltip that says what goes on. It fades less, so a spinner on it
 * can be seen. Give it one of its icon's size in the icon's place, so its
 * width stays.
 */
function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    loading?: boolean;
  }) {
  const Comp = asChild ? Slot.Root : "button";

  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
      {...(loading && {
        disabled: false,
        "aria-disabled": true,
        // Also keeps a submit button from sending its form.
        onClick: (event: React.MouseEvent) => event.preventDefault(),
      })}
    />
  );
}

export { Button, buttonVariants };
