import type {
  ProjectedStructuralNode,
  ProjectedStructuralNodeForest,
} from "@ayme-dev/ayme/inspector";

import { indexMembers, type MemberIndex } from "../../page-model/domain";

/**
 * The structure model: the Structural Page State of the Inspector's latest
 * look, which nobody sees, each node tagged with the Page Object members
 * whose element it is, so a member's items and a Run's member can be found
 * on the page.
 */
export type StructureNode = {
  /** The node's Structural Ref. Text has none. */
  ref?: string;
  /** The accessible role: "generic" when the page state names none, "text" for text. */
  role: string;
  /** The accessible name, or the text itself. */
  name: string;
  /**
   * Every Page Object member whose element this node is, by path, in the
   * registry's order: e.g. both "ListPage.items[1]" and "ListPage.entries[1]"
   * when two collections hold the same element. A Page Object's root is the
   * Page Object.
   */
  members: readonly string[];
  children: StructureNode[];
};

// Stryker disable next-line ObjectLiteral,ArrayDeclaration: a mutant here breaks loading the module, which fails every importing test file but counts as no failed test for Stryker's Vitest runner.
// An empty page model has no Page Object whose root target a path could name.
const noMembers = indexMembers({ objects: [], models: [] }, (path) => path);

export type StructureTree = {
  roots: readonly StructureNode[];
};

export const emptyStructure: StructureTree = { roots: [] };

/**
 * The tree of the projected page state, each node tagged with the members
 * whose element its ref is.
 */
export function buildStructureTree(
  projected: ProjectedStructuralNodeForest,
  /** The registry targets' paths whose element each ref is, by ref. */
  targetsByRef: ReadonlyMap<string, readonly string[]>,
  /** The page model's members, which the targets are. */
  index: MemberIndex = noMembers
): StructureTree {
  const build = (entry: ProjectedStructuralNode | string): StructureNode => {
    if (typeof entry === "string") return textNode(entry);
    const members = new Set(
      // Stryker disable next-line ArrayDeclaration: a made-up target is no member the index has, so it is dropped either way.
      (targetsByRef.get(entry.ref) ?? []).flatMap(
        (target) => index.member(target)?.path ?? []
      )
    );
    return {
      ref: entry.ref,
      role: entry.role,
      name: entry.name,
      members: [...members],
      children: entry.children.map(build),
    };
  };
  return { roots: projected.roots.map(build) };
}

/** A node as a row of the tree, depth first, with its depth from a root. */
export type StructureRow = { node: StructureNode; depth: number };

/** Every node of the tree, depth first, the way the page state lists them. */
export function* structureRows(
  nodes: readonly StructureNode[],
  depth = 0
): Generator<StructureRow> {
  for (const node of nodes) {
    yield { node, depth };
    yield* structureRows(node.children, depth + 1);
  }
}

function textNode(text: string): StructureNode {
  return { role: "text", name: text, members: [], children: [] };
}
