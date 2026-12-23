import { describe, expect, it, vi } from "vitest";
import { AriaRefSchema, type AriaRef } from "./StructuralTypes";
import { StructuralNode } from "./StructuralNode";
import { StructuralTree } from "./StructuralTree";
import { SyntheticAriaRefFactory } from "./SyntheticAriaRefFactory";

function parse(yaml: string): StructuralTree {
  return StructuralTree.fromAriaSnapshotYaml(
    yaml,
    new SyntheticAriaRefFactory()
  );
}

function parsePair(
  beforeYaml: string,
  afterYaml: string
): [StructuralTree, StructuralTree] {
  const factory = new SyntheticAriaRefFactory();
  return [
    StructuralTree.fromAriaSnapshotYaml(beforeYaml, factory),
    StructuralTree.fromAriaSnapshotYaml(afterYaml, factory),
  ];
}

function id(value: string): AriaRef {
  return AriaRefSchema.parse(value);
}

function ids(nodes: readonly StructuralNode[]): string[] {
  return nodes.map((node) => String(node.ref));
}
function ref(value: string): AriaRef {
  return AriaRefSchema.parse(value);
}

function expectNode(
  child: StructuralNode | string | undefined
): StructuralNode {
  expect(child).toBeDefined();
  expect(typeof child).not.toBe("string");
  return child as StructuralNode;
}

describe("StructuralTree YAML keys", () => {
  it("parses a node line whose whole key Playwright single-quoted", () => {
    const tree = parse(
      `- list [ref=e1]:\n  - 'button "Issue #123 it''s done" [ref=e2] [cursor=pointer]':\n    - text: x`
    );
    const node = tree.getNode(id("e2"))!;
    expect(node.role).toBe("button");
    expect(node.name).toBe("Issue #123 it's done");
    expect(node.cursorPointer).toBe(true);
    expect(node.children).toEqual(["x"]);
  });

  it("parses a single-quoted leaf node line, which has no trailing colon", () => {
    const tree = parse(
      `- list [ref=e1]:\n  - 'button "Issue #123" [ref=e2]'\n  - 'link "it''s #1" [ref=e3]'`
    );
    const button = tree.getNode(id("e2"))!;
    expect(button.role).toBe("button");
    expect(button.name).toBe("Issue #123");
    expect(button.children).toEqual([]);
    const link = tree.getNode(id("e3"))!;
    expect(link.role).toBe("link");
    expect(link.name).toBe("it's #1");
    expect(link.children).toEqual([]);
  });

  it("parses a name that Playwright prints unquoted because it starts and ends with a slash", () => {
    const tree = parse(
      [
        "- list [ref=e1]:",
        "  - link / [ref=e2] [cursor=pointer]:",
        "    - /url: /",
        "  - link /docs/",
        "  - button /a b/ [ref=e3] [disabled]: Go",
      ].join("\n")
    );
    const home = tree.getNode(id("e2"))!;
    expect(home.role).toBe("link");
    expect(home.name).toBe("/");
    expect(home.cursorPointer).toBe(true);
    expect(home.props).toEqual({ url: "/" });

    const docs = expectNode(tree.getNode(id("e1"))!.children[1]);
    expect(docs.role).toBe("link");
    expect(docs.name).toBe("/docs/");

    const button = tree.getNode(id("e3"))!;
    expect(button.role).toBe("button");
    expect(button.name).toBe("/a b/");
    expect(button.state.disabled).toBe(true);
    expect(button.children).toEqual(["Go"]);
  });

  it("keeps quoted names, including slash-shaped ones, and unnamed roles parsing as before", () => {
    const tree = parse(
      [
        "- list [ref=e1]:",
        '  - link "/" [ref=e2]:',
        "    - /url: /",
        '  - heading "/docs/ intro" [level=2] [ref=e3]',
        "  - separator [ref=e4]",
      ].join("\n")
    );
    const link = tree.getNode(id("e2"))!;
    expect(link.name).toBe("/");
    expect(link.props).toEqual({ url: "/" });
    const heading = tree.getNode(id("e3"))!;
    expect(heading.role).toBe("heading");
    expect(heading.name).toBe("/docs/ intro");
    expect(heading.state.level).toBe(2);
    const separator = tree.getNode(id("e4"))!;
    expect(separator.role).toBe("separator");
    expect(separator.name).toBe("");
  });
});

