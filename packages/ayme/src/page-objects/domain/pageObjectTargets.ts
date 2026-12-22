// SPIKE (recorder Page Objects): who holds each element of a read's capture,
// so a Recorder can say which Page Object member a step's target is. The
// Recorder and the Session give an element different refs (#1517), so the
// Recorder finds its target here by its role, its name and its place among
// the elements with that role and name, which both list in the page's order.

import type { AriaRef } from "@ayme-dev/core/structural-observation";
import type {
  PageObjectTreeNode,
  PageObjectTreeRead,
} from "./pageObjectTreeText";

/** Who holds each node of a capture, in the capture's order. */
export type PageObjectTargets = {
  /** The holders the nodes name by index: `Class.member (po1)` for a
   * member's element, `inside Class.member (po1)` under one, and
   * `inside Class (po1), under no member` under a Page Object Root alone. */
  readonly owners: readonly string[];
  /** Each node's role, name and holder; -1 for one outside every Page Object. */
  readonly nodes: readonly (readonly [string, string, number])[];
};

export function pageObjectTargets(read: PageObjectTreeRead): PageObjectTargets {
  const members = new Map<string, string>();
  const roots = new Map<string, string>();
  const note = (node: PageObjectTreeNode) => {
    const id = node.id ? ` (${node.id})` : "";
    const root = read.roots?.get(node);
    if (root !== undefined) roots.set(root, `${node.className}${id}`);
    for (const child of node.children) {
      if (child.kind === "elements")
        for (const { ref } of child.elements)
          members.set(ref, `${node.className}.${child.name}${id}`);
      else if (child.kind === "object") note(child.object);
      else if (child.kind === "objects") child.objects.forEach(note);
    }
  };
  read.objects.forEach(note);

  const owners: string[] = [];
  const indexes = new Map<string, number>();
  const indexOf = (owner: string) => {
    let index = indexes.get(owner);
    if (index === undefined) {
      index = owners.push(owner) - 1;
      indexes.set(owner, index);
    }
    return index;
  };
  const ownerOf = (ref: AriaRef): number => {
    const own = members.get(ref);
    if (own !== undefined) return indexOf(own);
    // The nearest holder wins: a member's element, or a Page Object Root.
    for (const at of [
      ref,
      ...read.tree.getAncestorsOf(ref).map((a) => a.ref),
    ]) {
      const member = at === ref ? undefined : members.get(at);
      if (member !== undefined) return indexOf(`inside ${member}`);
      const root = roots.get(at);
      if (root !== undefined) return indexOf(`inside ${root}, under no member`);
    }
    return -1;
  };
  const nodes: [string, string, number][] = [];
  read.tree.walk((node) => {
    nodes.push([node.role, node.name, ownerOf(node.ref)]);
  });
  return { owners, nodes };
}
