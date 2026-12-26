import type { ReactElement, ReactNode } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ayme-dev/design-system/components/tooltip";

/**
 * The tooltip of an icon-only control, or of a row whose state shows only in
 * its look. The control keeps its own accessible name; the tooltip shows a
 * pointer user what it says. `off` keeps it closed without unmounting the
 * control, so a control whose state changes keeps its focus.
 * `description`, when given, is what assistive technology reads while it
 * shows, in place of the shorter label.
 */
function Tip({
  label,
  description,
  off = false,
  children,
}: {
  label: ReactNode;
  description?: string;
  off?: boolean;
  children: ReactElement;
}) {
  return (
    <Tooltip disabled={off}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent aria-label={description}>{label}</TooltipContent>
    </Tooltip>
  );
}

export { Tip };