describe("StructuralTree YAML lines", () => {
  it("skips blank and whitespace-only lines", () => {
    const tree = parse('- list [ref=e1]:\n\n   \n  - button "Go" [ref=e2]\n');
    expect(tree.getAncestorsOf(id("e2"))[0]?.ref).toBe(id("e1"));
  });

  it("trims whitespace after a role", () => {
    expect(parse("- separator ").getRootNodes()[0]!.role).toBe("separator");
  });

  it("unescapes quotes and backslashes in a quoted name", () => {
    const tree = parse('- button "say \\"hi\\" in C:\\\\temp" [ref=e1]');
    expect(tree.getNode(id("e1"))!.name).toBe('say "hi" in C:\\temp');
  });

  it("keeps inline text that looks like a single-quoted key", () => {
    const tree = parse("- button [ref=e1]: - 'b'");
    expect(tree.getNode(id("e1"))!.children).toEqual(["- 'b'"]);
  });

  it("has no before-state on a freshly parsed tree", () => {
    const tree = parse('- button "Go" [ref=e1]');
    expect(tree.getBeforeNode(id("e1"))).toBeNull();
    expect(tree.getBeforeNodeForAfterRef(id("e1"))).toBeNull();
    expect(tree.wasBeforeRefAmbiguous(id("e1"))).toBe(false);
  });

  it("keeps a line separator in a property value, as Playwright 1.64 printed it", () => {
    const tree = parse(
      '- main [ref=e2]:\n  - text: Note\n  - textbox "Note" [ref=e3]:\n    - /placeholder: First line\u2028second line\n  - button "Save" [ref=e4]'
    );
    expect(tree.getNode(id("e3"))!.props).toEqual({
      placeholder: "First line\u2028second line",
    });
    expect(tree.getNode(id("e4"))!.name).toBe("Save");
  });

  it.each([
    ["line separator", "\u2028"],
    ["paragraph separator", "\u2029"],
  ])("keeps a %s in a name, text and a quoted key", (_label, separator) => {
    const tree = parse(
      [
        `- list [ref=e1]:`,
        `  - button "a${separator}b" [ref=e2]: c${separator}d`,
        `  - link /x${separator}y/ [ref=e3]`,
        `  - text: e${separator}f`,
        `  - 'button "#${separator}1" [ref=e4]': g${separator}h`,
      ].join("\n")
    );
    const button = tree.getNode(id("e2"))!;
    expect(button.name).toBe(`a${separator}b`);
    expect(button.children).toEqual([`c${separator}d`]);
    expect(tree.getNode(id("e3"))!.name).toBe(`/x${separator}y/`);
    expect(tree.getNode(id("e1"))!.children[2]).toBe(`e${separator}f`);
    const quoted = tree.getNode(id("e4"))!;
    expect(quoted.name).toBe(`#${separator}1`);
    expect(quoted.children).toEqual([`g${separator}h`]);
  });

  it("reads a property or text line with nothing after its colon as empty", () => {
    const tree = parse("- main [ref=e1]:\n  - /url:\n  - text:");
    const main = tree.getNode(id("e1"))!;
    expect(main.props).toEqual({ url: "" });
    expect(main.children).toEqual([""]);
  });

  it.each([
    [
      "property",
      "- main [ref=e1]:\n  - /placeholder: a\rb",
      /Invalid property line/,
    ],
    ["text", "- main [ref=e1]:\n  - text: a\rb", /Invalid text line/],
  ])(
    "still rejects a carriage return inside a %s line",
    (_label, yaml, error) => {
      expect(() => parse(yaml)).toThrow(error);
    }
  );

  it.each([
    ["a quoted role", '- "x" - button'],
    ["text after a single-quoted key", "- 'button' x"],
  ])("rejects %s", (_label, line) => {
    expect(() => parse(line)).toThrow(
      /Invalid aria node line|Unknown aria role/
    );
  });
});

