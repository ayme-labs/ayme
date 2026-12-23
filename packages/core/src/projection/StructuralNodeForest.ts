import type { StructuralChild, StructuralNode } from "../tree/StructuralNode";
import type { StructuralNodeForestSource } from "./StructuralProjection";

/**
 * A forest source that can also rebuild one of its nodes with other children.
 * {@link StructuralNodeForest.filter} needs nothing else.
 */
export type StructuralNodeForestAdapter<TNode> =
  StructuralNodeForestSource<TNode> &
    Readonly<{
      /**
       * A copy of `node` whose children are `children`, of the same node type.
       * `children(withChildren(node, list))` must report `list`.
       */
      withChildren(node: TNode, children: readonly (TNode | string)[]): TNode;
    }>;

/**
 * Decides whether `filter` keeps one node. `entry` is the node as the forest
 * holds it; `node` is the adapter's `structuralNode(entry)`.
 */
export type StructuralNodePredicate<TNode> = (
  entry: TNode,
  node: StructuralNode
) => boolean;

/**
 * A forest of structural nodes as a model is shown it. It is a derived view:
 * the `StructuralTree` stays the complete reconciled fact, and `filter` returns
 * a new forest of the same node type, which feeds `projectStructuralNodeForest`
 * unchanged. `filter` is its only operation because the recorder's Change Tree
 * text is the only code that narrows a forest.
 */
export class StructuralNodeForest<
  TNode,
> implements StructuralNodeForestSource<TNode> {
  readonly roots: readonly (TNode | string)[];

  constructor(
    private readonly adapter: StructuralNodeForestAdapter<TNode>,
    roots: readonly (TNode | string)[] = adapter.roots
  ) {
    this.roots = Object.freeze([...roots]);
  }

  children(node: TNode): readonly (TNode | string)[] {
    return this.adapter.children(node);
  }

  structuralNode(node: TNode): StructuralNode {
    return this.adapter.structuralNode(node);
  }

  compact(node: TNode): boolean {
    return this.adapter.compact?.(node) ?? false;
  }

  withChildren(node: TNode, children: readonly (TNode | string)[]): TNode {
    return this.adapter.withChildren(node, children);
  }

  /** Keeps matching nodes; a non-matching node is dropped with its whole subtree. */
  filter(
    predicate: StructuralNodePredicate<TNode>
  ): StructuralNodeForest<TNode> {
    const visit = (child: TNode | string): (TNode | string)[] => {
      if (typeof child === "string") return [child];
      if (!predicate(child, this.structuralNode(child))) return [];
      return [this.rebuild(child, this.children(child).flatMap(visit))];
    };
    return this.derive(this.roots.flatMap(visit));
  }

  private derive(
    roots: readonly (TNode | string)[]
  ): StructuralNodeForest<TNode> {
    return new StructuralNodeForest(this.adapter, roots);
  }

  /** The node itself when its children are unchanged, so untouched nodes keep their identity. */
  private rebuild(node: TNode, children: readonly (TNode | string)[]): TNode {
    const current = this.children(node);
    const unchanged =
      current.length === children.length &&
      current.every((child, index) => child === children[index]);
    return unchanged ? node : this.withChildren(node, children);
  }
}

/** The forest over structural nodes themselves, such as a tree's root nodes. */
export function structuralNodeForest(
  roots: readonly StructuralChild[]
): StructuralNodeForest<StructuralNode> {
  return new StructuralNodeForest<StructuralNode>({
    roots,
    children: (node) => node.children,
    structuralNode: (node) => node,
    withChildren: (node, children) => node.copy({ children: [...children] }),
  });
}
