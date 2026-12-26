import { describe, expect, it } from "vitest";
import {
  StructuralTree,
  SyntheticAriaRefFactory,
  type AriaRef,
} from "@ayme-dev/core/structural-observation";
import { treeRead } from "../../../testing/pageObjectTree.testSupport";
import { elementText } from "./elementText";
import { pageObjectIdOf } from "./pageObjectId";
import {
  elementLines,
  MAX_CHILD_LINES,
  renderPageObjectTree,
  renderPageObjectTreeChanges,
} from "./pageObjectTreeText";
import { MAX_LINE_LENGTH } from "./shortLine";

/**
 * A survey editor named `name` with a question card for each of
 * `questions`, by its id's number and its text: each element is named by a
 * ref of its own, the same in every read.
 */
const editor = (name: string, questions: [number, string][]) =>
  treeRead(
    [
      `- textbox "Survey name" [ref=e1]: ${name}`,
      ...questions.map(
        ([n, text]) => `- textbox "Question" [ref=e${10 + n}]: ${text}`
      ),
    ].join("\n"),
    (elements) => [
      {
        className: "SurveyEditorPage",
        children: [
          elements("surveyName", "e1"),
          {
            kind: "objects",
            name: "questions",
            objects: questions.map(([n]) => ({
              className: "QuestionCard",
              id: pageObjectIdOf(n),
              children: [elements("headline", `e${10 + n}`)],
            })),
          },
        ],
      },
    ]
  );

/**
 * A `ShoppingList` whose collection `items` holds a list item for each of
 * `order`, by its ref and name: an item keeps its ref when it moves.
 */
const shoppingList = (order: [string, string][]) =>
  treeRead(
    [
      "- list [ref=e1]:",
      ...order.map(([ref, name]) => `  - listitem [ref=${ref}]: ${name}`),
    ].join("\n"),
    (elements) => [
      {
        className: "ShoppingList",
        children: [
          elements(
            "items",
            order.map(([ref]) => ref)
          ),
        ],
      },
    ]
  );

/** A Page Object `Card` whose child `name` is the element `line` writes, as `e1`. */
const cardWith = (name: string, line: string) =>
  treeRead(
    `- ${line.replace(/^(\S+(?: "[^"]*")?(?: \[[^\]]*\])*)/, "$1 [ref=e1]")}`,
    (elements) => [{ className: "Card", children: [elements(name, "e1")] }]
  );

describe("elementText", () => {
  const tree = (yaml: string) =>
    StructuralTree.fromAriaSnapshotYaml(yaml, new SyntheticAriaRefFactory());

  it("is the element's subtree in the page state's notation, without refs", () => {
    expect(
      elementText(
        tree(
          '- list "Options" [ref=e1]:\n  - listitem [ref=e2]: A\n  - link "Docs" [ref=e3]:\n    - /url: /docs'
        ),
        "e1" as AriaRef
      )
    ).toBe(
      '- list "Options":\n  - listitem: A\n  - link "Docs":\n    - /url: /docs'
    );
  });

  it("shows an unnamed generic's content in its place, as Playwright's aria snapshot does", () => {
    expect(
      elementText(
        tree(
          '- generic [ref=e1]:\n  - generic [ref=e2]: Milk\n  - button "Remove" [ref=e3]'
        ),
        "e1" as AriaRef
      )
    ).toBe('- text: Milk\n- button "Remove"');
  });

  it("is empty for an element the capture does not hold", () => {
    expect(elementText(tree("- button [ref=e1]"), "e9" as AriaRef)).toBe("");
  });
});

describe("elementLines", () => {
  it("puts one element's first line after the child's name and the rest below it", () => {
    expect(
      elementLines(
        ['- list "Options":\n  - listitem: A\n  - listitem: B'],
        false
      )
    ).toEqual(['list "Options":', "- listitem: A", "- listitem: B"]);
  });

  it("lists a collection's elements, [] for none, and leaves out a child that matches nothing", () => {
    expect(elementLines(['- row "a"', '- row "b"'], true)).toEqual([
      "",
      '- row "a"',
      '- row "b"',
    ]);
    expect(elementLines([], true)).toEqual(["[]"]);
    expect(elementLines([""], false)).toBeUndefined();
  });

  it("cuts a long subtree and says how many lines it left out", () => {
    const snapshot = [
      "- list:",
      ...Array.from({ length: 50 }, (_, index) => `  - listitem: ${index}`),
    ].join("\n");
    const lines = elementLines([snapshot], false)!;
    expect(lines).toHaveLength(MAX_CHILD_LINES + 1);
    expect(lines.at(-1)).toBe("- (11 more lines not shown)");
  });

  it("keeps a subtree of exactly the limit whole", () => {
    const snapshot = [
      "- list:",
      ...Array.from(
        { length: MAX_CHILD_LINES - 1 },
        (_, index) => `  - listitem: ${index}`
      ),
    ].join("\n");
    const lines = elementLines([snapshot], false)!;
    expect(lines).toHaveLength(MAX_CHILD_LINES);
    expect(lines.at(-1)).toBe(`- listitem: ${MAX_CHILD_LINES - 2}`);
  });

  it("shortens a very long line", () => {
    const [line] = elementLines([`- text: ${"x".repeat(300)}`], false)!;
    expect(line).toHaveLength(200);
    expect(line!.endsWith("…")).toBe(true);
  });
});

describe("renderPageObjectTree", () => {
  it("nests Page Objects, shows each id beside its class, and an empty collection as []", () => {
    const onboarding = editor("Onboarding", [
      [1, "Why"],
      [2, "How"],
    ]);
    expect(
      renderPageObjectTree([
        ...onboarding.objects,
        {
          className: "SurveyEditorPage",
          children: [{ kind: "objects", name: "questions", objects: [] }],
        },
      ])
    ).toBe(
      [
        "SurveyEditorPage",
        '  surveyName: textbox "Survey name": Onboarding',
        "  questions:",
        "    - QuestionCard po1",
        '        headline: textbox "Question": Why',
        "    - QuestionCard po2",
        '        headline: textbox "Question": How',
        "SurveyEditorPage",
        "  questions: []",
      ].join("\n")
    );
  });

  it("shows a single child Page Object after its name, with its own children below", () => {
    const { objects } = treeRead(
      '- dialog [ref=e1]:\n  - paragraph [ref=e2]: Archive "Milk"?',
      (elements) => [
        {
          className: "ListPage",
          children: [
            {
              kind: "object",
              name: "archiveDialog",
              object: {
                className: "ArchiveDialog",
                id: pageObjectIdOf(3),
                children: [elements("message", ["e2"])],
              },
            },
          ],
        },
      ]
    );
    expect(renderPageObjectTree(objects)).toBe(
      [
        "ListPage",
        "  archiveDialog: ArchiveDialog po3",
        "    message:",
        '      - paragraph: "Archive \\"Milk\\"?"',
      ].join("\n")
    );
  });

  it("leaves out a single element child that is not on the page, and shows an empty collection as []", () => {
    const { objects } = treeRead('- button "Add" [ref=e1]', (elements) => [
      {
        className: "ListPage",
        children: [elements("error", "e9"), elements("rows", [])],
      },
    ]);
    expect(renderPageObjectTree(objects)).toBe("ListPage\n  rows: []");
  });

  it("says when no Page Object is on the page", () => {
    expect(renderPageObjectTree([])).toBe("No Page Object is on the page.");
  });

  it("marks a child that threw inside a Page Object that is not on the page by its path, never as the absent Page Object", () => {
    const { objects } = treeRead('- button "Add" [ref=e1]', (elements) => [
      { className: "Shell.panel", threw: "no panel", children: [] },
      {
        className: "ListPage",
        children: [
          {
            kind: "objects",
            name: "items",
            objects: [
              { className: "Shell.rows", threw: "no rows", children: [] },
            ],
          },
          elements("add", "e1"),
        ],
      },
    ]);
    expect(renderPageObjectTree(objects)).toBe(
      [
        "Shell.panel: (threw, see above)",
        "ListPage",
        "  items:",
        "    - Shell.rows: (threw, see above)",
        '  add: button "Add"',
      ].join("\n")
    );
  });

  it("marks a child whose code threw where it would have been, never as [] or left out", () => {
    const { objects } = treeRead('- button "Add" [ref=e1]', (elements) => [
      {
        className: "ListPage",
        children: [
          elements("add", "e1"),
          { kind: "threw", name: "rows", error: "no rows" },
          { kind: "threw", name: "dialog", error: "no dialog" },
          elements("error", "e9"),
        ],
      },
    ]);
    expect(renderPageObjectTree(objects)).toBe(
      [
        "ListPage",
        '  add: button "Add"',
        "  rows: (threw, see above)",
        "  dialog: (threw, see above)",
      ].join("\n")
    );
  });
});