describe("StructuralTree navigation", () => {
  const NESTED = `
- generic [ref=e1]:
  - list [ref=e2]:
    - listitem [ref=e3]
  - button "Shared" [ref=e4]
`.trim();

  const MULTI_ROOT = `
- button "A" [ref=e1]
- button "B" [ref=e2]
`.trim();

  describe("getNode / hasNode", () => {
    it("returns the node for a known id", () => {
      const tree = parse(NESTED);

      const node = tree.getNode(ref("e3"));

      expect(node).not.toBeNull();
      expect(node?.role).toBe("listitem");
    });

    it("returns null for an unknown id", () => {
      const tree = parse(NESTED);

      expect(tree.getNode(id("s_999"))).toBeNull();
    });

    it("reports presence via hasNode", () => {
      const tree = parse(NESTED);

      expect(tree.hasNode(ref("e1"))).toBe(true);
      expect(tree.hasNode(id("s_999"))).toBe(false);
    });
  });

  describe("canonical ordering", () => {
    it("returns ids in preorder", () => {
      const tree = parse(NESTED);

      expect(tree.getAllRefs().map(String)).toEqual(["e1", "e2", "e3", "e4"]);
    });

    it("returns nodes in the same preorder as ids", () => {
      const tree = parse(NESTED);

      expect(ids(tree.getAllNodes())).toEqual(tree.getAllRefs().map(String));
    });

    it("walks in the same order as getAllNodes", () => {
      const tree = parse(NESTED);

      const walked: string[] = [];
      tree.walk((node) => walked.push(String(node.ref)));

      expect(walked).toEqual(ids(tree.getAllNodes()));
    });
  });

  describe("root handling", () => {
    it("returns the single semantic root", () => {
      const tree = parse(NESTED);

      expect(ids(tree.getRootNodes())).toEqual(["e1"]);
    });

    it("returns semantic roots for multi-root input and hides the synthetic fragment", () => {
      const tree = parse(MULTI_ROOT);

      expect(ids(tree.getRootNodes())).toEqual(["e1", "e2"]);
      expect(tree.getAllRefs().map(String)).toEqual(["e1", "e2"]);
      expect(tree.hasNode(id("s_root"))).toBe(false);
      expect(tree.getNode(id("s_root"))).toBeNull();
    });
  });

  describe("ancestry", () => {
    it("returns ancestors nearest-first up to the root", () => {
      const tree = parse(NESTED);

      expect(ids(tree.getAncestorsOf(ref("e3")))).toEqual(["e2", "e1"]);
    });

    it("returns an empty ancestor chain for a root", () => {
      const tree = parse(NESTED);

      expect(tree.getAncestorsOf(ref("e1"))).toEqual([]);
    });

    it("returns no ancestors for semantic roots under a synthetic fragment", () => {
      const tree = parse(MULTI_ROOT);

      expect(tree.getAncestorsOf(ref("e1"))).toEqual([]);
      expect(tree.getAncestorsOf(ref("e2"))).toEqual([]);
    });
  });

  describe("reconciled trees", () => {
    const [before, after] = parsePair(
      `
- generic [ref=e1]:
  - button "Old" [ref=e2]
  - button "Shared" [ref=e3]
`.trim(),
      `
- generic [ref=e4]:
  - button "Shared" [ref=e5]
  - button "New" [ref=e6]
`.trim()
    );

    it("keeps added, changed, and removed nodes addressable", () => {
      const reconciled = StructuralTree.reconcile(before, after);

      expect(reconciled.getNode(ref("e2"))?.name).toBe("Old");
      expect(reconciled.getNode(ref("e2"))?.status).toEqual({
        kind: "removed",
      });
      expect(reconciled.getNode(ref("e5"))?.name).toBe("Shared");
      expect(reconciled.getNode(ref("e6"))?.name).toBe("New");
      expect(reconciled.getNode(ref("e6"))?.status).toEqual({ kind: "added" });
    });

    it.each([
      [
        "removes a child while preserving the surviving order",
        '- generic [ref=e1]:\n  - button "First" [ref=e2]\n  - button "Remove" [ref=e3]\n  - button "Last" [ref=e4]',
        '- generic [ref=e1]:\n  - button "First" [ref=e2]\n  - button "Last" [ref=e4]',
        false,
      ],
      [
        "adds a child",
        '- generic [ref=e1]:\n  - button "First" [ref=e2]\n  - button "Last" [ref=e4]',
        '- generic [ref=e1]:\n  - button "First" [ref=e2]\n  - button "Added" [ref=e3]\n  - button "Last" [ref=e4]',
        false,
      ],
      [
        "adds a child among reordered ones",
        '- generic [ref=e1]:\n  - button "First" [ref=e2]\n  - button "Last" [ref=e4]',
        '- generic [ref=e1]:\n  - button "Last" [ref=e4]\n  - button "Added" [ref=e3]\n  - button "First" [ref=e2]',
        true,
      ],
      [
        "reorders surviving children",
        '- generic [ref=e1]:\n  - button "First" [ref=e2]\n  - button "Second" [ref=e3]\n  - button "Last" [ref=e4]',
        '- generic [ref=e1]:\n  - button "Last" [ref=e4]\n  - button "First" [ref=e2]\n  - button "Second" [ref=e3]',
        true,
      ],
    ])(
      "says whether the children that stayed changed order when it %s",
      (_description, beforeYaml, afterYaml, expected) => {
        const [beforeTree, afterTree] = parsePair(beforeYaml, afterYaml);

        const reconciled = StructuralTree.reconcile(beforeTree, afterTree);

        expect(reconciled.getNode(ref("e1"))?.childrenReordered).toBe(expected);
      }
    );

    it("says of no node that came, went or stayed the same, nor of one of a snapshot, that its children changed order", () => {
      const [beforeTree, afterTree] = parsePair(
        '- generic [ref=e1]:\n  - list "Same" [ref=e2]:\n    - listitem [ref=e3]\n  - list "Old" [ref=e4]:\n    - listitem [ref=e5]',
        '- generic [ref=e1]:\n  - list "Same" [ref=e2]:\n    - listitem [ref=e3]\n  - list "New" [ref=e6]:\n    - listitem [ref=e7]'
      );

      const nodes = StructuralTree.reconcile(
        beforeTree,
        afterTree
      ).getAllNodes();

      expect(new Set(nodes.map(({ status }) => status?.kind))).toEqual(
        new Set(["updated", "unchanged", "added", "removed"])
      );
      expect(
        [...nodes, ...beforeTree.getAllNodes()].filter(
          (node) => node.childrenReordered
        )
      ).toEqual([]);
    });

    it("exposes navigation over the reconciled structure", () => {
      const reconciled = StructuralTree.reconcile(before, after);

      expect(reconciled.getAllRefs().map(String)).toEqual([
        "e4",
        "e2",
        "e5",
        "e6",
      ]);
      expect(ids(reconciled.getAncestorsOf(ref("e6")))).toEqual(["e4"]);
      expect(ids(reconciled.getAncestorsOf(ref("e2")))).toEqual(["e4"]);
    });
  });
});
describe("StructuralTree.getNode", () => {
  const NESTED = `
- generic [ref=e1]:
  - list [ref=e2]:
    - listitem [ref=e3]
  - button "Shared" [ref=e4]
`.trim();

  describe("parsed trees", () => {
    it("returns the node carrying the given aria ref", () => {
      const tree = parse(NESTED);

      const node = tree.getNode(ref("e3"));

      expect(node).not.toBeNull();
      expect(node?.role).toBe("listitem");
      expect(node?.ref).toBe(tree.getNode(node!.ref)?.ref);
    });

    it("returns null when no node carries the ref", () => {
      const tree = parse(NESTED);

      expect(tree.getNode(ref("e999"))).toBeNull();
    });
  });

  describe("reconciled trees", () => {
    const [before, after] = parsePair(
      `
- generic [ref=e1]:
  - button "Old" [ref=e2]
  - button "Shared" [ref=e3]
`.trim(),
      `
- generic [ref=e4]:
  - button "Shared" [ref=e5]
  - button "New" [ref=e6]
`.trim()
    );

    it("resolves a surviving node by its current (after) ref", () => {
      const reconciled = StructuralTree.reconcile(before, after);

      const node = reconciled.getNode(ref("e5"));

      expect(node?.name).toBe("Shared");
      expect(node?.status?.kind).not.toBe("removed");
    });

    it("resolves an added node by its ref", () => {
      const reconciled = StructuralTree.reconcile(before, after);

      const node = reconciled.getNode(ref("e6"));

      expect(node?.name).toBe("New");
      expect(node?.status).toEqual({ kind: "added" });
    });

    it("still resolves a disappeared target via the retained removed node", () => {
      const reconciled = StructuralTree.reconcile(before, after);

      const node = reconciled.getNode(ref("e2"));

      expect(node?.name).toBe("Old");
      expect(node?.status).toEqual({ kind: "removed" });
    });

    it("returns null for a before-side ref that was replaced on a surviving node", () => {
      const reconciled = StructuralTree.reconcile(before, after);

      expect(reconciled.getNode(ref("e3"))).toBeNull();
    });
  });
});

