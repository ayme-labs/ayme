import type { PageElement } from "../domain/pageElements";
import { memberResolves } from "../domain/memberSelection";
import type { Selection } from "../../navigation/domain";

/**
 * Whether a selection is stale, so the app sends it back to the page.
 * - The page is never stale.
 * - A member, judged only once the page state has been read, is stale when
 *   the page model doesn't know it and its path no longer resolves on the
 *   page. A known one stays, on the page or not, but for a model's child an
 *   earlier Inspector stored without its model: no lens shows it. No lens
 *   shows a page's child either while its page is gone, but that one stays,
 *   since the page can come back.
 * - Anything else is stale when no lens can show it any more, e.g. a tool
 *   that is no longer live.
 */
export function isStaleSelection(
  selection: Selection,
  {
    hasView,
    elements,
    pageStateRead,
    within,
    known,
    ofPage,
  }: {
    /** Whether some lens shows a view of the selection. */
    hasView: boolean;
    /** The elements of the latest look. */
    elements: readonly PageElement[];
    pageStateRead: boolean;
    /** The paths of what a member path names and of everything inside it. */
    within: (path: string) => ReadonlySet<string>;
    /** Whether the page model knows a member, on the page or not. */
    known: (path: string) => boolean;
    /** Whether a member path starts at a registered page, on the page or not. */
    ofPage: (path: string) => boolean;
  }
) {
  if (selection.kind === "page") return false;
  if (selection.kind === "member")
    return (
      pageStateRead &&
      (known(selection.path)
        ? !hasView && !ofPage(selection.path)
        : !memberResolves(elements, within(selection.path)))
    );
  return !hasView;
}
