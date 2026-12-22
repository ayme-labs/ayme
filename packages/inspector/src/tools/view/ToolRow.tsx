import { BanIcon } from "lucide-react";

import { cn } from "@ayme-dev/design-system/lib/utils";

import { NavItem } from "../../navigation/view";
import { QualifiedName, Tip } from "../../shared/view";
import { toolAvailability } from "../domain/availability";
import type { LiveTool } from "../domain/toolGroups";

/**
 * A tool in the Tools lens's list. One that can run shows its name alone;
 * one that can't, or can on some of its items only, is marked, and its
 * tooltip says why. The mark changes nothing else, so the list stays still
 * while the page changes.
 */
export function ToolRow({
  tool,
  selected,
  onClick,
}: {
  tool: LiveTool;
  selected: boolean;
  onClick: () => void;
}) {
  const { available, count, sentence } = toolAvailability(tool);
  // Destructive shows on the tool's page only; assistive technology hears it in the list too.
  const description =
    [tool.destructive && "Destructive", sentence].filter(Boolean).join(". ") ||
    undefined;
  return (
    <Tip
      // Stryker disable next-line StringLiteral: a tooltip that is off shows no label.
      label={sentence ?? ""}
      description={description}
      off={!sentence}
    >
      <NavItem
        // Named by the name whole: its two parts would read apart.
        aria-label={tool.name}
        aria-description={description}
        selected={selected}
        onClick={onClick}
      >
        <QualifiedName
          name={tool.name}
          className={cn(
            // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
            "flex-1 font-mono text-xs",
            // Stryker disable next-line StringLiteral,ConditionalExpression,LogicalOperator,BooleanLiteral: Tailwind classes are styling, which no test reads.
            !available && "text-muted-foreground"
          )}
        />
        {!available && (
          <BanIcon
            className="size-3.5 flex-none text-muted-foreground"
            aria-hidden
          />
        )}
        {/* Stryker disable next-line LogicalOperator: without its span the count only loses its colour. */}
        {count && (
          <span className="flex-none text-xs text-muted-foreground">
            {count}
          </span>
        )}
      </NavItem>
    </Tip>
  );
}
