import { useEffect, useState } from "react";

import { useInspectorRuntime } from "./useInspectorRuntime";
import { Empty } from "../shared/view";
import {
  inspectorClient,
  useInspectorState,
  useTabState,
} from "../shared/infrastructure";
import { InspectorRoot, useCopy } from "../shared/presentation";
import { Connections, DetailPane } from "../panel/view";
import {
  InspectorBody,
  InspectorShell,
  useDarkTheme,
  WindowShell,
} from "../panel/presentation";
import { useHostReservation, usePreferences } from "../panel/infrastructure";
import {
  type PageTree,
  webMcpOn,
  type WindowFullscreen,
} from "../panel/domain";
import {
  type Lens,
  type LensId,
  pageSelection,
  type Selection,
  selectionHighlight,
} from "../navigation/domain";
import { Navigator } from "../navigation/presentation";
import { isStaleSelection } from "../structure/application";
import { pageLens } from "../structure/presentation";
import { unfoldedOnPage } from "../structure/domain";
import { modelLens } from "../page-model/presentation";
import { knowsMember } from "../page-model/domain";
import { toolsLens } from "../tools/presentation";
import { shownTools } from "../tools/domain";
import { useRunning } from "./useRunning";
import { decodeViewState, viewStateKey, withSelection } from "./viewState";

/**
 * The Inspector: the runtime's data wired into the panel. It owns
 * the one selection the navigator, the detail pane and Runs share, and
 * keeps where the person was in it for the tab. `windowed` fills a window of
 * the Inspector's own, which a Session serves, in place of the dockable
 * panel; `fullscreen` is what an Agent App that shows that window offers.
 * No agent reaches a Session through WebMCP, so a window's header leaves out
 * the Connections pill that tells of it.
 */
