import { BracesIcon } from "lucide-react";

import { cn } from "@ayme-dev/design-system/lib/utils";

import type { PageObjectModel } from "../domain/pageModel";
import { QualifiedName, rowFocusRing, rowPress } from "../../shared/view";
import type { Selection } from "../../navigation/domain";
import { Missing } from "../view/Missing";

/**
 * The Model lens's tree: the Page Object Models the page knows. A model
 * with no Page Object on the page is muted, and says so when hovered.
 */
export function ModelList({
  models,
  selection,
  onPickModel,
}: {
  models: readonly PageObjectModel[];
  selection: Selection;
  onPickModel: (className: string) => void;
}) {
  // A child pinned on a model's page shows that model as the selected one.
  const selectedModel =
    selection.kind === "model"
      ? selection.className
      : selection.kind === "member"
        ? selection.model
        : undefined;
  return (
    <ul aria-label="Page object models">
      {models.map((model) => {
        const live = model.instancePaths.length > 0;
        const selected = model.className === selectedModel;
        return (
          <li key={model.className}>
            <Missing live={live}>
              <button
                type="button"
                aria-label={model.className}
                aria-description={live ? undefined : "Not present"}
                aria-current={selected || undefined}
                className={cn(
                  // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
                  "flex h-7.5 w-full items-center gap-1.75 rounded-md px-2 text-left hover:bg-muted",
                  rowFocusRing,
                  rowPress,
                  selected && "bg-accent hover:bg-accent"
                )}
                onClick={() => onPickModel(model.className)}
              >
                <BracesIcon
                  className={cn(
                    // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
                    "size-3.5 flex-none text-muted-foreground",
                    !live && "text-muted-foreground/60"
                  )}
                  aria-hidden
                />
                <QualifiedName
                  name={model.className}
                  className={cn(
                    // Stryker disable next-line StringLiteral: Tailwind classes are styling, which no test reads.
                    "font-mono text-xs",
                    !live && "text-muted-foreground"
                  )}
                />
              </button>
            </Missing>
          </li>
        );
      })}
    </ul>
  );
}