describe("StructuralTree.reconcile Structural Ref identity", () => {
  describe("name-presence transitions", () => {
    it("reconciles a re-reffed container that gains a name when its child subtree is unchanged", () => {
      const [before, after] = parsePair(
        `
- generic [ref=e1]:
  - generic [ref=e2]:
    - img [ref=e3]
    - generic [ref=e4]: Legend marker
`.trim(),
        `
- generic [ref=e1]:
  - generic "Renewing" [ref=e5]:
    - img [ref=e6]
    - generic [ref=e7]: Legend marker
`.trim()
      );

      const reconciled = StructuralTree.reconcile(before, after);

      expect(reconciled.getNodesByStatus("added")).toEqual([]);
      expect(reconciled.getNodesByStatus("removed")).toEqual([]);
      expect(reconciled.getNode(ref("e5"))?.ref).toBe(ref("e5"));
      expect(reconciled.getNode(ref("e5"))?.status).toEqual({
        kind: "updated",
        selfChanged: true,
        childListChanged: false,
        changes: [{ property: "name", to: "Renewing" }],
      });
    });

    it("reconciles a re-reffed container that loses a name when its child subtree is unchanged", () => {
      const [before, after] = parsePair(
        `
- generic [ref=e1]:
  - generic "Renewing" [ref=e2]:
    - img [ref=e3]
    - generic [ref=e4]: Legend marker
`.trim(),
        `
- generic [ref=e1]:
  - generic [ref=e5]:
    - img [ref=e6]
    - generic [ref=e7]: Legend marker
`.trim()
      );

      const reconciled = StructuralTree.reconcile(before, after);

      expect(reconciled.getNodesByStatus("added")).toEqual([]);
      expect(reconciled.getNodesByStatus("removed")).toEqual([]);
      expect(reconciled.getNode(ref("e5"))?.ref).toBe(ref("e5"));
      expect(reconciled.getNode(ref("e5"))?.status).toEqual({
        kind: "updated",
        selfChanged: true,
        childListChanged: false,
        changes: [{ property: "name", from: "Renewing" }],
      });
    });

    it("keeps a re-reffed non-empty name change as add/remove despite an unchanged child subtree", () => {
      const [before, after] = parsePair(
        `
- generic [ref=e1]:
  - generic "Renewing" [ref=e2]:
    - img [ref=e3]
`.trim(),
        `
- generic [ref=e1]:
  - generic "Expiring" [ref=e4]:
    - img [ref=e5]
`.trim()
      );

      const reconciled = StructuralTree.reconcile(before, after);

      expect(
        reconciled.getNodesByStatus("removed").map((node) => node.name)
      ).toContain("Renewing");
      expect(
        reconciled.getNodesByStatus("added").map((node) => node.name)
      ).toContain("Expiring");
    });

    it("does not reconcile ambiguous or childless name-presence transitions", () => {
      const [ambiguousBefore, ambiguousAfter] = parsePair(
        `
- generic [ref=e1]:
  - generic [ref=e2]:
    - img [ref=e3]
  - generic [ref=e4]:
    - img [ref=e5]
`.trim(),
        `
- generic [ref=e1]:
  - generic "Renewing" [ref=e6]:
    - img [ref=e7]
  - generic "Expiring" [ref=e8]:
    - img [ref=e9]
`.trim()
      );
      const [leafBefore, leafAfter] = parsePair(
        "- generic [ref=e1]:\n  - generic [ref=e2]",
        '- generic [ref=e1]:\n  - generic "Renewing" [ref=e3]'
      );

      const ambiguous = StructuralTree.reconcile(
        ambiguousBefore,
        ambiguousAfter
      );
      const childless = StructuralTree.reconcile(leafBefore, leafAfter);

      expect(
        ambiguous
          .getNodesByStatus("removed")
          .filter((node) => node.role === "generic")
          .map((node) => node.name)
      ).toEqual(["", ""]);
      expect(
        ambiguous
          .getNodesByStatus("added")
          .filter((node) => node.role === "generic")
          .map((node) => node.name)
      ).toEqual(["Renewing", "Expiring"]);
      expect(
        childless
          .getNodesByStatus("removed")
          .filter((node) => node.role === "generic")
          .map((node) => node.name)
      ).toEqual([""]);
      expect(
        childless
          .getNodesByStatus("added")
          .filter((node) => node.role === "generic")
          .map((node) => node.name)
      ).toEqual(["Renewing"]);
    });
  });

  describe("nodes without a ref of Playwright's", () => {
    const paired = (before: string, after: string, pairLoneRefless = true) =>
      StructuralTree.reconcile(...parsePair(before, after), {
        pairLoneRefless,
      })
        .getAllNodes()
        .slice(1)
        .map(
          ({ role, name, children, status }) =>
            `${role} ${name || children.join()}: ${status?.kind}`
        );
    const region = (...children: string[]) =>
      ['- region "S" [ref=e1]:', ...children.map((one) => `  - ${one}`)].join(
        "\n"
      );

    it("pairs the one left of its role on each side, when asked to", () => {
      const before = region("paragraph: one", "paragraph: two");
      const after = region("paragraph: one", "paragraph: three");

      expect(paired(before, after)).toEqual([
        "paragraph one: unchanged",
        "paragraph three: updated",
      ]);
      expect(paired(before, after, false)).toEqual([
        "paragraph one: unchanged",
        "paragraph three: added",
        "paragraph two: removed",
      ]);
    });

    it.each([
      [
        "several are left of the role",
        region("paragraph: one", "paragraph: two"),
        region("paragraph: three", "paragraph: four"),
        [
          "paragraph three: added",
          "paragraph four: added",
          "paragraph one: removed",
          "paragraph two: removed",
        ],
      ],
      [
        "the role changed",
        region("paragraph: one"),
        region('button "one"'),
        ["button one: added", "paragraph one: removed"],
      ],
      [
        "Playwright gave the one before a ref",
        region("paragraph [ref=e2]: one"),
        region("paragraph: two"),
        ["paragraph two: added", "paragraph one: removed"],
      ],
      [
        "Playwright gave the one after a ref",
        region("paragraph: one"),
        region("paragraph [ref=e2]: two"),
        ["paragraph two: added", "paragraph one: removed"],
      ],
    ])("pairs none when %s", (_, before, after, expected) => {
      expect(paired(before, after)).toEqual(expected);
    });
  });

  it("keeps a renamed child of an SVG img as updated, with its previous name", () => {
    const [before, after] = parsePair(
      '- img [ref=e1]:\n  - generic "Old path" [ref=e2]',
      '- img [ref=e1]:\n  - generic "New path" [ref=e2]'
    );

    const changeTree = StructuralTree.reconcile(before, after);

    expect(changeTree.getAllRefs()).toEqual(["e1", "e2"]);
    expect(changeTree.getNode(id("e2"))?.status?.kind).toBe("updated");
    expect(changeTree.getBeforeNode(id("e2"))?.name).toBe("Old path");
  });
});

