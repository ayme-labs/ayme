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

/**
 * An element of a declared child, by ayme's own ref, its aria snapshot, and
 * those of the elements inside it to leave out.
 */
export type ElementSnapshot = {
  ref: string;
  yaml: string;
  leftOut: readonly string[];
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
  { ref, yaml, leftOut }: ElementSnapshot,
  refs: MintedRefs
): StructuralNode | undefined {
  const node = nodeOf(ref, yaml, refs);
  // An element keeps its ref from one snapshot to the next, so the refs of
  // the snapshot of what to leave out are those it has in the element's.
  const out = new Set(leftOut.flatMap((one) => refsIn(one)));
  return node && out.size > 0 ? without(node, out) : node;
}

const refsIn = (yaml: string) =>
  [...yaml.matchAll(/\[ref=(\w+)\]/g)].map(([, ref]) => ref!);

function without(
  node: StructuralNode,
  out: ReadonlySet<string>
): StructuralNode {
  return node.copy({
    children: node.children.flatMap((child): (StructuralNode | string)[] =>
      typeof child === "string"
        ? [child]
        : out.has(child.ref)
          ? []
          : [without(child, out)]
    ),
  });
}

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
