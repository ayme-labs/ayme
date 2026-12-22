import { cn } from "@ayme-dev/design-system/lib/utils";

import { NavItem } from "../../navigation/view";
import { QualifiedName } from "../../shared/view";
import { toolAvailability } from "../domain/availability";
import type { LiveTool } from "../domain/toolGroups";

/**
 * A tool in the Tools lens's list. Under the name of one that can't run, or
 * can on some of its items only, a second line says so.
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
  const { available, reason, sentence } = toolAvailability(tool);
  return (
    <NavItem
      // Named by the name whole: its two parts would read apart.
      aria-label={tool.name}
      // Destructive shows on the tool's page only; the name stands in for the
      // second line, so assistive technology hears both here.
      aria-description={
        [tool.destructive && "Destructive", sentence]
          .filter(Boolean)
          .join(". ") || undefined
      }
      // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
      className="h-auto min-h-7.5 flex-col items-start justify-center gap-0.5 py-1.25"
      selected={selected}
      onClick={onClick}
    >
      <QualifiedName
        name={tool.name}
        className={cn(
          // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
          "max-w-full font-mono text-xs",
          // Stryker disable next-line StringLiteral,ConditionalExpression,LogicalOperator,BooleanLiteral: Tailwind classes are styling, which no test reads.
          !available && "text-muted-foreground"
        )}
      />
      {sentence && (
        <span className="line-clamp-2 text-xs wrap-anywhere text-muted-foreground">
          {reason ?? sentence}
        </span>
      )}
    </NavItem>
  );
}
