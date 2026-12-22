// SPIKE (one window), do not merge: what a Session's window adds to the
// Inspector so that it records too. The Inspector in a page gets none of
// it, and its build carries none of the Recorder: this file holds types
// and a context alone.
import { createContext, type ReactNode } from "react";

import type { RunsProps } from "../runs/presentation";

/** The two concepts the spike builds: B, "One timeline", and A, "Record
 * lens". */
export type OneWindowConcept = "timeline" | "lens";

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
};

export type OneWindow = {
  readonly concept: OneWindowConcept;
  /** In the header: the switch between the concepts, and in concept A
   * that a recording runs. */
  readonly header: (go: { toRecordLens: () => void }) => ReactNode;
  /** Concept B: what the region below the page shows in place of Runs. */
  readonly region?: (input: RegionInput) => ReactNode;
  /** Concept B: the region fills the window. */
  readonly maximized: boolean;
  /** Concept A: the Record lens's tree and its pane. */
  readonly lens?: { readonly tree: ReactNode; readonly pane: ReactNode };
};

export const OneWindowContext = createContext<OneWindow | null>(null);
