// The accessibility subtrees of a tree's declared element children, each read
// on its own from Playwright's `locator.ariaSnapshot()`, as one tree: what a
// child's text is rendered from, and what two reads are reconciled by.
import {
  StructuralNode,
  StructuralTree,
  SYNTHETIC_ROOT_REF,
  syntheticRef,
  type AriaRef,
} from "@ayme-dev/core/structural-observation";

/** An element of a declared child, by ayme's own ref, and its aria snapshot. */
export type ElementSnapshot = { ref: string; yaml: string };

/** Mints the refs of nodes Playwright's snapshot gave none. */
export type MintedRefs = { create(): AriaRef };

/** Refs for one registry's reads, never the same twice, so that two nodes of two reads that got one are never taken for one node. */
export function mintedRefs(): MintedRefs {
  let count = 0;
  return { create: () => syntheticRef(`tree${++count}`) };
}

/** `yaml`, the aria snapshot of the element ayme names `ref`, as a node of its own. */
function parsed(
  { ref, yaml }: ElementSnapshot,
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
