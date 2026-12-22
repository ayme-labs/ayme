import { useCallback, useEffect, useMemo, useRef } from "react";

import { listRunnableTools } from "../tools/domain";
import { useLiveTools } from "../tools/infrastructure";
import { actionSignature, rootTargetPath } from "../page-model/infrastructure";
import {
  buildPageModel,
  indexMembers,
  type MemberIndex,
} from "../page-model/domain";
import { renderPomDefinitions } from "@ayme-dev/ayme/inspector";
import { buildStructureTree, emptyStructure } from "../structure/domain";
import { useHighlights } from "../navigation/infrastructure";
import { usePageLook } from "../shared/infrastructure";
import { useRuns } from "../runs/infrastructure";
import { itemsOf } from "./collectionItems";

/**
 * What the Inspector shows and does, composed from each slice's own reading
 * of the runtime and the page: the page look, the page model, the structure
 * the page model maps onto, the live tools, the runs and the highlights.
 * Components below the app take plain props.
 */
export function useInspectorRuntime() {
  // Highlights resolve paths as they show, against the latest page model.
  const latestMembers = useRef<MemberIndex>(undefined);
  const targetsOf = useCallback(
    (path: string) => latestMembers.current?.targets(path) ?? new Set<string>(),
    []
  );
  const highlight = useHighlights({ targetsOf });
  const inspector = usePageLook({ onLook: highlight.onLook });
  const { registeredPoms, pomDefinitions, toolInstances, refreshPageState } =
    inspector;
  const onRunSettled = useCallback(
    () => refreshPageState(),
    [refreshPageState]
  );
  // A Run's item is the one its Page Object id names in the latest look at the page.
  const latestStructure = useRef(emptyStructure);
  const latestCollectionItems = useRef(toolInstances);
  useEffect(() => {
    latestCollectionItems.current = toolInstances;
  }, [toolInstances]);
  const itemOf = useCallback(
    (toolName: string, id: string) =>
      latestMembers.current &&
      itemsOf(
        toolName,
        latestMembers.current,
        latestStructure.current,
        latestCollectionItems.current.get(toolName)
      ).find((item) => item.id === id),
    []
  );
  const { runs, waiting, invoke, clear } = useRuns({
    onSettled: onRunSettled,
    itemOf,
  });
  const tools = useLiveTools();

  const { projected, targetsByRef, ...pageState } = inspector.pageState;
  // The Model lens calls an action live while its tool is listed: while
  // its Page Object is on the page, available or not. Its run card says why
  // one is unavailable, as the Tools lens does.
  const pageModel = useMemo(
    () =>
      buildPageModel(
        registeredPoms,
        new Set(tools.map((tool) => tool.name)),
        pomDefinitions,
        actionSignature
      ),
    [registeredPoms, tools, pomDefinitions]
  );
  const members = useMemo(
    () => indexMembers(pageModel, rootTargetPath),
    [pageModel]
  );
  useEffect(() => {
    latestMembers.current = members;
  }, [members]);
  const structure = useMemo(
    () =>
      projected === undefined
        ? emptyStructure
        : buildStructureTree(projected, targetsByRef, members),
    [projected, targetsByRef, members]
  );
  useEffect(() => {
    latestStructure.current = structure;
  }, [structure]);
  const runnableTools = useMemo(
    () => listRunnableTools(registeredPoms, tools),
    [registeredPoms, tools]
  );

  const { hover, pin } = highlight;

  return {
    /** The Page Objects on the page and the Page Object Models it knows. */
    pageModel,
    /**
     * The page model by member path: what a member or group path stands
     * for, and the items a rooted action runs on.
     */
    members,
    /**
     * The tools the panel can run now, as the contract lists them,
     * available or not, each described as agents read it.
     */
    tools,
    /** The POM definition of `className`, as text. Captures no page state. */
    definitionText: (className: string) =>
      renderPomDefinitions(
        pomDefinitions.filter((definition) => definition.name === className)
      ),
    /**
     * The latest look at the page: the structure the page model maps onto,
     * which nobody sees.
     */
    pageState: { ...pageState, structure },
    /**
     * The page's two highlights: `hover` (dashed) for what the pointer is
     * over in the panel, `pin` (solid) for the selection. The app pins the
     * selection; lenses only hover.
     */
    highlight: { hover, pin, canHighlight: highlight.canHighlight },
    /**
     * Every registered Page Object tool once by name, and every other live
     * tool, as the run card runs them.
     */
    runnableTools,
    /**
     * A rooted action's items on the page, by its tool's name, each with
     * whether the action would run on it.
     */
    itemsOf: (toolName: string) =>
      itemsOf(toolName, members, structure, toolInstances.get(toolName)),
    /** Whether each rooted action would run on each of its items, by its tool's name. */
    toolInstances,
    /** The runs made from the panel, newest first. */
    runs,
    /** The runs made from the panel that the Tab has not started yet. */
    waiting,
    runTool: (...args: Parameters<typeof invoke>) => void invoke(...args),
    clearRuns: clear,
  };
}

export type InspectorRuntime = ReturnType<typeof useInspectorRuntime>;
