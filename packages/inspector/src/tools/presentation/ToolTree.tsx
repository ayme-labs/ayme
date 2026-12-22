import type { ComponentProps } from "react";

import { useKeptFocus } from "../../shared/presentation";
import { ToolTreeView } from "../view/ToolTreeView";

/** The Tools lens's tree; a tool that moves between groups keeps its focus. */
export function ToolTree(
  props: Omit<ComponentProps<typeof ToolTreeView>, "container">
) {
  return <ToolTreeView {...props} container={useKeptFocus<HTMLDivElement>()} />;
}