describe("renderPageObjectTreeChanges", () => {
  it("is absent when nothing changed", () => {
    const read = editor("Draft", [[1, "Why"]]);
    expect(renderPageObjectTreeChanges(read, read)).toBeUndefined();
  });

  it("shows a changed value as old → new, keeping the role and name once", () => {
    expect(
      renderPageObjectTreeChanges(editor("Draft", []), editor("Final", []))
    ).toBe(
      [
        "SurveyEditorPage",
        '  surveyName: textbox "Survey name": Draft → Final',
      ].join("\n")
    );
  });

  it('shows a changed state as the whole line old → new, and an empty value as ""', () => {
    expect(
      renderPageObjectTreeChanges(
        cardWith("required", 'switch "Required"'),
        cardWith("required", 'switch "Required" [checked]')
      )
    ).toBe('Card\n  required: switch "Required" → switch "Required" [checked]');
    expect(
      renderPageObjectTreeChanges(
        cardWith("name", 'textbox "Name"'),
        cardWith("name", 'textbox "Name": Ada')
      )
    ).toBe('Card\n  name: textbox "Name": "" → Ada');
  });

  it("shows an unnamed generic's changed text as its text", () => {
    const count = (n: number) =>
      treeRead(`- generic [ref=e1]: ${n}`, (elements) => [
        { className: "Counter", children: [elements("count", "e1")] },
      ]);
    expect(renderPageObjectTreeChanges(count(3), count(4))).toBe(
      "Counter\n  count: text: 3 → 4"
    );
  });

  it("compares the text of a span of text the capture kept as a node", () => {
    const named = (text: string) =>
      treeRead(
        `- listitem [ref=e1]:\n  - generic [ref=e2]: ${text}`,
        (elements) => [
          { className: "Item", children: [elements("name", "e2")] },
        ]
      );
    expect(
      renderPageObjectTreeChanges(named("Milk"), named("Milk"))
    ).toBeUndefined();
    expect(renderPageObjectTreeChanges(named("Milk"), named("Oat milk"))).toBe(
      "Item\n  name: text: Milk → Oat milk"
    );
  });

  /** A Card whose `options` list holds `items`, each by its ref and text. */
  const options = (items: [string, string][]) =>
    treeRead(
      [
        '- list "Options" [ref=e1]:',
        ...items.map(([ref, text]) => `  - listitem [ref=${ref}]: ${text}`),
      ].join("\n"),
      (elements) => [
        { className: "Card", children: [elements("options", "e1")] },
      ]
    );

  it("shows only what changed inside an element, each item by its own identity", () => {
    expect(
      renderPageObjectTreeChanges(
        options([
          ["e2", "A"],
          ["e3", "B"],
          ["e4", "C"],
        ]),
        options([
          ["e2", "A"],
          ["e3", "B2"],
          ["e5", "D"],
        ])
      )
    ).toBe(
      [
        "Card",
        "  options:",
        "    - listitem: B → B2",
        "    + - listitem: D",
        "    - listitem: C (removed)",
      ].join("\n")
    );
  });

  it("reads an item that took another's old text as changed, not as moved", () => {
    expect(
      renderPageObjectTreeChanges(
        options([
          ["e2", "A"],
          ["e3", "B"],
        ]),
        options([
          ["e2", "B"],
          ["e3", "C"],
        ])
      )
    ).toBe(
      [
        "Card",
        "  options:",
        "    - listitem: A → B",
        "    - listitem: B → C",
      ].join("\n")
    );
  });

  it("marks an element that left a collection child (removed), and one that joined it in full after +", () => {
    const rows = (refs: string[]) =>
      treeRead(
        '- row "a" [ref=e1]\n- row "b" [ref=e2]\n- row "c" [ref=e3]',
        (elements) => [
          { className: "Table", children: [elements("selected", refs)] },
        ]
      );
    expect(
      renderPageObjectTreeChanges(rows(["e1", "e2"]), rows(["e2", "e3"]))
    ).toBe(
      [
        "Table",
        "  selected:",
        '    - row "a" (removed)',
        '    + - row "c"',
      ].join("\n")
    );
  });

  it("shows a collection whose elements only changed order as (reordered), with its elements in their new order", () => {
    expect(
      renderPageObjectTreeChanges(
        shoppingList([
          ["e2", "Milk"],
          ["e3", "Bread"],
          ["e4", "Apples"],
        ]),
        shoppingList([
          ["e4", "Apples"],
          ["e3", "Bread"],
          ["e2", "Milk"],
        ])
      )
    ).toBe(
      [
        "ShoppingList",
        "  items: (reordered)",
        "    - listitem: Apples",
        "    - listitem: Bread",
        "    - listitem: Milk",
      ].join("\n")
    );
  });

  it("says nothing of the order when something else in the collection changed too", () => {
    expect(
      renderPageObjectTreeChanges(
        shoppingList([
          ["e2", "Milk"],
          ["e3", "Bread"],
        ]),
        shoppingList([
          ["e3", "Bread"],
          ["e2", "Milk"],
          ["e4", "Apples"],
        ])
      )
    ).toBe(["ShoppingList", "  items:", "    + - listitem: Apples"].join("\n"));
  });

  it("shows elements the page made anew in another order as (reordered), since core pairs them by their content", () => {
    expect(
      renderPageObjectTreeChanges(
        shoppingList([
          ["e2", "Milk"],
          ["e3", "Bread"],
        ]),
        shoppingList([
          ["e5", "Bread"],
          ["e6", "Milk"],
        ])
      )
    ).toBe(
      [
        "ShoppingList",
        "  items: (reordered)",
        "    - listitem: Bread",
        "    - listitem: Milk",
      ].join("\n")
    );
  });

  it("says nothing of the order of an element child that is not a collection, though its Locator matched several", () => {
    const list = (order: [string, string][]) =>
      treeRead(
        [
          "- list [ref=e1]:",
          ...order.map(([ref, name]) => `  - listitem [ref=${ref}]: ${name}`),
        ].join("\n"),
        (elements) => [
          {
            className: "ShoppingList",
            children: [
              {
                ...elements(
                  "item",
                  order.map(([ref]) => ref)
                ),
                collection: false,
              },
            ],
          },
        ]
      );
    expect(
      renderPageObjectTreeChanges(
        list([
          ["e2", "Milk"],
          ["e3", "Bread"],
        ]),
        list([
          ["e3", "Bread"],
          ["e2", "Milk"],
        ])
      )
    ).toBeUndefined();
  });

  // Issue #1834.
  describe("for a declared element whose content only changed order", () => {
    const single = (name: string, yaml: string[]) =>
      treeRead(yaml.join("\n"), (elements) => [
        { className: "ShoppingList", children: [elements(name, "e1")] },
      ]);
    const list = (...items: [string, string][]) =>
      single("list", [
        "- list [ref=e1]:",
        ...items.map(([ref, name]) => `  - listitem [ref=${ref}]: ${name}`),
      ]);
    const [milk, bread, apples] = [
      ["e2", "Milk"],
      ["e3", "Bread"],
      ["e4", "Apples"],
    ] satisfies [string, string][];

    it("marks the child (reordered), with its content in the new order", () => {
      expect(
        renderPageObjectTreeChanges(
          list(milk!, bread!, apples!),
          list(apples!, bread!, milk!)
        )
      ).toBe(
        [
          "ShoppingList",
          "  list: (reordered)",
          "    - listitem: Apples",
          "    - listitem: Bread",
          "    - listitem: Milk",
        ].join("\n")
      );
    });

    it("marks the child when the order changed deeper in it, as the rows of a table in a card", () => {
      const card = (...rows: [string, string][]) =>
        single("card", [
          `- region "Quotes" [ref=e1]:`,
          `  - heading "Quotes" [ref=e2]`,
          `  - table [ref=e3]:`,
          ...rows.flatMap(([ref, name]) => [
            `    - row "${name}" [ref=${ref}]:`,
            `      - cell "${name}" [ref=${ref}1]`,
          ]),
        ]);
      expect(
        renderPageObjectTreeChanges(
          card(["e4", "ZZZ"], ["e5", "AAA"]),
          card(["e5", "AAA"], ["e4", "ZZZ"])
        )
      ).toBe(
        [
          "ShoppingList",
          "  card: (reordered)",
          `    - heading "Quotes"`,
          "    - table:",
          `      - row "AAA":`,
          `        - cell "AAA"`,
          `      - row "ZZZ":`,
          `        - cell "ZZZ"`,
        ].join("\n")
      );
    });

    it("lists what else changed in it and says nothing of the order then, as for a collection", () => {
      expect(
        renderPageObjectTreeChanges(
          list(milk!, bread!),
          list(bread!, milk!, ["e5", "Eggs"])
        )
      ).toBe(["ShoppingList", "  list:", "    + - listitem: Eggs"].join("\n"));
    });

    // Core pairs an element the page made anew by its content, which two
    // that read alike do not tell apart.
    it("lists items that read alike as gone and new when the page made them anew, in a collection too", () => {
      const [old, now] = [
        [milk!, bread!, ["e4", "Milk"]],
        [
          ["e5", "Bread"],
          ["e6", "Milk"],
          ["e7", "Milk"],
        ],
      ] satisfies [string, string][][];
      const lines = [
        "    - listitem: Milk (removed)",
        "    - listitem: Milk (removed)",
        "    + - listitem: Milk",
        "    + - listitem: Milk",
      ];
      const sorted = (changes: string | undefined) =>
        changes!.split("\n").sort();
      expect(
        sorted(renderPageObjectTreeChanges(list(...old!), list(...now!)))
      ).toEqual(["ShoppingList", "  list:", ...lines].sort());
      expect(
        sorted(
          renderPageObjectTreeChanges(shoppingList(old!), shoppingList(now!))
        )
      ).toEqual(["ShoppingList", "  items:", ...lines].sort());
    });

    it("lists what changed in elements of a collection, though others did not change and the same lines then stand in another order", () => {
      const rows = (...checked: string[]) =>
        treeRead(
          ["e1", "e2", "e3"]
            .flatMap((ref) => [
              `- row "${ref}" [ref=${ref}]:`,
              `  - checkbox${checked.includes(ref) ? " [checked]" : ""} [ref=${ref}1]`,
            ])
            .join("\n"),
          (elements) => [
            {
              className: "Table",
              children: [elements("rows", ["e1", "e2", "e3"])],
            },
          ]
        );
      expect(renderPageObjectTreeChanges(rows("e1"), rows("e2"))).toBe(
        [
          "Table",
          "  rows:",
          `    - row "e1":`,
          "      - checkbox [checked] → checkbox",
          `    - row "e2":`,
          "      - checkbox → checkbox [checked]",
        ].join("\n")
      );
    });

    // A click on a sort button in the element moves the focus to it.
    describe("when its table is sorted by a button in it", () => {
      const table = (
        button: string,
        ...rows: [ref: string, name: string, checkbox?: string][]
      ) =>
        single("table", [
          "- table [ref=e1]:",
          `  - button "Name"${button} [ref=e2]`,
          ...rows.flatMap(([ref, name, checkbox]) => [
            `  - row "${name}" [ref=${ref}]${checkbox ? ":" : ""}`,
            ...(checkbox ? [`    - ${checkbox} [ref=${ref}1]`] : []),
          ]),
        ]);

      it("marks the child, with the focus where it is now", () => {
        expect(
          renderPageObjectTreeChanges(
            table("", ["e3", "Pear"], ["e4", "Fig"]),
            table(" [active]", ["e4", "Fig"], ["e3", "Pear"])
          )
        ).toBe(
          [
            "ShoppingList",
            "  table: (reordered)",
            `    - button "Name" [active]`,
            `    - row "Fig"`,
            `    - row "Pear"`,
          ].join("\n")
        );
      });

      it("says where the focus went when the order did not change", () => {
        expect(
          renderPageObjectTreeChanges(
            table("", ["e3", "Pear"], ["e4", "Fig"]),
            table(" [active]", ["e3", "Pear"], ["e4", "Fig"])
          )
        ).toBe(
          [
            "ShoppingList",
            "  table:",
            `    - button "Name" → button "Name" [active]`,
          ].join("\n")
        );
      });

      it("lists a row that came or went and says nothing of the order", () => {
        const [pear, fig, plum] = [
          ["e3", "Pear"],
          ["e4", "Fig"],
          ["e5", "Plum"],
        ] satisfies [string, string][];
        expect(
          renderPageObjectTreeChanges(
            table("", pear!, fig!),
            table(" [active]", fig!, pear!, plum!)
          )
        ).toContain(`+ - row "Plum"`);
        expect(
          renderPageObjectTreeChanges(
            table("", pear!, fig!, plum!),
            table(" [active]", fig!, pear!)
          )
        ).toContain(`- row "Plum" (removed)`);
      });

      it("lists what changed in rows that stayed, though the same lines then stand in another order", () => {
        expect(
          renderPageObjectTreeChanges(
            table(
              "",
              ["e3", "Pear", "checkbox [checked]"],
              ["e4", "Fig", "checkbox"]
            ),
            table(
              "",
              ["e3", "Pear", "checkbox"],
              ["e4", "Fig", "checkbox [checked]"]
            )
          )
        ).toBe(
          [
            "ShoppingList",
            "  table:",
            `    - row "Pear":`,
            "      - checkbox [checked] → checkbox",
            `    - row "Fig":`,
            "      - checkbox → checkbox [checked]",
          ].join("\n")
        );
      });
    });

    it("says nothing when items that read alike swapped places", () => {
      expect(
        renderPageObjectTreeChanges(
          list(["e2", "Milk"], ["e3", "Milk"]),
          list(["e3", "Milk"], ["e2", "Milk"])
        )
      ).toBeUndefined();
    });

    it("marks the child when the order changed only past the lines the tree shows of it", () => {
      const rows = Array.from(
        { length: 60 },
        (_, at) => [`e${at + 2}`, `Row ${at}`] satisfies [string, string]
      );
      const changes = renderPageObjectTreeChanges(
        list(...rows),
        list(...rows.slice(0, 58), rows[59]!, rows[58]!)
      )!.split("\n");
      expect(changes[1]).toBe("  list: (reordered)");
      expect(changes.at(-1)).toMatch(/more lines not shown/);
    });

    it("marks a collection whose own elements stand as they did, with the order changed inside one", () => {
      const columns = (...items: [string, string][]) =>
        treeRead(
          [
            "- list [ref=e1]:",
            ...items.map(([ref, name]) => `  - listitem [ref=${ref}]: ${name}`),
          ].join("\n"),
          (elements) => [
            { className: "Board", children: [elements("columns", ["e1"])] },
          ]
        );
      expect(
        renderPageObjectTreeChanges(
          columns(milk!, bread!),
          columns(bread!, milk!)
        )
      ).toBe(
        [
          "Board",
          "  columns: (reordered)",
          "    - list:",
          "      - listitem: Bread",
          "      - listitem: Milk",
        ].join("\n")
      );
    });
  });

  it("shows a collection whose Page Objects only changed order as (reordered), with them in their new order", () => {
    expect(
      renderPageObjectTreeChanges(
        editor("Draft", [
          [1, "Why"],
          [2, "Age"],
        ]),
        editor("Draft", [
          [2, "Age"],
          [1, "Why"],
        ])
      )
    ).toBe(
      [
        "SurveyEditorPage",
        "  questions: (reordered)",
        "    - QuestionCard po2",
        '        headline: textbox "Question": Age',
        "    - QuestionCard po1",
        '        headline: textbox "Question": Why',
      ].join("\n")
    );
  });

  it("marks a Page Object that went away by its id, and shows one that appeared in full, with its children and id", () => {
    expect(
      renderPageObjectTreeChanges(
        editor("Draft", [
          [1, "Why"],
          [2, "Age"],
        ]),
        editor("Draft", [
          [2, "Age"],
          [3, "Else"],
        ])
      )
    ).toBe(
      [
        "SurveyEditorPage",
        "  questions:",
        "    - QuestionCard po1 (removed)",
        "    + QuestionCard po3",
        '        headline: textbox "Question": Else',
      ].join("\n")
    );
  });

  it("keeps the first child of a Page Object without an id that went away", () => {
    const list = (texts: string[]) =>
      treeRead(
        texts.map((text, at) => `- cell [ref=e${at + 1}]: ${text}`).join("\n"),
        (elements) => [
          {
            className: "ListPage",
            children: [
              {
                kind: "objects",
                name: "rows",
                objects: texts.map((_, at) => ({
                  className: "Row",
                  children: [elements("name", `e${at + 1}`)],
                })),
              },
            ],
          },
        ]
      );
    expect(renderPageObjectTreeChanges(list(["a", "b"]), list(["a"]))).toBe(
      "ListPage\n  rows:\n    - Row (removed), was: name: cell: b"
    );
  });

  it("shows a page's top Page Object that was replaced as removed, then added in full", () => {
    const summary = treeRead(
      '- heading "Draft" [level=1] [ref=e5]',
      (elements) => [
        { className: "SurveySummaryPage", children: [elements("title", "e5")] },
      ]
    );
    expect(renderPageObjectTreeChanges(editor("Draft", []), summary)).toBe(
      [
        "- SurveyEditorPage (removed)",
        "+ SurveySummaryPage",
        '    title: heading "Draft" [level=1]',
      ].join("\n")
    );
  });

  it("marks a child that appeared with + and one that went away with (removed)", () => {
    const before = treeRead("- alert [ref=e1]: Required", (elements) => [
      { className: "Page", children: [elements("error", "e1")] },
    ]);
    const after = treeRead("- dialog [ref=e2]", () => [
      {
        className: "Page",
        children: [
          {
            kind: "object",
            name: "dialog",
            object: {
              className: "Dialog",
              id: pageObjectIdOf(4),
              children: [],
            },
          },
        ],
      },
    ]);
    expect(renderPageObjectTreeChanges(before, after)).toBe(
      [
        "Page",
        "  error: alert: Required (removed)",
        "  + dialog: Dialog po4",
      ].join("\n")
    );
  });

  it("shows a child that threw with its error where it appears, since no block comes with a change, and says nothing while it keeps throwing", () => {
    const threw = (yaml: string, error = "no rows") =>
      treeRead(yaml, (elements) => [
        {
          className: "Page",
          children: [
            { kind: "threw", name: "rows", error },
            elements("title", "e1"),
          ],
        },
      ]);
    const fine = (yaml: string) =>
      treeRead(yaml, (elements) => [
        {
          className: "Page",
          children: [elements("rows", []), elements("title", "e1")],
        },
      ]);
    const title = '- heading "Draft" [ref=e1]';

    expect(
      renderPageObjectTreeChanges(threw(title), threw(title))
    ).toBeUndefined();
    expect(renderPageObjectTreeChanges(fine(title), threw(title))).toBe(
      ["Page", "  rows (removed)", "  + rows: (threw no rows)"].join("\n")
    );
    expect(
      renderPageObjectTreeChanges(threw(title), threw(title, "no list"))
    ).toBe(["Page", "  rows: (threw no rows) → (threw no list)"].join("\n"));
    expect(renderPageObjectTreeChanges(threw(title), fine(title))).toBe(
      ["Page", "  rows (removed)", "  + rows: []"].join("\n")
    );
  });

  it("shows a path marker that appeared or went away, with its error, and one whose error changed as removed and added", () => {
    const marked = (...errors: string[]) =>
      treeRead("- heading [ref=e1]", () =>
        errors.map((threw, at) => ({
          className: `Shell.panel${at}`,
          threw,
          children: [],
        }))
      );

    expect(
      renderPageObjectTreeChanges(marked("no panel"), marked("no panel"))
    ).toBe(undefined);
    expect(renderPageObjectTreeChanges(marked(), marked("no panel"))).toBe(
      "+ Shell.panel0: (threw no panel)"
    );
    expect(renderPageObjectTreeChanges(marked("no panel"), marked())).toBe(
      "- Shell.panel0 (removed)"
    );
    expect(
      renderPageObjectTreeChanges(marked("no panel"), marked("no list"))
    ).toBe(
      ["- Shell.panel0 (removed)", "+ Shell.panel0: (threw no list)"].join("\n")
    );
  });

  it("shows a path marker inside a list whose error changed as removed and added, and says nothing while it keeps the same error", () => {
    const nested = (error: string) =>
      treeRead("- heading [ref=e1]", () => [
        {
          className: "Page",
          children: [
            {
              kind: "objects",
              name: "panels",
              objects: [
                { className: "Shell.panel.rows", threw: error, children: [] },
              ],
            },
          ],
        },
      ]);

    expect(
      renderPageObjectTreeChanges(nested("no rows"), nested("no rows"))
    ).toBe(undefined);
    expect(
      renderPageObjectTreeChanges(nested("no rows"), nested("no list"))
    ).toBe(
      [
        "Page",
        "  panels:",
        "    - Shell.panel.rows (removed)",
        "    + Shell.panel.rows: (threw no list)",
      ].join("\n")
    );
  });

  it("takes two Page Objects of different classes at one position of a list, neither with an id, for one removed and one added", () => {
    const panels = (className: string) =>
      treeRead("- heading [ref=e1]", () => [
        {
          className: "Page",
          children: [
            {
              kind: "objects",
              name: "panels",
              objects: [{ className, children: [] }],
            },
          ],
        },
      ]);

    expect(renderPageObjectTreeChanges(panels("Left"), panels("Right"))).toBe(
      ["Page", "  panels:", "    - Left (removed)", "    + Right"].join("\n")
    );
  });

  it("takes two Page Objects of one class with different ids for two, one removed and one added", () => {
    const rows = (n: number) =>
      treeRead("- heading [ref=e1]", () => [
        { className: "Row", id: pageObjectIdOf(n), children: [] },
      ]);

    expect(renderPageObjectTreeChanges(rows(1), rows(2))).toBe(
      ["- Row po1 (removed)", "+ Row po2"].join("\n")
    );
  });

  /** A Page Object `Item` whose single element `card` is an article holding `lines`. */
  const article = (...lines: string[]) =>
    treeRead(
      [
        "- article [ref=e1]:",
        '  - heading "Milk" [level=3] [ref=e2]',
        ...lines.map((line) => `  ${line}`),
      ].join("\n"),
      (elements) => [{ className: "Item", children: [elements("card", "e1")] }]
    );

  /** A Page Object `Page` whose child `name` holds the elements `refs` name in the capture `lines` write. */
  const holding = (lines: string[], refs: string | string[], name = "el") =>
    treeRead(lines.join("\n"), (elements) => [
      { className: "Page", children: [elements(name, refs)] },
    ]);

  describe("inside a declared element", () => {
    it("shows a change inside a single element below the child's name, not on its line", () => {
      expect(
        renderPageObjectTree(article('- button "Remove" [ref=e3]').objects)
      ).toContain("card: article:");
      expect(
        renderPageObjectTreeChanges(
          article('- button "Remove" [ref=e3]'),
          article('- button "Remove" [active] [ref=e3]')
        )
      ).toBe(
        [
          "Item",
          "  card:",
          '    - button "Remove" → button "Remove" [active]',
        ].join("\n")
      );
    });

    it("keeps a single element's own change on the child's line, and every change inside it below, nested under its own node", () => {
      const row = (selected: boolean, checked: boolean, count: number) =>
        treeRead(
          [
            `- row "Milk"${selected ? " [selected]" : ""} [ref=e1]:`,
            `  - checkbox "Pick"${checked ? " [checked]" : ""} [ref=e2]`,
            `  - cell [ref=e3]: ${count}`,
          ].join("\n"),
          (elements) => [
            { className: "Item", children: [elements("row", "e1")] },
          ]
        );
      expect(
        renderPageObjectTreeChanges(row(false, false, 2), row(true, true, 3))
      ).toBe(
        [
          "Item",
          '  row: row "Milk" → row "Milk" [selected]',
          '    - checkbox "Pick" → checkbox "Pick" [checked]',
          "    - cell: 2 → 3",
        ].join("\n")
      );
      const grid = (selected: boolean, count: number) =>
        holding(
          [
            '- grid "Cart" [ref=e1]:',
            `  - row "Milk"${selected ? " [selected]" : ""} [ref=e2]:`,
            `    - cell [ref=e3]: ${count}`,
          ],
          "e1"
        );
      expect(renderPageObjectTreeChanges(grid(false, 2), grid(true, 3))).toBe(
        [
          "Page",
          "  el:",
          '    - row "Milk" → row "Milk" [selected]',
          "      - cell: 2 → 3",
        ].join("\n")
      );
    });

    /** A Page Object `Tabs` whose single element `tab` is a link to `url`. */
    const tab = (url: string, active = false) =>
      treeRead(
        [
          "- navigation [ref=e1]:",
          `  - link "Settings"${active ? " [active]" : ""} [ref=e2]:`,
          `    - /url: ${url}`,
        ].join("\n"),
        (elements) => [{ className: "Tabs", children: [elements("tab", "e2")] }]
      );

    it("shows a link that only took the focus as its line old → new, without its unchanged URL", () => {
      expect(
        renderPageObjectTreeChanges(tab("#settings"), tab("#settings", true))
      ).toBe('Tabs\n  tab: link "Settings" → link "Settings" [active]');
    });

    it("shows a link whose URL changed with the URL as old → new below its line", () => {
      expect(
        renderPageObjectTreeChanges(
          tab("/results?page=2"),
          tab("/results?page=3")
        )
      ).toBe(
        [
          "Tabs",
          '  tab: link "Settings":',
          '    - /url: "/results?page=2" → "/results?page=3"',
        ].join("\n")
      );
      expect(
        renderPageObjectTreeChanges(
          tab("/results?page=2"),
          tab("/results?page=3", true)
        )
      ).toBe(
        [
          "Tabs",
          '  tab: link "Settings" → link "Settings" [active]',
          '    - /url: "/results?page=2" → "/results?page=3"',
        ].join("\n")
      );
    });

    /** A textbox `e1` named Name, with `placeholder` and `value` when given. */
    const textbox = (placeholder?: string, value?: string) =>
      holding(
        placeholder === undefined
          ? [`- textbox "Name" [ref=e1]${value ? `: ${value}` : ""}`]
          : [
              '- textbox "Name" [ref=e1]:',
              `  - /placeholder: ${placeholder}`,
              ...(value ? [`  - text: ${value}`] : []),
            ],
        "e1"
      );

    it('shows a value that came or went as old → new with "" for none, and a property that came or went as added or removed', () => {
      expect(
        renderPageObjectTreeChanges(textbox("Type"), textbox("Type", "Ada"))
      ).toBe('Page\n  el: textbox "Name": "" → Ada');
      expect(
        renderPageObjectTreeChanges(textbox("Type", "Ada"), textbox("Type"))
      ).toBe('Page\n  el: textbox "Name": Ada → ""');
      expect(
        renderPageObjectTreeChanges(
          textbox(undefined, "Hello"),
          textbox("Type", "Hello")
        )
      ).toBe(
        [
          "Page",
          '  el: textbox "Name": Hello',
          "    + - /placeholder: Type",
        ].join("\n")
      );
      expect(
        renderPageObjectTreeChanges(
          textbox("Type", "Hello"),
          textbox(undefined, "Hello")
        )
      ).toBe(
        [
          "Page",
          '  el: textbox "Name": Hello',
          "    - /placeholder: Type (removed)",
        ].join("\n")
      );
    });

    it("shows a wrapper without text that went away as what went with it, and one that came as what it brought", () => {
      const editing = article(
        "- generic [ref=e3]:",
        '  - button "Save" [ref=e4]',
        '  - button "Cancel" [ref=e5]'
      );
      expect(renderPageObjectTreeChanges(editing, article())).toBe(
        [
          "Item",
          "  card:",
          '    - button "Save" (removed)',
          '    - button "Cancel" (removed)',
        ].join("\n")
      );
      expect(renderPageObjectTreeChanges(article(), editing)).toBe(
        [
          "Item",
          "  card:",
          '    + - button "Save"',
          '      - button "Cancel"',
        ].join("\n")
      );
      const wrapper = [
        '- heading "Title" [ref=e0]',
        "- generic [ref=e1]:",
        '  - button "Save" [ref=e2]',
        '  - button "Cancel" [ref=e3]',
      ];
      const gone = ['- heading "Title" [ref=e0]'];
      const removed = [
        '    - button "Save" (removed)',
        '    - button "Cancel" (removed)',
      ];
      expect(
        renderPageObjectTreeChanges(holding(wrapper, "e1"), holding(gone, "e1"))
      ).toBe(["Page", "  el:", ...removed].join("\n"));
      expect(
        renderPageObjectTreeChanges(
          holding(wrapper, ["e1"], "els"),
          holding(gone, ["e1"], "els")
        )
      ).toBe(["Page", "  els:", ...removed].join("\n"));
    });

    it("shows a visible element that went with a wrapper, and nothing when nothing visible went", () => {
      expect(
        renderPageObjectTreeChanges(
          article("- generic [ref=e3]:", "  - img [ref=e4]"),
          article()
        )
      ).toBe(["Item", "  card:", "    - img (removed)"].join("\n"));
      expect(
        renderPageObjectTreeChanges(article("- generic [ref=e3]"), article())
      ).toBeUndefined();
    });

    it("shows a wrapper's own text that went, came or changed as text", () => {
      const selection = (selected: number) =>
        treeRead(
          [
            '- region "Selection" [ref=e1]:',
            "  - generic [ref=e2]:",
            ...(selected ? [`    - text: ${selected} selected`] : []),
            '    - button "Clear" [ref=e3]',
          ].join("\n"),
          (elements) => [
            { className: "List", children: [elements("selection", "e1")] },
          ]
        );
      expect(renderPageObjectTreeChanges(selection(2), selection(0))).toBe(
        ["List", "  selection:", "    - text: 2 selected (removed)"].join("\n")
      );
      expect(renderPageObjectTreeChanges(selection(0), selection(2))).toBe(
        ["List", "  selection:", "    + - text: 2 selected"].join("\n")
      );
      expect(renderPageObjectTreeChanges(selection(2), selection(3))).toBe(
        ["List", "  selection:", "    - text: 2 selected → 3 selected"].join(
          "\n"
        )
      );
    });

    /** A paragraph `e1` with `texts` around a button. */
    const paragraph = (...texts: string[]) =>
      holding(
        [
          "- paragraph [ref=e1]:",
          `  - text: ${texts[0]}`,
          '  - button "B" [ref=e2]',
          ...texts.slice(1).map((text) => `  - text: ${text}`),
        ],
        "e1"
      );

    it("shows a node's texts around an element inside it as its texts before and after", () => {
      expect(
        renderPageObjectTreeChanges(
          paragraph("Hello", "World"),
          holding(
            [
              "- paragraph [ref=e1]:",
              '  - button "B" [ref=e2]',
              "  - text: World",
            ],
            "e1"
          )
        )
      ).toBe("Page\n  el: paragraph: Hello World → World");
      expect(
        renderPageObjectTreeChanges(
          paragraph("Hello", "World"),
          paragraph("World", "Changed")
        )
      ).toBe("Page\n  el: paragraph: Hello World → World Changed");
      expect(
        renderPageObjectTreeChanges(
          paragraph("Hello"),
          paragraph("Hello", "World")
        )
      ).toBe("Page\n  el: paragraph: Hello → Hello World");
      expect(
        renderPageObjectTreeChanges(
          paragraph("Hello"),
          holding(
            [
              "- paragraph [ref=e1]:",
              '  - button "B" [ref=e2]',
              "  - text: Hello",
            ],
            "e1"
          )
        )
      ).toBe("Page\n  el: paragraph: Hello … → … Hello");
    });

    it("shows a wrapper that took a role and a name as its line old → new", () => {
      const tools = (named: boolean) =>
        holding(
          [
            `- ${named ? 'group "Tools"' : "generic"} [ref=e1]:`,
            '  - button "Cut" [ref=e2]',
            '  - button "Copy" [ref=e3]',
          ],
          "e1"
        );
      expect(renderPageObjectTreeChanges(tools(false), tools(true))).toBe(
        'Page\n  el: generic → group "Tools"'
      );
    });

    it("shows a change inside a node under that node, not under a sibling that went away", () => {
      const card = (withB: boolean, active: boolean) =>
        holding(
          [
            "- generic [ref=e1]:",
            ...(withB ? ['  - button "B" [ref=e2]'] : []),
            "  - article [ref=e3]:",
            `    - button "A"${active ? " [active]" : ""} [ref=e4]`,
          ],
          "e1"
        );
      expect(
        renderPageObjectTreeChanges(card(true, false), card(false, true))
      ).toBe(
        [
          "Page",
          "  el:",
          '    - button "B" (removed)',
          "    - article:",
          '      - button "A" → button "A" [active]',
        ].join("\n")
      );
      const cards = (active: boolean) =>
        holding(
          [
            "- article [ref=e1]:",
            `  - button "A"${active ? " [active]" : ""} [ref=e2]`,
            "- article [ref=e3]:",
            '  - button "C" [ref=e4]',
          ],
          ["e1", "e3"],
          "els"
        );
      expect(renderPageObjectTreeChanges(cards(false), cards(true))).toBe(
        [
          "Page",
          "  els:",
          "    - article:",
          '      - button "A" → button "A" [active]',
        ].join("\n")
      );
    });

    it("says nothing of a wrapper without a name that went or came around content that stayed", () => {
      expect(
        renderPageObjectTreeChanges(
          article("- generic [ref=e3]:", '  - button "Save" [ref=e4]'),
          article('- button "Save" [ref=e4]')
        )
      ).toBeUndefined();
      expect(
        renderPageObjectTreeChanges(
          article('- button "Save" [ref=e4]'),
          article("- generic [ref=e3]:", '  - button "Save" [ref=e4]')
        )
      ).toBeUndefined();
    });

    it("shows a changed text below a node whose line changed too, when the text does not sit on its line", () => {
      const item = (selected: boolean, text: string) =>
        holding(
          [
            `- listitem${selected ? " [selected]" : ""} [ref=e1]:`,
            `  - text: ${text}`,
            '  - button "B" [ref=e2]',
          ],
          "e1"
        );
      expect(
        renderPageObjectTreeChanges(item(false, "Old"), item(true, "New"))
      ).toBe(
        [
          "Page",
          "  el: listitem → listitem [selected]",
          "    - text: Old → New",
        ].join("\n")
      );
    });

    it("shows a declared wrapper's own text below the child's name when more than it changed", () => {
      const selection = (count: number, active: boolean) =>
        holding(
          [
            "- generic [ref=e1]:",
            `  - text: ${count} selected`,
            `  - button "Clear"${active ? " [active]" : ""} [ref=e2]`,
          ],
          "e1"
        );
      expect(
        renderPageObjectTreeChanges(selection(2, false), selection(3, true))
      ).toBe(
        [
          "Page",
          "  el:",
          "    - text: 2 selected → 3 selected",
          '    - button "Clear" → button "Clear" [active]',
        ].join("\n")
      );
    });

    it("shows the text a named wrapper brought around content that stayed", () => {
      expect(
        renderPageObjectTreeChanges(
          article('- button "Save" [ref=e4]'),
          article(
            '- group "Actions" [ref=e3]:',
            "  - text: Hi",
            '  - button "Save" [ref=e4]'
          )
        )
      ).toBe(
        [
          "Item",
          "  card:",
          '    + - group "Actions"',
          "      + - text: Hi",
        ].join("\n")
      );
    });

    it("shows what changed in content the page moved into a new wrapper, under that content", () => {
      expect(
        renderPageObjectTreeChanges(
          holding(
            [
              "- generic [ref=e1]:",
              "  - article [ref=e2]:",
              '    - heading "Old" [ref=e3]',
            ],
            "e1"
          ),
          holding(
            [
              "- generic [ref=e1]:",
              "  - generic [ref=e4]:",
              "    - article [ref=e2]:",
              '      - heading "New" [ref=e5]',
            ],
            "e1"
          )
        )
      ).toBe(
        [
          "Page",
          "  el:",
          "    - article:",
          '      + - heading "New"',
          '      - heading "Old" (removed)',
        ].join("\n")
      );
      expect(
        renderPageObjectTreeChanges(
          holding(
            [
              "- generic [ref=e1]:",
              "  - article [ref=e2]:",
              '    - button "Go" [ref=e3]',
            ],
            "e1"
          ),
          holding(
            [
              "- generic [ref=e1]:",
              '  - region "Panel" [ref=e4]:',
              "    - article [ref=e2]:",
              '      - button "Go" [disabled] [ref=e3]',
            ],
            "e1"
          )
        )
      ).toBe(
        [
          "Page",
          "  el:",
          '    + - region "Panel"',
          "      - article:",
          '        - button "Go" → button "Go" [disabled]',
        ].join("\n")
      );
    });

    it("shows a named wrapper that came around content that stayed by its own line alone", () => {
      expect(
        renderPageObjectTreeChanges(
          article('- button "Save" [ref=e4]'),
          article('- group "Actions" [ref=e3]:', '  - button "Save" [ref=e4]')
        )
      ).toBe(["Item", "  card:", '    + - group "Actions"'].join("\n"));
    });

    it("shows the props a named wrapper brought around content that stayed below its line", () => {
      expect(
        renderPageObjectTreeChanges(
          article("- img [ref=e4]"),
          article(
            '- link "Open" [ref=e3]:',
            "  - /url: /details",
            "  - img [ref=e4]"
          )
        )
      ).toBe(
        [
          "Item",
          "  card:",
          '    + - link "Open"',
          "      + - /url: /details",
        ].join("\n")
      );
    });

    it("keeps a text that came to a single wrapper below the child's name, as `+` there would read as the child's", () => {
      const note = (...text: string[]) =>
        holding(
          ["- generic [ref=e1]:", ...text, '  - button "Go" [ref=e2]'],
          "e1"
        );
      expect(renderPageObjectTreeChanges(note(), note("  - text: Hi"))).toBe(
        ["Page", "  el:", "    + - text: Hi"].join("\n")
      );
      expect(renderPageObjectTreeChanges(note("  - text: Hi"), note())).toBe(
        ["Page", "  el: text: Hi (removed)"].join("\n")
      );
    });

    it("shows a named wrapper that went around content that stayed as what went with it, its own text", () => {
      expect(
        renderPageObjectTreeChanges(
          article(
            '- group "Actions" [ref=e3]:',
            "  - text: Hi",
            '  - button "Save" [ref=e4]'
          ),
          article('- button "Save" [ref=e4]')
        )
      ).toBe(
        ["Item", "  card:", '    - group "Actions": Hi (removed)'].join("\n")
      );
    });

    it("shows the text a wrapper without a name brought or took around content that stayed, and nothing of the wrapper", () => {
      const save = '- button "Save" [ref=e4]';
      const wrapped = article(
        "- generic [ref=e3]:",
        "  - text: Hi",
        `  ${save}`
      );
      expect(renderPageObjectTreeChanges(article(save), wrapped)).toBe(
        ["Item", "  card:", "    + - text: Hi"].join("\n")
      );
      expect(renderPageObjectTreeChanges(wrapped, article(save))).toBe(
        ["Item", "  card:", "    - text: Hi (removed)"].join("\n")
      );
    });

    it("shows a node whose line and text changed as one line when the text sits on its line on both sides, else the text below it", () => {
      const item = (...lines: string[]) => holding(lines, "e1");
      expect(
        renderPageObjectTreeChanges(
          item("- listitem [ref=e1]: Milk"),
          item("- listitem [selected] [ref=e1]: Bread")
        )
      ).toBe(
        ["Page", "  el: listitem: Milk → listitem [selected]: Bread"].join("\n")
      );
      expect(
        renderPageObjectTreeChanges(
          item("- listitem [ref=e1]: Milk"),
          item(
            "- listitem [selected] [ref=e1]:",
            "  - text: Bread",
            '  - button "Remove" [ref=e2]'
          )
        )
      ).toBe(
        [
          "Page",
          "  el: listitem: Milk → listitem [selected]",
          "    - text: Milk → Bread",
          '    + - button "Remove"',
        ].join("\n")
      );
    });

    it("shows a change below a wrapper without a name as a change of the node that holds it", () => {
      const list = (selected: boolean) =>
        holding(
          [
            "- list [ref=e1]:",
            "  - generic [ref=e2]:",
            `    - listitem${selected ? " [selected]" : ""} [ref=e3]: Milk`,
          ],
          "e1"
        );
      expect(renderPageObjectTreeChanges(list(false), list(true))).toBe(
        [
          "Page",
          "  el:",
          "    - listitem: Milk → listitem [selected]: Milk",
        ].join("\n")
      );
    });

    it("shows an element that went, and a node that went inside one, by its first line alone", () => {
      const items = [
        "- list [ref=e1]:",
        "  - listitem [ref=e2]:",
        "    - text: Milk",
        '    - button "Remove" [ref=e3]',
        "  - listitem [ref=e4]: Bread",
      ];
      expect(
        renderPageObjectTreeChanges(
          holding(items, ["e2", "e4"], "items"),
          holding(["- list [ref=e1]"], [], "items")
        )
      ).toBe(
        [
          "Page",
          "  items:",
          "    - listitem (removed)",
          "    - listitem: Bread (removed)",
        ].join("\n")
      );
      expect(
        renderPageObjectTreeChanges(
          holding(items, "e1"),
          holding(["- list [ref=e1]"], "e1")
        )
      ).toBe(
        [
          "Page",
          "  el:",
          "    - listitem (removed)",
          "    - listitem: Bread (removed)",
        ].join("\n")
      );
    });

    it("keeps a single wrapper's own line on the child's line when it took a role of its own", () => {
      const tools = (named: boolean, count: number) =>
        holding(
          [
            named ? '- group "Tools" [ref=e1]:' : "- generic [ref=e1]:",
            `  - text: ${count} tools`,
            '  - button "Cut" [ref=e2]',
          ],
          "e1"
        );
      expect(renderPageObjectTreeChanges(tools(true, 2), tools(false, 3))).toBe(
        [
          "Page",
          '  el: group "Tools" → generic',
          "    - text: 2 tools → 3 tools",
        ].join("\n")
      );
    });
  });

  describe("cuts each declared child as the tree does", () => {
    const items = (prefix: string, refs = false) =>
      Array.from(
        { length: 50 },
        (_, n) =>
          `  - listitem${refs ? ` [ref=e${100 + n}]` : ""}: ${prefix}${n}`
      );
    const lines = (text: string | undefined) => text!.split("\n");

    it("shows an element that joins a child at most 40 lines of it, then says how many more", () => {
      const rows = (refs: string[]) =>
        treeRead(
          ['- row "a" [ref=e1]', '- list "Big" [ref=e2]:', ...items("")].join(
            "\n"
          ),
          (elements) => [
            { className: "Table", children: [elements("rows", refs)] },
          ]
        );
      const shown = lines(
        renderPageObjectTreeChanges(rows(["e1"]), rows(["e1", "e2"]))
      );
      expect(shown.slice(0, 3)).toEqual([
        "Table",
        "  rows:",
        '    + - list "Big":',
      ]);
      expect(shown).toHaveLength(2 + MAX_CHILD_LINES);
      expect(shown.at(-1)).toBe("    - (12 more lines not shown)");
    });

    it("cuts the changes inside one element after 40 lines", () => {
      const list = (prefix: string) =>
        treeRead(
          ["- list [ref=e1]:", ...items(prefix, true)].join("\n"),
          (elements) => [
            { className: "Card", children: [elements("options", "e1")] },
          ]
        );
      const shown = lines(renderPageObjectTreeChanges(list("a"), list("b")));
      expect(shown.slice(0, 3)).toEqual([
        "Card",
        "  options:",
        "    - listitem: a0 → b0",
      ]);
      expect(shown).toHaveLength(2 + MAX_CHILD_LINES);
      expect(shown.at(-1)).toBe("    - (11 more lines not shown)");
    });

    it("shortens a long line of a change, as the tree does", () => {
      const body = (text: string) =>
        treeRead(`- paragraph [ref=e1]: ${text.repeat(300)}`, (elements) => [
          { className: "Card", children: [elements("body", "e1")] },
        ]);
      const [, line] = lines(renderPageObjectTreeChanges(body("a"), body("b")));
      expect(line!.length).toBeLessThanOrEqual(
        "  body: ".length + MAX_LINE_LENGTH
      );
      expect(line).toMatch(/^ {2}body: paragraph: a+…a+ → b+…b+$/);
    });

    it("keeps both sides of a long changed property", () => {
      const link = (url: string) =>
        treeRead(
          `- link "Docs" [ref=e1]:\n  - /url: /${url.repeat(150)}`,
          (elements) => [
            { className: "Card", children: [elements("docs", "e1")] },
          ]
        );
      const [, , line] = lines(
        renderPageObjectTreeChanges(link("a"), link("b"))
      );
      expect(line).toMatch(/^ {4}- \/url: \/a+…a+ → \/b+…b+$/);
    });

    it("keeps a side of 90 characters whole and cuts a longer one to 90", () => {
      // "/url: /" and 83 a's make 90; "/" and 90 b's make 91.
      const link = (url: string) =>
        treeRead(`- link "Docs" [ref=e1]:\n  - /url: /${url}`, (elements) => [
          { className: "Card", children: [elements("docs", "e1")] },
        ]);
      const [, , line] = lines(
        renderPageObjectTreeChanges(link("a".repeat(83)), link("b".repeat(90)))
      );
      expect(line).toBe(
        `    - /url: /${"a".repeat(83)} → /${"b".repeat(43)}…${"b".repeat(45)}`
      );
    });

    it("shows the state that changed on an element with a long name", () => {
      const consent = (state: string) =>
        treeRead(
          `- checkbox "I accept ${"the terms ".repeat(10)}of sale"${state} [ref=e1]`,
          (elements) => [
            { className: "Order", children: [elements("consent", "e1")] },
          ]
        );
      const [, line] = lines(
        renderPageObjectTreeChanges(consent(""), consent(" [checked]"))
      );
      expect(line).toMatch(
        /^ {2}consent: checkbox "I accept .+….+of sale" → checkbox "I accept .+….+of sale" \[checked\]$/
      );
    });

    /** The change of a long-named checkbox that gets checked, inside `depth` nested groups. */
    const checkedAt = (depth: number) => {
      const form = (state: string) =>
        treeRead(
          [
            "- form [ref=e1]:",
            ...Array.from(
              { length: depth },
              (_, n) => `${"  ".repeat(n + 1)}- group "g" [ref=e${10 + n}]:`
            ),
            `${"  ".repeat(depth + 1)}- checkbox "${"x".repeat(120)}"${state} [ref=e2]`,
          ].join("\n"),
          (elements) => [
            { className: "Order", children: [elements("form", "e1")] },
          ]
        );
      return lines(
        renderPageObjectTreeChanges(form(""), form(" [checked]"))
      ).at(-1)!;
    };

    it.each([7, 8, 35])(
      "shows the state that changed %i levels deep in an element, within the length of a line",
      (depth) => {
        const line = checkedAt(depth);
        expect(line).toMatch(
          /^ +- checkbox "x+…x+" → checkbox "x+…x+" \[checked\]$/
        );
        // The child's content stands four spaces in, which the limit leaves out.
        expect(line.length).toBeLessThanOrEqual(4 + MAX_LINE_LENGTH);
      }
    );

    it("cuts away a change too deep for the lines a child shows", () => {
      expect(checkedAt(150)).toBe("    - (112 more lines not shown)");
    });

    it("cuts a change inside a moved element for the depth it sits at", () => {
      const form = (moved: boolean) => {
        const link = (indent: string) => [
          `${indent}- link "Docs" [ref=e3]:`,
          `${indent}  - /url: /${(moved ? "b" : "a").repeat(150)}`,
        ];
        const groups = Array.from(
          { length: 12 },
          (_, n) => `${"  ".repeat(n + 1)}- group "g" [ref=e${10 + n}]:`
        );
        const deep = "  ".repeat(13);
        return treeRead(
          [
            "- form [ref=e1]:",
            ...groups,
            ...(moved
              ? [`${deep}- region "New" [ref=e4]:`, ...link(`${deep}  `)]
              : link(deep)),
          ].join("\n"),
          (elements) => [
            { className: "Order", children: [elements("form", "e1")] },
          ]
        );
      };
      expect(
        lines(renderPageObjectTreeChanges(form(false), form(true))).at(-1)
      ).toMatch(/^ +- \/url: \/a+…a+ → \/b+…b+$/);
    });

    it.each([
      ["an emoji of two code units", "😀"],
      ["a family joined of several emoji", "👩‍👩‍👧"],
      ["a flag", "🇭🇺"],
      ["an accent of its own", "e\u0301"],
    ])("cuts on whole characters: %s", (_, character) => {
      const button = (state: string) =>
        treeRead(
          `- button "x${character.repeat(100)}"${state} [ref=e1]`,
          (elements) => [
            { className: "Card", children: [elements("mood", "e1")] },
          ]
        );
      const whole = `(?:${character})+`;
      expect(
        lines(renderPageObjectTreeChanges(button(""), button(" [pressed]")))[1]
      ).toMatch(
        new RegExp(
          `^  mood: button "x${whole}…${whole}" → button "x${whole}…${whole}" \\[pressed\\]$`
        )
      );
      for (const shift of ["", "x", "xx", "xxx"])
        expect(
          elementLines([`- text: ${shift}${character.repeat(200)}`], false)
        ).toEqual([expect.stringMatching(new RegExp(`^text: x*${whole}…$`))]);
    });

    it("keeps (removed) on an element with a long line that left", () => {
      const rows = (refs: string[]) =>
        treeRead(
          `- row "${"x".repeat(250)}" [ref=e1]\n- row "b" [ref=e2]`,
          (elements) => [
            { className: "Table", children: [elements("rows", refs)] },
          ]
        );
      const [, , line] = lines(
        renderPageObjectTreeChanges(rows(["e1", "e2"]), rows(["e2"]))
      );
      expect(line).toMatch(/^ {4}- row "x+…x+" \(removed\)$/);
    });

    it("cuts each declared child of a Page Object shown after +", () => {
      const card = treeRead(
        ["- list [ref=e1]:", ...items("")].join("\n"),
        (elements) => [
          { className: "Card", children: [elements("items", "e1")] },
        ]
      );
      const shown = lines(
        renderPageObjectTreeChanges({ ...card, objects: [] }, card)
      );
      expect(shown.slice(0, 2)).toEqual(["+ Card", "    items: list:"]);
      expect(shown).toHaveLength(1 + MAX_CHILD_LINES + 1);
      expect(shown.at(-1)).toBe("      - (11 more lines not shown)");
    });
  });

  it("names no tool and carries no schema or Structural Ref", () => {
    const text = renderPageObjectTreeChanges(
      editor("Draft", [[1, "Why"]]),
      editor("Draft", [
        [1, "Why not"],
        [2, "Age"],
      ])
    )!;
    expect(text).not.toMatch(/QuestionCard\.|"type"|inputSchema|\be\d+\b/);
  });
});
