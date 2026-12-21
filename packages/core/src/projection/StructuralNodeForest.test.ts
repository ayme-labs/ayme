import { describe, expect, it } from "vitest";
import type { StructuralChild, StructuralNode } from "../tree/StructuralNode";
import { StructuralTree } from "../tree/StructuralTree";
import { SyntheticAriaRefFactory } from "../tree/SyntheticAriaRefFactory";
import { renderCompactStructuralNodeForest } from "./CompactStructuralTreeRenderer";
import {
  StructuralNodeForest,
  structuralNodeForest,
  type StructuralNodeForestAdapter,
  type StructuralNodePredicate,
} from "./StructuralNodeForest";
import {
  projectStructuralNodeForest,
  type StructuralNodeForestSource,
} from "./StructuralProjection";

function forestOf(yaml: string): StructuralNodeForest<StructuralNode> {
  return structuralNodeForest(
    StructuralTree.fromAriaSnapshotYaml(
      yaml,
      new SyntheticAriaRefFactory()
    ).getRootNodes()
  );
}

/**
 * The structure of a forest, nothing else: a node is `[ref, ...children]`, a
 * text child is its string.
 */
function outline(
  forest: StructuralNodeForestSource<StructuralNode>
): unknown[] {
  const visit = (children: readonly StructuralChild[]): unknown[] =>
    children.map((child) =>
      typeof child === "string" ? child : [child.ref, ...visit(child.children)]
    );
  return visit(forest.roots);
}

const isButton: StructuralNodePredicate<StructuralNode> = (_entry, node) =>
  node.role === "button";

const PAGE =
  "- generic [ref=e1]:\n" +
  '  - button "Save" [ref=e2]\n' +
  "  - text: loose\n" +
  "  - list [ref=e3]:\n" +
  "    - listitem [ref=e4]:\n" +
  '      - button "Archive" [ref=e5]\n' +
  "      - text: label\n" +
  '  - link "Docs" [ref=e6]';

describe("StructuralNodeForest", () => {
  it("filter drops a non-matching node with its whole subtree", () => {
    const forest = forestOf(PAGE).filter(
      (_entry, node) => node.role !== "list"
    );

    expect(outline(forest)).toEqual([["e1", ["e2"], "loose", ["e6"]]]);
    // A root that does not match takes everything with it.
    expect(outline(forestOf(PAGE).filter(isButton))).toEqual([]);
  });

  it("keeps the node objects whose children did not change", () => {
    const original = forestOf(PAGE);
    const [root] = original.roots as StructuralNode[];
    const [save] = root!.children as StructuralNode[];

    const filtered = original.filter((_entry, node) => node.role !== "list");
    const [newRoot] = filtered.roots as StructuralNode[];

    expect(newRoot).not.toBe(root);
    expect(newRoot!.children[0]).toBe(save);
    expect(original.roots[0]).toBe(root);
  });

  it("carries the adapter's compact decision into the derived forest", () => {
    const tree = StructuralTree.fromAriaSnapshotYaml(
      PAGE,
      new SyntheticAriaRefFactory()
    );
    const [page] = tree.getRootNodes() as StructuralNode[];
    const forest = new StructuralNodeForest<StructuralNode>({
      roots: page!.children,
      children: (node) => node.children,
      structuralNode: (node) => node,
      withChildren: (node, children) => node.copy({ children: [...children] }),
      compact: (node) => node.role === "list",
    }).filter((_entry, node) => node.role !== "listitem");

    expect(
      renderCompactStructuralNodeForest(projectStructuralNodeForest(forest))
    ).toBe(
      '- [ref=e2] button "Save"\n' +
        "- text: loose\n" +
        "- [ref=e3]\n" +
        '- [ref=e6] link "Docs"'
    );
  });

  it("runs every operation over a node type of its own through its adapter", () => {
    type Entry = { id: string; node: StructuralNode; kids: (Entry | string)[] };
    const tree = StructuralTree.fromAriaSnapshotYaml(
      PAGE,
      new SyntheticAriaRefFactory()
    );
    const wrap = (node: StructuralNode): Entry => ({
      id: `entry:${node.ref}`,
      node,
      kids: node.children.map((child) =>
        typeof child === "string" ? child : wrap(child)
      ),
    });
    const adapter: StructuralNodeForestAdapter<Entry> = {
      roots: tree.getRootNodes().map(wrap),
      children: (entry) => entry.kids,
      structuralNode: (entry) => entry.node,
      withChildren: (entry, kids) => ({ ...entry, kids: [...kids] }),
    };
    const forest = new StructuralNodeForest(adapter);
    const entryOutline = (children: readonly (Entry | string)[]): unknown[] =>
      children.map((child) =>
        typeof child === "string"
          ? child
          : [child.id, ...entryOutline(child.kids)]
      );

    expect(
      entryOutline(forest.filter((_entry, node) => node.role !== "list").roots)
    ).toEqual([["entry:e1", ["entry:e2"], "loose", ["entry:e6"]]]);
    // The result feeds the projection like any forest of that node type.
    expect(
      renderCompactStructuralNodeForest(
        projectStructuralNodeForest(
          forest.filter((_entry, node) => node.role !== "link"),
          { includeIdentity: false, prefixes: (entry) => [entry.id] }
        )
      )
    ).toContain("- entry:e4 listitem:");
  });
});
