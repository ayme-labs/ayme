import type { StructureTree } from "../domain/structure";
import { memberResolves } from "../domain/memberSelection";
import type { Selection } from "../../navigation/domain";

/**
 * Whether a selection is stale, so the app sends it back to the page.
 * - The page is never stale.
 * - A member is stale when the page model no longer knows it and its path
 *   no longer resolves on the page, judged only once the page state has
 *   been read. One that is known but not on the page stays, since its view
 *   says it is not present. It needn't have a view.
 * - Anything else is stale when no lens can show it any more, e.g. a tool
 *   that is no longer live.
 */
export function isStaleSelection(
  selection: Selection,
  {
    hasView,
    structure,
    pageStateRead,
    within,
    known,
  }: {
    /** Whether some lens shows a view of the selection. */
    hasView: boolean;
    structure: StructureTree;
    pageStateRead: boolean;
    /** The paths of what a member path names and of everything inside it. */
    within: (path: string) => ReadonlySet<string>;
    /** Whether the page model knows a member, on the page or not. */
    known: (path: string) => boolean;
  }
) {
  if (selection.kind === "page") return false;
  if (selection.kind === "member")
    return (
      pageStateRead &&
      !known(selection.path) &&
      !memberResolves(structure, within(selection.path))
    );
  return !hasView;
}
