import type { StructureTree } from "../domain/structure";
import { memberResolves } from "../domain/memberSelection";
import type { Selection } from "../../navigation/domain";

/**
 * Whether a selection is stale, so the app sends it back to the page.
 * - The page is never stale.
 * - A member, judged only once the page state has been read, is stale when
 *   the page model knows it and no lens shows it, or when the page model
 *   doesn't know it and its path no longer resolves on the page. A known
 *   one's view says whether it is on the page. A model's child an earlier
 *   Inspector stored without its model is known, but no lens shows it, and
 *   so is a page's child while its page is gone: a page's id is its class
 *   name, so its child's path is the model's child's.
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
      (known(selection.path)
        ? !hasView
        : !memberResolves(structure, within(selection.path)))
    );
  return !hasView;
}