describe("StructuralTree status queries", () => {
  // The surviving generic and "Shared" button keep their aria refs across the visit (the new
  // identity model), so they reconcile in place; "Old" drops out and "New" arrives with a fresh ref.
  const [before, after] = parsePair(
    `
- generic [ref=e1]:
  - button "Old" [ref=e2]
  - button "Shared" [ref=e3]
`.trim(),
    `
- generic [ref=e1]:
  - button "Shared" [ref=e3]
  - button "New" [ref=e4]
`.trim()
  );

  it("returns nodes filtered by reconciliation status", () => {
    const reconciled = StructuralTree.reconcile(before, after);

    expect(
      reconciled.getNodesByStatus("added").map((node) => node.name)
    ).toEqual(["New"]);
    expect(
      reconciled.getNodesByStatus("removed").map((node) => node.name)
    ).toEqual(["Old"]);
    expect(
      reconciled.getNodesByStatus("updated").map((node) => node.role)
    ).toEqual(["generic"]);
    expect(
      reconciled.getNodesByStatus("unchanged").map((node) => node.name)
    ).toEqual(["Shared"]);
  });

  it("returns empty arrays for statuses absent from the tree", () => {
    const tree = parse('- button "Create" [ref=e1]');

    expect(tree.getNodesByStatus("added")).toEqual([]);
    expect(tree.getNodesByStatus("removed")).toEqual([]);
    expect(tree.getNodesByStatus("updated")).toEqual([]);
  });

  it("marks top-level semantic roots by status", () => {
    const beforeRoots = parse(
      `
- button "A" [ref=e1]
- button "B" [ref=e2]
`.trim()
    );
    const afterRoots = parse(
      `
- button "A" [ref=e1]
- button "B" [ref=e2]
- button "New" [ref=e11]
`.trim()
    );
    const reconciled = StructuralTree.reconcile(beforeRoots, afterRoots);

    expect(
      reconciled.getNodesByStatus("added").map((node) => node.name)
    ).toEqual(["New"]);
    expect(
      reconciled.getNodesByStatus("unchanged").map((node) => node.name)
    ).toEqual(["A", "B"]);
    expect(reconciled.getNodesByStatus("removed")).toEqual([]);
  });

  it("marks every node of an added subtree as added", () => {
    const beforeSubtree = parse(
      `
- region "Body" [ref=e1]
- region "Sidebar" [ref=e5]
`.trim()
    );
    const afterSubtree = parse(
      `
- region "Body" [ref=e1]
- region "Sidebar" [ref=e5]
- dialog "Modal" [ref=e2]:
  - heading "Title" [ref=e3]
  - button "Close" [ref=e4]
`.trim()
    );
    const reconciled = StructuralTree.reconcile(beforeSubtree, afterSubtree);

    expect(
      reconciled.getNodesByStatus("added").map((node) => node.name)
    ).toEqual(["Modal", "Title", "Close"]);
  });
});

