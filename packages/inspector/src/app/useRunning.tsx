import { useState } from "react";

import { isPanelRun, type RunFocus, runScope } from "../runs/domain";
import { Runs } from "../runs/presentation";
import type { InspectorRuntime } from "./useInspectorRuntime";
import type { ViewState } from "./viewState";
import { RunsRegion } from "../panel/view";
import type { RenderRun, Selection } from "../navigation/domain";
import { argumentViolationsOf, schemaText } from "../tools/infrastructure";
import { RunCard } from "../tools/presentation";

/**
 * Running from the panel: the run slot's run card, and Runs scoped to the
 * selection. A run card shows the panel's own runs of its tool; its
 * last-success link shows that run in Runs. Whether
 * Runs is open and lists every run is part of the view state.
 */
export function useRunning(
  runtime: InspectorRuntime,
  selection: Selection,
  {
    view: { open, all: allRuns },
    onViewChange,
  }: {
    view: ViewState["runs"];
    onViewChange: (view: ViewState["runs"]) => void;
  }
) {
  const { runs, runnableTools, highlight, members } = runtime;
  const setAllRuns = (all: boolean) => onViewChange({ open, all });
  const setOpen = (open: boolean) => onViewChange({ open, all: allRuns });
  const [focus, setFocus] = useState<RunFocus>();

  const scope = runScope(selection, (path) =>
    members.within(path, { models: false })
  );
  const shownRuns = allRuns ? runs : runs.filter(scope.includes);

  const showRun = (runId: string) => {
    onViewChange({
      open: true,
      all: allRuns || !shownRuns.some((run) => run.id === runId),
    });
    setFocus({ runId, at: Date.now() });
  };

  const renderRun: RenderRun = ({ toolName, item, head }) => {
    const tool = runnableTools.get(toolName);
    if (!tool) return null;
    const items = tool.rooted ? runtime.itemsOf(toolName) : [];
    return (
      <RunCard
        key={`${toolName}|${item ?? ""}`}
        tool={tool}
        head={head}
        item={items.find((candidate) => candidate.path === item)}
        items={items}
        runs={runs.filter(
          (run) => run.toolName === toolName && isPanelRun(run)
        )}
        argumentViolations={argumentViolationsOf(tool)}
        schemaText={schemaText}
        onRun={(input, target) => runtime.runTool(toolName, input, target)}
        onShowRun={showRun}
        onHover={highlight.hover}
      />
    );
  };

  // SPIKE (one window): also handed out, for the region that lists the
  // recording's steps among the Runs.
  const runsInput = {
    runs: shownRuns,
    unscopedRuns: runs,
    scopeLabel: scope.label,
    allRuns,
    onAllRunsChange: setAllRuns,
    open,
    onOpenChange: setOpen,
    onClear: runtime.clearRuns,
    focus,
    onFocusShown: () => setFocus(undefined),
    onHover: highlight.hover,
    canHighlight: highlight.canHighlight,
  };
  const runsRegion = (
    <RunsRegion collapsed={!open}>
      <Runs {...runsInput} />
    </RunsRegion>
  );

  return { renderRun, runsRegion, runsInput };
}
