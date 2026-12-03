import type { ReactElement } from "react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@ayme-dev/design-system/components/tooltip";

/**
 * The tooltip of an icon-only control, or of a row whose state shows only in
 * its look. The control keeps its own accessible name; the tooltip shows a
 * pointer user what it says.
 */
export function Tip({
  label,
  children,
}: {
  label: string;
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