describe("StructuralTree.toCurrentTree", () => {
  const [before, after] = parsePair(
    `
- generic [ref=e1]:
  - button "Old" [ref=e2]
  - button "Shared" [ref=e3]
`.trim(),
    `
- generic [ref=e1]:
  - button "Shared" [ref=e3]
  - button "New" [ref=e6]
`.trim()
  );

  it("drops removed nodes from the projected tree", () => {
    const current = StructuralTree.reconcile(before, after).toCurrentTree();

    expect(current.getAllNodes().map((node) => node.name)).toEqual([
      "",
      "Shared",
      "New",
    ]);
    expect(current.getNode(ref("e2"))).toBeNull();
  });

  it("preserves reconciled refs for kept nodes", () => {
    const current = StructuralTree.reconcile(before, after).toCurrentTree();

    // matched/updated keep before-side ids; the added node keeps its globally-minted id.
    expect(ids(current.getAllNodes())).toEqual(["e1", "e3", "e6"]);
  });

  it("clears all reconciliation statuses", () => {
    const current = StructuralTree.reconcile(before, after).toCurrentTree();

    expect(current.getNodesByStatus("added")).toEqual([]);
    expect(current.getNodesByStatus("updated")).toEqual([]);
    expect(current.getNodesByStatus("removed")).toEqual([]);
    expect(current.getNodesByStatus("unchanged")).toEqual([]);
    for (const node of current.getAllNodes())
      expect(node.status).toBeUndefined();
    expect(current.getNode(ref("e1"))?.childrenReordered).toBe(false);
  });

  it("preserves current-side data for updated nodes", () => {
    const beforeState = parse('- textbox "Name" [ref=e1]');
    const afterState = parse('- textbox "Name" [disabled] [ref=e2]');

    const current = StructuralTree.reconcile(
      beforeState,
      afterState
    ).toCurrentTree();
    const textbox = expectNode(current.getRootNodes()[0]);

    expect(textbox.status).toBeUndefined();
    expect(textbox.state.disabled).toBe(true);
    expect(textbox.ref).toBe("e2");
  });

  it("preserves the current props of kept nodes, changed or not", () => {
    const [beforeLinks, afterLinks] = parsePair(
      `
- generic [ref=e1]:
  - link "Moved" [ref=e2]:
    - /url: /old
  - link "Kept" [ref=e3]:
    - /url: /keep
`.trim(),
      `
- generic [ref=e1]:
  - link "Moved" [ref=e2]:
    - /url: /new
  - link "Kept" [ref=e3]:
    - /url: /keep
`.trim()
    );

    const current = StructuralTree.reconcile(
      beforeLinks,
      afterLinks
    ).toCurrentTree();

    expect(current.getNode(ref("e2"))?.props).toEqual({ url: "/new" });
    expect(current.getNode(ref("e3"))?.props).toEqual({ url: "/keep" });
  });

  it("keeps fragment roots while dropping removed top-level roots", () => {
    const beforeRoots = parse(
      `
- button "A" [ref=e1]
- button "B" [ref=e2]
`.trim()
    );
    const afterRoots = parse('- button "A" [ref=e9]');

    const current = StructuralTree.reconcile(
      beforeRoots,
      afterRoots
    ).toCurrentTree();

    expect(current.getRootNodes().map((node) => node.name)).toEqual(["A"]);
    expect(current.getNode(ref("e2"))).toBeNull();
  });

  it("returns an equivalent current tree for an unreconciled tree", () => {
    const tree = parse(
      `
- generic [ref=e1]:
  - button "Keep" [ref=e2]
`.trim()
    );

    const current = tree.toCurrentTree();

    expect(ids(current.getAllNodes())).toEqual(ids(tree.getAllNodes()));
  });
});

