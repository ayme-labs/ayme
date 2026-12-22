import { cn } from "@ayme-dev/design-system/lib/utils";

import { NavItem } from "../../navigation/view";
import { QualifiedName } from "../../shared/view";
import { toolAvailability } from "../domain/availability";
import type { LiveTool } from "../domain/toolGroups";

/**
 * A tool in the Tools lens's list. The heading above it says why it can't
 * run; one that can on some of its items only shows on how many.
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
  return (
    <NavItem
      data-focus-key={tool.name}
      // Named by the name whole: its two parts would read apart.
      aria-label={tool.name}
      // Destructive shows on the tool's page only, and Tab passes the heading
      // by; assistive technology hears both here.
      aria-description={
        [tool.destructive && "Destructive", sentence]
          .filter(Boolean)
          .join(". ") || undefined
      }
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
      <span className="flex-none text-xs text-muted-foreground empty:hidden">
        {count}
      </span>
    </NavItem>
  );
}
