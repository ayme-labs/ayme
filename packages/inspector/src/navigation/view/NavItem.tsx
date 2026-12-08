import type { ComponentProps, CSSProperties } from "react";

import { cn } from "@ayme-dev/design-system/lib/utils";

import { rowFocusRing, rowPress } from "../../shared/view";

export function NavItem({
  selected,
  depth = 0,
  className,
  ...props
}: ComponentProps<"button"> & { selected: boolean; depth?: number }) {
  return (
    <button
      type="button"
      aria-current={selected || undefined}
      className={cn(
        "flex h-7.5 w-full items-center gap-1.75 rounded-md pr-2 pl-(--indent) text-left hover:bg-muted",
        rowFocusRing,
        rowPress,
        selected && "bg-accent hover:bg-accent",
        className
      )}
      style={{ "--indent": `${8 + depth * 16}px` } as CSSProperties}
      {...props}
    />
  );
}
