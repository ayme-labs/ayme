import { useState, type ReactElement } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ayme-dev/design-system/components/tooltip";

/**
 * The tooltip of an icon-only control, or of a row whose state shows only in
 * its look. The control keeps its own accessible name; the tooltip shows a
 * pointer user what it says. `off` keeps it from opening without
 * unmounting it, so a control whose state changes keeps its focus.
 * `description`, when given, is what assistive technology reads while it is
 * open, in place of the shorter label.
 */
export function Tip({
  label,
  description,
  off = false,
  children,
}: {
  label: string;
  description?: string;
  off?: boolean;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open && !off} onOpenChange={setOpen}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent aria-label={description}>{label}</TooltipContent>
    </Tooltip>
  );
}
