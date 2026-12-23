import { describe, expect, it } from "vitest";
import type { ElementSnapshot } from "../../shared";
import { elementForest, mintedRefs } from "./elementForest";
import { elementText } from "./elementText";

const element = (
  ref: string,
  yaml: string,
  leftOut: string[] = [],
  kept: string[] = []
): ElementSnapshot => ({ ref, yaml, leftOut, kept });

/** What each child reads as, in one tree. */
function texts(...children: ElementSnapshot[][]) {
  const { tree, refs } = elementForest(
    children.map((elements, index) => ({ path: `child${index}`, elements })),
    mintedRefs()
  );
  return refs.map((of) => of.map((ref) => ref && elementText(tree, ref)));
}

describe("elementForest", () => {
  it("reads each child's elements from their own snapshots", () => {
    expect(
      texts(
        [element("s_1", '- heading "Cart" [level=1] [ref=e2]')],
        [
          element("s_2", "- listitem [ref=e3]: Tea"),
          element("s_3", "- listitem [ref=e4]: Milk"),
        ]
      )
    ).toEqual([
      ['- heading "Cart" [level=1]'],
      ["- listitem: Tea", "- listitem: Milk"],
    ]);
  });

  it("reads an element the snapshot has no line for by what it holds", () => {
    expect(
      texts(
        [element("s_1", "- text: 3 items")],
        [element("s_2", '- button "Undo" [ref=e2]\n- button "Redo" [ref=e3]')]
      )
    ).toEqual([["- text: 3 items"], ['- button "Undo"\n- button "Redo"']]);
  });

  it("has nothing for an element whose snapshot is empty", () => {
    expect(texts([element("s_1", "")])).toEqual([[undefined]]);
  });

  it("leaves out what the element is given to leave out, and no element whose ref only stands in its text", () => {
    expect(
      texts([
        element(
          "s_1",
          [
            "- list [ref=e1]:",
            "  - listitem [ref=e2]: Tea",
            '  - button "See [ref=e2]" [ref=e3]',
          ].join("\n"),
          ['- button "See [ref=e2]" [ref=e3]']
        ),
      ])
    ).toEqual([["- list:\n  - listitem: Tea"]]);
  });

  it("leaves out by its text a part Playwright gives no ref, once for each", () => {
    const part = '- navigation:\n  - button "Close"';
    const within = part.replace(/^/gm, "  ");
    const main = `- main [ref=e1]:\n${within}\n  - paragraph [ref=e2]: Hi\n${within}`;

    expect(texts([element("s_1", main, [part])])).toEqual([
      ['- main:\n  - paragraph: Hi\n  - navigation:\n    - button "Close"'],
    ]);
    expect(texts([element("s_1", main, [part, part])])).toEqual([
      ["- main:\n  - paragraph: Hi"],
    ]);
  });

  it("leaves out each part of a left-out element the snapshot has no line for", () => {
    expect(
      texts([
        element(
          "s_1",
          '- main [ref=e1]:\n  - button "Undo" [ref=e2]\n  - button "Redo" [ref=e3]\n  - paragraph [ref=e4]: Hi',
          ['- button "Undo" [ref=e2]\n- button "Redo" [ref=e3]']
        ),
      ])
    ).toEqual([["- main:\n  - paragraph: Hi"]]);
  });

  it("keeps in its place a part to keep inside one it leaves out", () => {
    const dialog = "- dialog [ref=e4]:\n  - paragraph [ref=e5]: Really";
    expect(
      texts([
        element(
          "s_1",
          [
            "- main [ref=e1]:",
            "  - navigation [ref=e2]:",
            "    - text: Menu",
            '    - button "Close" [ref=e3]',
            dialog.replace(/^/gm, "    "),
            "  - paragraph [ref=e6]: Hi",
          ].join("\n"),
          [
            `- navigation [ref=e2]:\n  - text: Menu\n  - button "Close" [ref=e3]\n${dialog.replace(/^/gm, "  ")}`,
          ],
          [dialog]
        ),
      ])
    ).toEqual([
      ["- main:\n  - dialog:\n    - paragraph: Really\n  - paragraph: Hi"],
    ]);
  });

  it("reads an element two children hold, and one inside another's, in each", () => {
    const list = "- list [ref=e1]:\n  - listitem [ref=e2]: Tea";
    const item = "- listitem [ref=e2]: Tea";
    const { tree, refs } = elementForest(
      [
        { path: "first", elements: [element("s_2", item)] },
        { path: "list", elements: [element("s_1", list)] },
        { path: "again", elements: [element("s_2", item)] },
      ],
      mintedRefs()
    );

    expect(refs).toEqual([["e2"], ["e1"], ["e2"]]);
    const held: string[] = [];
    tree.walk((node) => held.push(node.ref));
    expect(held.filter((ref) => /^e/.test(ref))).toEqual(["e1", "e2"]);
  });
});
