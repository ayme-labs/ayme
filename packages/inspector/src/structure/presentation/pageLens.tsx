import type {
  Lens,
  OnHover,
  RenderRun,
  Selection,
} from "../../navigation/domain";
import type { ObjectTree, PageModel } from "../../page-model/domain";
import { pageObjects } from "../../page-model/presentation";

/**
 * The Page lens: the Page Objects on the page under the page itself. Search
 * finds what the tree shows. It owns the page, object and child selections.
 * Hovering a row highlights it on the page; the app highlights the selected
 * one.
 */
export function pageLens({
  host,
  pageModel,
  pageTools,
  objectTree,
  onObjectTreeChange,
  selection,
  onSelect,
  onHover,
  renderRun,
}: {
  /** The page's host, e.g. localhost:5173. */
  host: string;
  pageModel: PageModel;
  /** The page-wide tools the page's detail runs, e.g. page_objects. */
  pageTools?: readonly string[];
  /** How the object tree is opened up, which the tab keeps. */
  objectTree: ObjectTree;
  onObjectTreeChange: (objectTree: ObjectTree) => void;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  onHover: OnHover;
  renderRun: RenderRun;
}): Lens {
  const objects = pageObjects({
    host,
    pageModel,
    pageTools,
    selection,
    onSelect,
    onHover,
    renderRun,
    objectTree,
    onObjectTreeChange,
  });
  return {
    id: "page",
    label: "Page",
    tree: objects.tree,
    searchEntries: objects.searchEntries,
    detail: objects.detail,
  };
}