export function InspectorApp({
  windowed = false,
  fullscreen,
}: {
  windowed?: boolean;
  fullscreen?: WindowFullscreen;
}) {
  const [preferences, updatePreferences] = usePreferences();
  const reserveHost = useHostReservation();
  const [viewState, setViewState] = useTabState(viewStateKey, decodeViewState);
  const { lens: activeLens, selection } = viewState;
  const setActiveLens = (lens: LensId) =>
    setViewState((current) => ({ ...current, lens }));
  const setSelection = (selection: Selection) =>
    setViewState((current) => withSelection(current, selection));
  // Like a node selection, unfolded chains name refs, so a reload drops them.
  const [unfoldedChains, setUnfoldedChains] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const { copied, copy } = useCopy();
  // A window whose Session told it no Tab, or nothing yet, holds no state.
  const client = inspectorClient();
  const state = useInspectorState(client);
  const heardNothing = state.revision === 0;
  const unserved = windowed && client.external && heardNothing;
  // WebMCP decides what the panel shows of what only its agents use: the
  // Browser and Custom Tools, the element tools among them, and the Page
  // Structure. With no page yet, none of it shows.
  const withWebMcp = !heardNothing && webMcpOn(state.publication);
  const pageTree: PageTree = withWebMcp ? preferences.pageTree : "objects";
  const runtime = useInspectorRuntime({
    structureVisible:
      activeLens === "page" &&
      pageTree === "structure" &&
      (windowed || !preferences.collapsed),
  });
  const dark = useDarkTheme(preferences.theme);
  const { renderRun, runsRegion } = useRunning(runtime, selection, {
    view: viewState.runs,
    onViewChange: (runs) => setViewState((current) => ({ ...current, runs })),
  });
  const live = shownTools(runtime.tools.live, withWebMcp);

  const lenses: Lens[] = [
    pageLens({
      tree: pageTree,
      ...(withWebMcp
        ? {
            onTreeChange: (tree: PageTree) =>
              updatePreferences({ pageTree: tree }),
          }
        : {}),
      // A window of its own is not on the page it shows, and does not know
      // its host.
      host: windowed ? "page" : window.location.host,
      pageModel: runtime.pageModel,
      pageTools: live
        .filter((tool) => tool.group === "agent")
        .map((tool) => tool.name),
      objectTree: viewState.objectTree,
      onObjectTreeChange: (objectTree) =>
        setViewState((current) => ({ ...current, objectTree })),
      structure: runtime.pageState.structure,
      capture: runtime.pageState,
      selection,
      onSelect: setSelection,
      onHover: runtime.highlight.hover,
      elementTools: withWebMcp ? runtime.elementTools : [],
      renderRun,
      unfoldedChains,
      onUnfoldedChainsChange: setUnfoldedChains,
    }),
    modelLens({
      pageModel: runtime.pageModel,
      selection,
      onSelect: setSelection,
      onHover: runtime.highlight.hover,
      renderRun,
    }),
    toolsLens({
      tools: live,
      definitionText: runtime.definitionText,
      selection,
      onSelect: setSelection,
      renderRun,
    }),
  ];
  // One pin, and it is the selection: the solid highlight follows it.
  const pinKey = JSON.stringify(pinTarget(lenses, selection) ?? null);
  const { pin } = runtime.highlight;
  useEffect(() => pin(JSON.parse(pinKey) ?? undefined), [pin, pinKey]);

  const viewOf = (selected: Selection) =>
    lenses
      .map((lens) => lens.detail(selected))
      .find((view) => view !== undefined);
  const view = viewOf(selection);
  // A stale selection goes back to the page. This render already shows the
  // page; the effect makes it the selection. A selection restored after a
  // reload waits for the first look at the page, until what it names is
  // there.
  const pageStateRead = runtime.pageState.capturedAt !== undefined;
  // Unfolded chains whose outermost wrapper left the page are forgotten,
  // once the page has been read.
  const { structure } = runtime.pageState;
  useEffect(() => {
    if (pageStateRead)
      setUnfoldedChains((current) => unfoldedOnPage(current, structure.roots));
  }, [pageStateRead, structure]);
  const stale = isStaleSelection(selection, {
    hasView: view !== undefined,
    structure: runtime.pageState.structure,
    pageStateRead,
    within: (path) => runtime.members.within(path),
    known: (path) => knowsMember(runtime.pageModel, path),
  });
  useEffect(() => {
    if (stale && pageStateRead)
      setViewState((current) => ({ ...current, selection: pageSelection }));
  }, [stale, pageStateRead, setViewState]);
  const detail = unserved ? (
    <Empty>
      This Session has no Tab open. Once a tab is open in its browser, the
      Inspector shows it.
    </Empty>
  ) : (
    ((stale ? viewOf(pageSelection) : view) ?? (
      <Empty>Nothing to show for this selection.</Empty>
    ))
  );

  const inspectorBody = (
    <InspectorBody
      layout={windowed ? "bottom" : preferences.layout}
      navigator={
        <Navigator
          lenses={lenses}
          searchPlaceholder={
            pageTree === "structure"
              ? "Search objects, actions, refs"
              : "Search objects, actions"
          }
          activeLens={activeLens}
          onLensChange={setActiveLens}
          onSelect={setSelection}
          onHover={runtime.highlight.hover}
        />
      }
      detail={<DetailPane>{detail}</DetailPane>}
      runs={runsRegion}
      regions={preferences.regions}
      onRegionsChange={(regions) => updatePreferences({ regions })}
    />
  );

  return (
    <InspectorRoot dark={dark}>
      {windowed ? (
        <WindowShell
          theme={preferences.theme}
          onThemeChange={(theme) => updatePreferences({ theme })}
          fullscreen={fullscreen}
        >
          {inspectorBody}
        </WindowShell>
      ) : (
        <InspectorShell
          preferences={preferences}
          onPreferencesChange={updatePreferences}
          reserveHost={reserveHost}
          status={
            <Connections
              webMCP={runtime.tools.publication}
              tools={live}
              onCopy={copy}
              copied={copied}
            />
          }
        >
          {inspectorBody}
        </InspectorShell>
      )}
    </InspectorRoot>
  );
}

/** The selection's solid highlight: its lens's, or the default one. */
function pinTarget(lenses: readonly Lens[], selection: Selection) {
  for (const lens of lenses) {
    const target = lens.selectionHighlight?.(selection);
    if (target) return target;
  }
  return selectionHighlight(selection);
}
