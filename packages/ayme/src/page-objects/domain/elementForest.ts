// The accessibility subtrees of a tree's declared element children, each read
// on its own from Playwright's `locator.ariaSnapshot()`, as one tree: what a
// child's text is rendered from, and what two reads are reconciled by.
import {
  isSyntheticRef,
  StructuralNode,
  StructuralTree,
  SYNTHETIC_ROOT_REF,
  syntheticRef,
  type AriaRef,
} from "@ayme-dev/core/structural-observation";
import { nodeText } from "./elementText";

/**
 * An element of a declared child, by ayme's own ref, its aria snapshot, those
 * of the elements inside it to leave out, and those to keep inside these.
 */
export type ElementSnapshot = {
  ref: string;
  yaml: string;
  leftOut: readonly string[];
  kept: readonly string[];
};

/** Mints the refs of nodes Playwright's snapshot gave none. */
export type MintedRefs = { create(): AriaRef };

/** Refs for one registry's reads, never the same twice, so that two nodes of two reads that got one are never taken for one node. */
export function mintedRefs(): MintedRefs {
  let count = 0;
  return { create: () => syntheticRef(`tree${++count}`) };
}

/** An element's aria snapshot as a node of its own, without what it leaves out. */
function parsed(
  { ref, yaml, leftOut, kept }: ElementSnapshot,
  refs: MintedRefs
): StructuralNode | undefined {
  const node = nodeOf(ref, yaml, refs);
  if (!node || leftOut.length === 0) return node;
  const parts = (snapshots: readonly string[]) =>
    snapshots.flatMap((one) => {
      const part = nodeOf(ref, one, refs);
      return part?.ref === ref ? nodesIn(part) : (part ?? []);
    });
  return without(node, parts(leftOut), parts(kept));
}

const nodesIn = (node: StructuralNode) =>
  node.children.filter((child) => typeof child !== "string");

/** `node` without each of the parts `leftOut`, in whose place stand the parts `kept` it holds. */
function without(
  node: StructuralNode,
  leftOut: StructuralNode[],
  kept: StructuralNode[],
  isOut = false
): StructuralNode {
  return node.copy({
    children: node.children.flatMap((child): (StructuralNode | string)[] => {
      if (typeof child === "string") return isOut ? [] : [child];
      const out = isOut ? !take(kept, child) : take(leftOut, child);
      const rest = without(child, leftOut, kept, out);
      return out ? [...rest.children] : [rest];
    }),
  });
}

/** Takes the part that is `node` out of `parts`; false when none is. */
function take(parts: StructuralNode[], node: StructuralNode): boolean {
  const index = parts.findIndex((part) => isSame(part, node));
  if (index >= 0) parts.splice(index, 1);
  return index >= 0;
}

/**
 * Whether two nodes of two snapshots are one element. It keeps its ref from
 * one snapshot to the next; where Playwright gives none, as to an element that
 * takes no pointer events, two that read the same are as good as one.
 */
const isSame = (left: StructuralNode, right: StructuralNode) =>
  isSyntheticRef(left.ref)
    ? isSyntheticRef(right.ref) && nodeText(left) === nodeText(right)
    : left.ref === right.ref;

function nodeOf(
  ref: string,
  yaml: string,
  refs: MintedRefs
): StructuralNode | undefined {
  if (!yaml.trim()) return undefined;
  const top = yaml.split("\n").filter((line) => /^- /.test(line));
  if (top.length === 1 && !top[0]!.startsWith("- text:"))
    return StructuralTree.fromAriaSnapshotYaml(yaml, refs).root;
  // Text alone, or several nodes the element only wraps: the snapshot has no
  // line for the element itself.
  const wrapped = yaml.replace(/^/gm, "  ");
  return StructuralTree.fromAriaSnapshotYaml(
    `- generic [ref=${ref}]:\n${wrapped}`,
    refs
  ).root;
}

/**
 * The tree of `children`'s elements, grouped by the path of the child that
 * holds them, and the ref each element has in it, in the order given;
 * undefined for one its snapshot shows nothing of. An element several
 * children show, or one inside another's, is in it once.
 */
export function elementForest(
  children: readonly { path: string; elements: readonly ElementSnapshot[] }[],
  refs: MintedRefs
): { tree: StructuralTree; refs: (AriaRef | undefined)[][] } {
  const nodes = children.map(({ elements }) =>
    elements.map((element) => parsed(element, refs))
  );
  const below = new Set<AriaRef>();
  for (const node of nodes.flat())
    node?.walk((inside) => {
      if (inside !== node) below.add(inside.ref);
    });
  const placed = new Set<AriaRef>(below);
  const tree = new StructuralNode({
    ref: SYNTHETIC_ROOT_REF,
    role: "fragment",
    name: "",
    cursorPointer: false,
    children: children.map(
      ({ path }, index) =>
        new StructuralNode({
          ref: syntheticRef(`child_${path.replace(/\W/g, "_")}`),
          role: "generic",
          name: "",
          cursorPointer: false,
          children: nodes[index]!.flatMap((node) => {
            if (!node || placed.has(node.ref)) return [];
            placed.add(node.ref);
            return [node];
          }),
        })
    ),
  });
  return {
    tree: new StructuralTree(tree, refs),
    refs: nodes.map((of) => of.map((node) => node?.ref)),
  };
}
