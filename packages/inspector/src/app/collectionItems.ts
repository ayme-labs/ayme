import type { InspectorRootedInstance } from "@ayme-dev/ayme/inspector";

import { type MemberIndex, pathBelowPage } from "../page-model/domain";
import type { PageElement } from "../structure/domain";
import type { CollectionItem } from "../runs/domain";

/**
 * A rooted action's items on the page, by its tool's name, in page
 * order, labelled by what they show, each with its Page Object id and the
 * look's `verdicts` on whether the action would run on it. A verdict is
 * matched by the ref of its element, so an item that moved keeps its own. An
 * item with no element in the look is left out, as is one the look gives no
 * id: the action could not be told to run on it.
 */
export function itemsOf(
  toolName: string,
  members: MemberIndex,
  elements: readonly PageElement[],
  verdicts: readonly InspectorRootedInstance[] = []
): CollectionItem[] {
  // Matching every item of a long list to the page is slow, and each look asks
  // again for the item of a Run whose item left the page.
  if (verdicts.length === 0) return [];
  const seen = new Set<string>();
  return members.toolInstances(toolName).flatMap((item) => {
    const element = elements.find(({ members }) => members.includes(item.path));
    if (!element || seen.has(element.ref)) return [];
    const { ref, label } = element;
    seen.add(ref);
    const verdict = verdicts.find((candidate) => candidate.ref === ref);
    if (!verdict) return [];
    return [
      {
        path: item.path,
        name: item.name,
        pathBelowPage: pathBelowPage(item, members),
        id: verdict.id,
        ref,
        label,
        available: verdict.available,
        ...(verdict.reason === undefined ? {} : { reason: verdict.reason }),
      },
    ];
  });
}
