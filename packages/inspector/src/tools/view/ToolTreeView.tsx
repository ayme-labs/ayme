import type { Ref } from "react";
import { GlobeIcon, WrenchIcon, ZapIcon, type LucideIcon } from "lucide-react";

import type { ListedGroup, ToolGroupListing } from "../domain/toolGroups";
import { ToolList } from "./ToolList";

/** Each group's icon, once on its title rather than on every row. */
const groupIcons: Record<ListedGroup, LucideIcon> = {
  pageObject: ZapIcon,
  webmcp: GlobeIcon,
  agent: WrenchIcon,
};

/** The live tools, by the group each comes from. */
export function ToolTreeView({
  container,
  listed,
  selectedTool,
  onSelect,
}: {
  container: Ref<HTMLDivElement>;
  listed: readonly ToolGroupListing[];
  selectedTool: string | undefined;
  onSelect: (name: string) => void;
}) {
  return (
    <div ref={container} className="flex flex-col">
      {listed.map(({ group, label, tools }) => {
        const Icon = groupIcons[group];
        return (
          <section key={group} aria-labelledby={`tool-group-${group}`}>
            <h3
              id={`tool-group-${group}`}
              className="mx-2 mt-3.5 mb-1 flex items-center gap-1.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase"
            >
              <Icon className="size-3.5 flex-none" aria-hidden />
              {label} · {tools.length}
            </h3>
            <ToolList
              label={label}
              tools={tools}
              selectedTool={selectedTool}
              onSelect={onSelect}
            />
          </section>
        );
      })}
    </div>
  );
}
