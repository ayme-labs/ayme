import { describe, expect, it } from "vitest";
import { selfChangesOf } from "./StructuralSelfChange";
import { StructuralTree } from "./StructuralTree";
import { SyntheticAriaRefFactory } from "./SyntheticAriaRefFactory";

/** The Change Tree of two captures of a page, written as aria snapshots. */
function reconciled(before: string, after: string): StructuralTree {
  const factory = new SyntheticAriaRefFactory();
  return StructuralTree.reconcile(
    StructuralTree.fromAriaSnapshotYaml(before, factory),
    StructuralTree.fromAriaSnapshotYaml(after, factory)
  );
}

/** How the root of the Change Tree of `before` and `after` changed itself. */
const rootChanges = (before: string, after: string) =>
  selfChangesOf(reconciled(before, after).root);

describe("how a node changed itself", () => {
  it("reads a text that changed beside a child element as the node's texts alone", () => {
    const total = (count: number) =>
      [
        "- paragraph [ref=e1]:",
        "  - text: Total",
        '  - button "Go" [ref=e2]',
        `  - text: "${count}"`,
      ].join("\n");

    expect(rootChanges(total(4), total(5))).toStrictEqual([
      { property: "text", from: "Total 4", to: "Total 5" },
    ]);
  });

  it("reads a text that moved past one of several child elements by where it stands among each", () => {
    const [cut, copy, paste] = [
      '  - button "Cut" [ref=e2]',
      '  - button "Copy" [ref=e3]',
      '  - button "Paste" [ref=e4]',
    ];

    expect(
      rootChanges(
        ["- toolbar [ref=e1]:", cut, "  - text: Edit", copy, paste].join("\n"),
        ["- toolbar [ref=e1]:", cut, copy, "  - text: Edit", paste].join("\n")
      )
    ).toStrictEqual([
      { property: "text", from: "… Edit … …", to: "… … Edit …" },
    ]);
  });

  it("does not read texts that stayed as a change when an element among them went", () => {
    expect(
      rootChanges(
        '- paragraph [ref=e1]:\n  - text: Hello there\n  - button "Go" [ref=e2]',
        "- paragraph [ref=e1]:\n  - text: Hello\n  - text: there"
      )
    ).toStrictEqual([]);
  });

  it("reads a state that came or went as a value with nothing before or after it", () => {
    const [plain, pointer] = [
      '- link "Next" [ref=e1]',
      '- link "Next" [cursor=pointer] [ref=e1]',
    ];

    expect(rootChanges(plain, pointer)).toStrictEqual([
      { property: "cursor", to: "pointer" },
    ]);
    expect(rootChanges(pointer, plain)).toStrictEqual([
      { property: "cursor", from: "pointer" },
    ]);
  });

  it("reads a field the page marked invalid as its invalid state, as the snapshot writes it", () => {
    const field = (invalid: string) => `- textbox "Email" ${invalid}[ref=e1]`;

    expect(rootChanges(field(""), field("[invalid] "))).toStrictEqual([
      { property: "invalid", to: "true" },
    ]);
    expect(
      rootChanges(field("[invalid] "), field("[invalid=spelling] "))
    ).toStrictEqual([{ property: "invalid", from: "true", to: "spelling" }]);
    expect(rootChanges(field("[invalid=grammar] "), field(""))).toStrictEqual([
      { property: "invalid", from: "grammar" },
    ]);
  });

  it("reads a field the page marked required as its required state", () => {
    const [optional, required] = [
      '- textbox "Email" [ref=e1]',
      '- textbox "Email" [required] [ref=e1]',
    ];

    expect(rootChanges(optional, required)).toStrictEqual([
      { property: "required", to: "true" },
    ]);
    expect(rootChanges(required, optional)).toStrictEqual([
      { property: "required", from: "true" },
    ]);
  });

  it("lists nothing for a node that did not change itself", () => {
    const tree = reconciled(
      "- list [ref=e1]:\n  - listitem [ref=e2]: Milk",
      "- list [ref=e1]:\n  - listitem [ref=e2]: Milk\n  - listitem [ref=e3]: Bread"
    );
    const [, added] = tree.root.children;

    expect(selfChangesOf(tree.root)).toStrictEqual([]);
    expect(selfChangesOf(added as typeof tree.root)).toStrictEqual([]);
    expect(
      selfChangesOf(
        StructuralTree.fromAriaSnapshotYaml(
          '- button "Go" [ref=e1]',
          new SyntheticAriaRefFactory()
        ).root
      )
    ).toStrictEqual([]);
  });
});
