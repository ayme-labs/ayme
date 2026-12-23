import { InfoIcon } from "lucide-react";

import { cn } from "@ayme-dev/design-system/lib/utils";

/**
 * What ayme says under a failed Run's error of why it failed: its own line,
 * apart from the error by a rule, in muted text, where an icon and the rule
 * mark it as ayme's, in forced colors too.
 */
export function RunNote({
  note,
  className,
}: {
  note: string | undefined;
  className?: string;
}) {
  if (note === undefined) return null;
  return (
    <p
      role="note"
      aria-label="Note"
      className={cn(
        // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
        "flex gap-2 border-t pt-2 text-xs text-muted-foreground",
        className
      )}
    >
      <InfoIcon aria-hidden className="mt-px size-3.5 shrink-0" />
      <span>{note}</span>
    </p>
  );
}
