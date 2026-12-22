// SPIKE (one window), do not merge: what a Session's window adds to the
// Inspector so that it records too. The Inspector in a page gets none of
// it, and its build carries none of the Recorder: this file holds types
// and a context alone.
import { createContext, type ReactNode } from "react";

import type { RunsProps } from "../runs/presentation";

/** What the Inspector hands the region below the page. */
export type RegionInput = Pick<
  RunsProps,
  | "runs"
  | "unscopedRuns"
  | "scopeLabel"
  | "allRuns"
  | "onAllRunsChange"
  | "open"
  | "onOpenChange"
  | "onClear"
  | "focus"
  | "onFocusShown"
  | "onHover"
  | "canHighlight"
> & {
  /** The classes of the Page Objects the selection names; none when it
   * names the whole page. */
  scopeClasses?: ReadonlySet<string> | undefined;
  /** Selects the Page Objects of a class in the tree. */
  onPickClass: (className: string) => void;
  /** The page has Page Objects for the lenses above to show. */
  hasPageObjects: boolean;
};

export type OneWindow = {
  /** What the region below the page shows in place of Runs. */
  readonly region: (input: RegionInput) => ReactNode;
  /** Whether the region fills the window: by the person's choice, else
   * while a recording runs or the page has no Page Objects to show. */
  readonly maximized: (hasPageObjects: boolean) => boolean;
};

export const OneWindowContext = createContext<OneWindow | null>(null);
