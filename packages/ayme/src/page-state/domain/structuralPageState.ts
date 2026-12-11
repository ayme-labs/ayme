import {
  renderCompactStructuralNodeForest,
  projectStructuralNodeForest,
  type AriaRef,
  type ProjectedStructuralNodeForest,
  type StructuralTree,
} from "@ayme-dev/core/structural-observation";
import { pomRootMarkProjection, type PomRootMarks } from "./pomRootMarks";

export type { AriaRef };

/** Package-internal: typed data from a Page State Session capture. */
export type PageStateCapture = {
  readonly tree: StructuralTree;
  /**
   * The ref the tree shows, under the synthetic ref a probe or a reach named
   * the same element by before the capture marked it.
   */
  readonly renamed?: ReadonlyMap<string, string>;
};

/** One capture of the page: its tree and Page Object Root Marks. */
export type PageCapture = PageStateCapture & {
  /** The Page Object Root Marks of the tree's Page Object Roots, by ref. */
  readonly pomRootMarks: PomRootMarks;
};

/** A capture as the model is shown it. */
export type RenderedPageState = {
  readonly text: string;
  /** The projected forest `text` is rendered from: what the model is shown. */
  readonly projected: ProjectedStructuralNodeForest;
};

/** A capture: its tree, rendered text and the projected forest the text is rendered from. */
export type PageStateLook = PageCapture & RenderedPageState;

/**
 * The page state text of a capture, and the projected forest it renders.
 */
export function renderPageState({
  tree,
  pomRootMarks,
}: Pick<PageCapture, "tree" | "pomRootMarks">): RenderedPageState {
  const marks = pomRootMarkProjection(pomRootMarks);
  const projected = projectStructuralNodeForest(
    {
      roots: tree.getRootNodes(),
      structuralNode: marks.structuralNode,
      children: (node) => node.children,
    },
    {
      includeIdentity: false,
      includeStatus: false,
      prefixes: marks.prefixes,
      properties: marks.properties,
    }
  );
  return { text: renderCompactStructuralNodeForest(projected), projected };
}
