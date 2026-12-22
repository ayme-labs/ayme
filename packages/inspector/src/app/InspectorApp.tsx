import { useContext, useEffect } from "react";

import { useInspectorRuntime } from "./useInspectorRuntime";
import { Empty } from "../shared/view";
import {
  inspectorClient,
  useInspectorState,
  useTabState,
} from "../shared/infrastructure";
import { InspectorRoot } from "../shared/presentation";
import { DetailPane, RunsRegion } from "../panel/view";
import {
  InspectorBody,
  InspectorShell,
  useDarkTheme,
  WindowShell,
} from "../panel/presentation";
import { useHostReservation, usePreferences } from "../panel/infrastructure";
import { type Layout, type WindowFullscreen } from "../panel/domain";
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
import { modelLens } from "../page-model/presentation";
import { knowsMember, walk } from "../page-model/domain";
import { toolsLens } from "../tools/presentation";
import { OneWindowContext } from "./oneWindowContext";
import { useRunning } from "./useRunning";
import { decodeViewState, viewStateKey, withSelection } from "./viewState";

/**
 * The Inspector: the runtime's data wired into the panel. It owns
 * the one selection the navigator, the detail pane and Runs share, and
 * keeps where the person was in it for the tab. `windowed` fills a window of
 * the Inspector's own, which a Session serves, in place of the dockable
 * panel; `fullscreen` is what an Agent App that shows that window offers.
 * `layout` is where the panel sits until the person chooses a layout on
 * this site.
 */
export function InspectorApp({
  windowed = false,
  fullscreen,
  layout,
}: {
  windowed?: boolean;
  fullscreen?: WindowFullscreen;
  layout?: Layout;
}) {
  const [preferences, updatePreferences] = usePreferences(layout);
  const reserveHost = useHostReservation();
  const [viewState, setViewState] = useTabState(viewStateKey, decodeViewState);
  // SPIKE (one window): a Session's window records too; null anywhere else.
  const oneWindow = useContext(OneWindowContext);
  const { selection } = viewState;
  // The Record lens is concept A's: with it gone, its tab shows the page's.
  const activeLens =
    viewState.lens === "record" && !oneWindow?.lens ? "page" : viewState.lens;
  const setActiveLens = (lens: LensId) =>
    setViewState((current) => ({ ...current, lens }));
  const setSelection = (selection: Selection) =>
    setViewState((current) => withSelection(current, selection));
  // A window whose Session told it no Tab, or nothing yet, holds no state.
  const client = inspectorClient();
  const state = useInspectorState(client);
  const heardNothing = state.revision === 0;
  const unserved = windowed && client.external && heardNothing;
  const runtime = useInspectorRuntime();
  const dark = useDarkTheme(preferences.theme);
  const { renderRun, runsRegion, runsInput } = useRunning(runtime, selection, {
    view: viewState.runs,
    onViewChange: (runs) => setViewState((current) => ({ ...current, runs })),
  });
  const live = runtime.tools;

  const lenses: Lens[] = [
    pageLens({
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
      selection,
      onSelect: setSelection,
      onHover: runtime.highlight.hover,
      renderRun,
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
  if (oneWindow?.lens)
    lenses.push({
      id: "record",
      label: "Record",
      tree: oneWindow.lens.tree,
      searchEntries: [],
      detail: () => undefined,
    });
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
  // An earlier Inspector stored a child Page Object as a member: it becomes
  // that Page Object's selection, so the tree and Runs name it too.
  const storedPart =
    selection.kind === "member" &&
    selection.model === undefined &&
    [...walk(runtime.pageModel.objects)].some(
      (node) => node.path === selection.path
    )
      ? selection.path
      : undefined;
  useEffect(() => {
    if (storedPart !== undefined)
      setViewState((current) => ({
        ...current,
        selection: { kind: "object", path: storedPart },
      }));
  }, [storedPart, setViewState]);
  // SPIKE (one window): the classes of the Page Objects the selection
  // names, which scope the recording's steps as the selection scopes Runs.
  const objectAt = (path: string) =>
    [...walk(runtime.pageModel.objects)].find((node) => node.path === path);
  const scopeClasses =
    selection.kind === "page"
      ? undefined
      : new Set(
          [
            selection.kind === "object"
              ? objectAt(selection.path)?.className
              : selection.kind === "model"
                ? selection.className
                : selection.kind === "tool"
                  ? selection.name.split(".")[0]
                  : (selection.model ??
                    objectAt(selection.path.replace(/\.[^.]*$/, ""))
                      ?.className),
          ].filter((name): name is string => name !== undefined)
        );
  const pickClass = (className: string) => {
    const object = [...walk(runtime.pageModel.objects)].find(
      (node) => node.className === className && node.kind !== "collection"
    );
    setViewState((current) => ({
      ...withSelection(
        current,
        object
          ? { kind: "object", path: object.path }
          : { kind: "model", className }
      ),
      lens: object ? "page" : "model",
    }));
  };
  const region = oneWindow?.region ? (
    <RunsRegion
      label="Activity"
      collapsed={!viewState.runs.open}
      maximized={oneWindow.maximized}
    >
      {oneWindow.region({
        ...runsInput,
        scopeClasses,
        onPickClass: pickClass,
      })}
    </RunsRegion>
  ) : (
    runsRegion
  );

  const detail = unserved ? (
    <Empty>
      This Session has no Tab open. Once a tab is open in its browser, the
      Inspector shows it.
    </Empty>
  ) : activeLens === "record" && oneWindow?.lens ? (
    oneWindow.lens.pane
  ) : (
    ((stale ? viewOf(pageSelection) : view) ?? (
      <Empty>Nothing to show for this selection.</Empty>
    ))
  );

  const inspectorBody = (
    <InspectorBody
      layout={windowed ? "window" : preferences.layout}
      navigator={
        <Navigator
          lenses={lenses}
          searchPlaceholder="Search objects, actions"
          activeLens={activeLens}
          onLensChange={setActiveLens}
          onSelect={setSelection}
          onHover={runtime.highlight.hover}
        />
      }
      detail={<DetailPane>{detail}</DetailPane>}
      runs={region}
      runsOnly={oneWindow?.maximized === true}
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
          headerExtra={oneWindow?.header({
            toRecordLens: () => setActiveLens("record"),
          })}
        >
          {inspectorBody}
        </WindowShell>
      ) : (
        <InspectorShell
          preferences={preferences}
          onPreferencesChange={updatePreferences}
          reserveHost={reserveHost}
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
