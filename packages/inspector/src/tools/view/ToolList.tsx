import type { ReactNode } from "react";
import { BanIcon } from "lucide-react";

import { toolAvailability } from "../domain/availability";
import { groupByReason } from "../domain/reasonGroups";
import type { LiveTool } from "../domain/toolGroups";
import { ToolRow } from "./ToolRow";

/**
 * One group's tools. While some can't run, those that can come first, and
 * the others under the reason they can't, said once.
 */
export function ToolList({
  label,
  tools,
  selectedTool,
  onSelect,
}: {
  label: string;
  tools: readonly LiveTool[];
  selectedTool: string | undefined;
  onSelect: (name: string) => void;
}) {
  const { runs, refused } = groupByReason(tools, (tool) => {
    const { available, reason } = toolAvailability(tool);
    return { available, reason: reason ?? "For more than one reason" };
  });
  const rows = (listed: readonly LiveTool[]) =>
    listed.map((tool) => (
      <li key={tool.name} className="relative">
        <ToolRow
          tool={tool}
          selected={tool.name === selectedTool}
          onClick={() => onSelect(tool.name)}
        />
      </li>
    ));
  if (!refused.length) return <ul aria-label={label}>{rows(runs)}</ul>;
  return (
    <ul aria-label={label}>
      {runs.length > 0 && (
        <Verdict title={`Can run now · ${runs.length}`}>{rows(runs)}</Verdict>
      )}
      {refused.map(({ reason, members }) => (
        <Verdict
          key={reason}
          title={`Can't run · ${members.length}`}
          reason={reason}
        >
          {rows(members)}
        </Verdict>
      ))}
    </ul>
  );
}

/** Tools that stand the same way, under a heading that says how. */
function Verdict({
  title,
  reason,
  children,
}: {
  title: string;
  reason?: string;
  children: ReactNode;
}) {
  return (
    <li>
      <h4 className="mx-2 mt-2.5 mb-1 flex items-start gap-1.5 text-xs font-semibold">
        {reason && (
          <BanIcon
            className="mt-px size-3.5 flex-none text-muted-foreground"
            aria-hidden
          />
        )}
        <span className="flex min-w-0 flex-col wrap-anywhere">
          <span>{title}</span>
          {reason && (
            <span className="font-normal text-muted-foreground">{reason}</span>
          )}
        </span>
      </h4>
      <ul aria-label={reason ? `${title}: ${reason}` : title}>{children}</ul>
    </li>
  );
}