describe("StructuralTree factory-identity reconciliation", () => {
  const SAME_HIERARCHY = `
- generic [ref=e1]:
  - textbox "Todo" [ref=e14]
`.trim();

  const MOVED_UNDER_WRAPPER = `
- generic [ref=e1]:
  - generic:
    - textbox "Todo" [ref=e14]
`.trim();

  it("retains a ref id when it stays in the same hierarchy", () => {
    const [before, after] = parsePair(SAME_HIERARCHY, SAME_HIERARCHY);
    const beforeId = before.getNode(ref("e14"))!.ref;

    const reconciled = StructuralTree.reconcile(before, after);

    expect(reconciled.getNode(ref("e14"))?.ref).toBe(beforeId);
  });

  it("retains a ref id when it moves beneath an inserted anonymous wrapper", () => {
    const [before, after] = parsePair(SAME_HIERARCHY, MOVED_UNDER_WRAPPER);
    const beforeId = before.getNode(ref("e14"))!.ref;

    const reconciled = StructuralTree.reconcile(before, after);
    const moved = reconciled.getNode(ref("e14"));

    expect(moved?.ref).toBe(beforeId);
    const parent = reconciled.getAncestorsOf(moved!.ref)[0];
    expect(parent?.role).toBe("generic");
    expect(parent?.status).toEqual({ kind: "added" });
  });

  it("emits the retained id exactly once with no removed duplicate at the old location", () => {
    const [before, after] = parsePair(SAME_HIERARCHY, MOVED_UNDER_WRAPPER);
    const beforeId = before.getNode(ref("e14"))!.ref;

    const reconciled = StructuralTree.reconcile(before, after);

    const occurrences = reconciled
      .getAllNodes()
      .filter((node) => node.ref === beforeId);
    expect(occurrences).toHaveLength(1);
    expect(reconciled.getNodesByStatus("removed")).toEqual([]);
  });

  it("reconciles mutually unique ref-bearing elements through role and name", () => {
    const [before, after] = parsePair(
      `
- generic [ref=e1]:
  - button "Submit" [ref=e2]
`.trim(),
      `
- generic [ref=e1]:
  - button "Submit" [disabled] [ref=e3]
`.trim()
    );

    const reconciled = StructuralTree.reconcile(before, after);

    expect(reconciled.getNode(ref("e3"))?.status).toEqual({
      kind: "updated",
      selfChanged: true,
      childListChanged: false,
      changes: [{ property: "disabled", to: "true" }],
    });
    expect(reconciled.getBeforeNode(ref("e3"))?.ref).toBe(ref("e2"));
    expect(reconciled.getNodesByStatus("added")).toEqual([]);
    expect(reconciled.getNodesByStatus("removed")).toEqual([]);
  });

  it("takes the page's ref for a matched node whose before side had only a synthetic ref", () => {
    const [before, after] = parsePair(
      `
- generic [ref=e1]:
  - button "Save"
`.trim(),
      `
- generic [ref=e1]:
  - button "Save" [ref=e5]
`.trim()
    );
    const syntheticRef = expectNode(before.getRootNodes()[0]!.children[0]).ref;

    const reconciled = StructuralTree.reconcile(before, after);

    expect(reconciled.getNode(ref("e5"))?.name).toBe("Save");
    expect(reconciled.getNode(syntheticRef)).toBeNull();
    expect(reconciled.getNodesByStatus("added")).toEqual([]);
    expect(reconciled.getNodesByStatus("removed")).toEqual([]);
  });

  it("still reconciles ref-less nodes with existing role+name heuristics", () => {
    const [before, after] = parsePair(
      `
- generic [ref=e1]:
  - generic:
    - button "Go" [ref=e2]
`.trim(),
      `
- generic [ref=e1]:
  - generic:
    - button "Go" [disabled] [ref=e2]
`.trim()
    );

    const reconciled = StructuralTree.reconcile(before, after);
    const wrapper = reconciled
      .getRootNodes()[0]!
      .children.find(
        (child): child is StructuralNode => typeof child !== "string"
      )!;

    // The anonymous wrapper carries no cross-capture id, so role-identity heuristics keep it
    // reconciled in place rather than collapsing it to add/remove. Its child list and own data are unchanged.
    expect(wrapper.ref).toMatch(/^s_/);
    expect(wrapper.status).toEqual({ kind: "unchanged" });
    expect(reconciled.getNodesByStatus("added")).toEqual([]);
    expect(reconciled.getNodesByStatus("removed")).toEqual([]);
  });
});

