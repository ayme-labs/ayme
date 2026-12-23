import type { InspectorRootedInstance } from "@ayme-dev/ayme/inspector";

import { type MemberIndex, pathBelowPage } from "../page-model/domain";
import {
  type StructureNode,
  type StructureTree,
  structureRows,
} from "../structure/domain";
import type { CollectionItem } from "../runs/domain";

/**
 * A rooted action's items on the page, by its tool's name, in page
 * order, labelled by what they show, each with its Page Object id and the
 * look's `verdicts` on whether the action would run on it. A verdict is
 * matched by the ref of its element, the page state the structure was built
 * from, so an item that moved keeps its own. An item with no ref in the page
 * state is left out, as is one the look gives no id: the action could not be
 * told to run on it.
 */
export function itemsOf(
  toolName: string,
  members: MemberIndex,
  structure: StructureTree,
  verdicts: readonly InspectorRootedInstance[] = []
): CollectionItem[] {
  // Matching every item of a long list to the page is slow, and each look asks
  // again for the item of a Run whose item left the page.
  if (verdicts.length === 0) return [];
  const rows = [...structureRows(structure.roots)];
  const seen = new Set<string>();
  return members.toolInstances(toolName).flatMap((item) => {
    const node = rows.find(
      ({ node }) => node.ref !== undefined && node.members.includes(item.path)
    )?.node;
    if (node?.ref === undefined || seen.has(node.ref)) return [];
    seen.add(node.ref);
    const ref = node.ref;
    const verdict = verdicts.find((candidate) => candidate.ref === ref);
    if (!verdict) return [];
    return [
      {
        path: item.path,
        name: item.name,
        pathBelowPage: pathBelowPage(item, members),
        id: verdict.id,
        ref: node.ref,
        label: textOf(node),
        available: verdict.available,
        ...(verdict.reason === undefined ? {} : { reason: verdict.reason }),
      },
    ];
  });
}

/** What a node shows: its name, or else its first text. */
function textOf(node: StructureNode | undefined): string {
  if (!node) return "";
  if (node.name) return node.name;
  for (const child of node.children) {
    const text = textOf(child);
    if (text) return text;
  }
  return "";
}
