import type { ReactNode } from "react";

import type { HighlightTarget } from "./highlight";
import type { Selection } from "./selection";

// SPIKE (one window): "record" is concept A's lens, in a Session's window.
export type LensId = "page" | "model" | "tools" | "record";

/** One thing search can find. Picking it selects it and shows its lens. */
export type SearchEntry = {
  /** Unique across all lenses. */
  key: string;
  /** What it is, e.g. "Object", "POM", "Action", "Child" or "Ref". */
  kind: string;
  label: string;
  description?: string;
  selection: Selection;
  /** The lens that shows the selection, when not the one the entry is from. */
  lens?: LensId;
  /** What the page highlights (dashed) while the entry is hovered. */
  highlight?: HighlightTarget;
  /** Shorthand for `highlight: { path }`. */
  highlightPath?: string;
};

/**
 * What a lens contributes to the panel: its tree in the navigator, what
 * search finds through it, and the detail view for each selection it owns.
 */
export type Lens = {
  id: LensId;
  label: string;
  tree: ReactNode;
  /** A control of its tree, beside search while the lens shows. */
  control?: ReactNode;
  searchEntries: readonly SearchEntry[];
  /** The detail view of a selection this lens owns; undefined otherwise. */
  detail: (selection: Selection) => ReactNode | undefined;
  /**
   * What the page highlights (solid) while a selection this lens owns is
   * selected, when it isn't what `selectionHighlight` gives.
   */
  selectionHighlight?: (selection: Selection) => HighlightTarget | undefined;
};
