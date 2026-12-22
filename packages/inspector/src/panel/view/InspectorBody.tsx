import type { CSSProperties, ReactNode, Ref } from "react";

import type { BodyLayout } from "../domain/regions";

/**
 * The panel's body: the navigator beside the detail pane, with Runs below
 * them, or as a third column when the panel is docked to the bottom. A
 * divider on each border between them resizes the navigator and Runs; the
 * one above Runs hides while Runs is collapsed.
 */
export function InspectorBodyView({
  layout,
  navigator,
  detail,
  runs,
  navigatorDivider,
  runsDivider,
  sizes,
  bodyRef,
  runsOnly = false,
}: {
  layout: BodyLayout;
  navigator: ReactNode;
  detail: ReactNode;
  runs: ReactNode;
  navigatorDivider: ReactNode;
  runsDivider: ReactNode;
  /** The regions' sizes as the CSS variables their own styles read. */
  sizes: CSSProperties;
  bodyRef: Ref<HTMLDivElement>;
  /** SPIKE (one window): the region below takes the whole body. */
  runsOnly?: boolean;
}) {
  return (
    <div
      ref={bodyRef}
      data-layout={layout}
      className="flex min-h-0 flex-1 flex-col data-[layout=bottom]:flex-row"
      style={sizes}
    >
      {/* Docked to the bottom, the navigator, its first child, grows no wider
          than `--navigator-max`. */}
      {!runsOnly && (
        <>
          <div className="flex min-h-0 min-w-0 flex-1 in-data-[layout=bottom]:[&>:first-child]:max-w-(--navigator-max)">
            {navigator}
            {navigatorDivider}
            {detail}
          </div>
          {runsDivider}
        </>
      )}
      {runs}
    </div>
  );
}

/** The detail pane: the view of what's selected. */
export function DetailPane({ children }: { children: ReactNode }) {
  return (
    <section
      aria-label="Selected"
      className="min-h-0 min-w-0 flex-1 overflow-auto px-4 pt-3.5 pb-4"
    >
      {children}
    </section>
  );
}

/**
 * The Runs region. Collapsed, it keeps only the timeline's header. It grows
 * no larger than `--runs-max`: no taller, or no wider as a column.
 */
export function RunsRegion({
  collapsed = false,
  label = "Runs",
  maximized = false,
  children,
}: {
  collapsed?: boolean;
  /** SPIKE (one window): the region's name when it lists more than Runs. */
  label?: string;
  /** SPIKE (one window): it fills the body, which shows nothing else. */
  maximized?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      data-collapsed={collapsed || undefined}
      data-maximized={maximized || undefined}
      className="flex h-runs max-h-(--runs-max) min-h-0 flex-none flex-col border-t bg-background data-maximized:h-auto data-maximized:max-h-none data-maximized:flex-1 data-maximized:border-t-0 data-collapsed:h-region-header in-data-[layout=bottom]:h-auto in-data-[layout=bottom]:max-h-none in-data-[layout=bottom]:w-runs-docked in-data-[layout=bottom]:max-w-(--runs-max) in-data-[layout=bottom]:border-t-0 in-data-[layout=bottom]:border-l in-data-[layout=bottom]:data-collapsed:w-runs-collapsed"
    >
      {children}
    </section>
  );
}