describe("StructuralTree.reconcile sibling pairing", () => {
  it("pairs look-alike siblings with new refs by their content", () => {
    const [before, after] = parsePair(
      `
- generic [ref=e1]:
  - button "A" [ref=e2]: x
  - button "A" [ref=e3]: y
`.trim(),
      `
- generic [ref=e1]:
  - button "A" [ref=e4]: y
  - button "A" [ref=e5]: x
`.trim()
    );

    const reconciled = StructuralTree.reconcile(before, after);

    expect(reconciled.getBeforeNodeForAfterRef(ref("e4"))?.ref).toBe("e3");
    expect(reconciled.getBeforeNodeForAfterRef(ref("e5"))?.ref).toBe("e2");
  });

  it("does not pair a sibling with a before sibling another sibling already paired with", () => {
    const [before, after] = parsePair(
      `
- generic [ref=e1]:
  - button "A" [ref=e2]: x
`.trim(),
      `
- generic [ref=e1]:
  - button "A" [ref=e5]: x
  - button "A" [ref=e7]: y
`.trim()
    );

    const reconciled = StructuralTree.reconcile(before, after);

    expect(reconciled.getBeforeNodeForAfterRef(ref("e5"))?.ref).toBe("e2");
    expect(reconciled.getNode(ref("e7"))?.status).toEqual({ kind: "added" });
  });

  it("does not pair a new sibling with text that changed beside it", () => {
    const [before, after] = parsePair(
      `
- generic [ref=e1]:
  - text: hello
  - button "A" [ref=e2]
`.trim(),
      `
- generic [ref=e1]:
  - text: bye
  - button "B" [ref=e3]
`.trim()
    );

    const reconciled = StructuralTree.reconcile(before, after);

    expect(reconciled.getNode(ref("e3"))?.status).toEqual({ kind: "added" });
    expect(reconciled.getNode(ref("e2"))?.status).toEqual({
      kind: "removed",
    });
  });
});

describe("StructuralTree.reconcile cost", () => {
  function rowList(rowCount: number, checkedRow?: number): string {
    const lines = ["- list [ref=e1]:"];
    for (let row = 1; row <= rowCount; row += 1) {
      lines.push(`  - listitem [ref=e${2 * row}]:`);
      lines.push(
        `    - checkbox "Row ${row}"${row === checkedRow ? " [checked]" : ""} [ref=e${2 * row + 1}]`
      );
    }
    return lines.join("\n");
  }

  // Every sibling comparison goes through the pair check, so its calls count them.
  function siblingComparisonsCheckingOneRow(rowCount: number): number {
    const [before, after] = parsePair(
      rowList(rowCount),
      rowList(rowCount, rowCount / 2)
    );
    const pairCheck = vi.spyOn(
      StructuralTree as unknown as { _refsMayPair: () => boolean },
      "_refsMayPair"
    );
    try {
      StructuralTree.reconcile(before, after);
      return pairCheck.mock.calls.length;
    } finally {
      pairCheck.mockRestore();
    }
  }

  it("compares the siblings of a list with one changed row a number of times linear in its length", () => {
    expect(siblingComparisonsCheckingOneRow(1000)).toBeLessThanOrEqual(1000);
    expect(siblingComparisonsCheckingOneRow(2000)).toBeLessThanOrEqual(2000);
  });
});
