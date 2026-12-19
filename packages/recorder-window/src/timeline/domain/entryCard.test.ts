import type {
  RecorderCommandType,
  TimelineEntry,
} from "@ayme-dev/recorder/contract";
import { describe, expect, it } from "vitest";

import { entryCardOf, entryShows, type CardEntry } from "./entryCard";
import { entryId } from "../../../testing/ids";

// How one entry of a Visit shows in the window: read from the entry, from
// the commands that apply now, and from whether its Visit is the page now
// open.

const click: TimelineEntry = {
  kind: "interaction",
  id: entryId("interaction_1"),
  timestamp: 10,
  interaction: {
    id: entryId("interaction_1"),
    type: "click",
    targetRef: "e2",
    targetSelector: '[data-test="add-to-cart"]',
  },
  targetElement: 'button "Add to cart"',
  changes: [
    { kind: "added", element: 'button "Remove"' },
    {
      kind: "changed",
      element: 'link "Cart"',
      changed: [{ property: "name", from: "Cart", to: "Cart, 1 item" }],
    },
  ],
};
const change: TimelineEntry = {
  kind: "change",
  id: entryId("change_1"),
  timestamp: 20,
  changes: [{ kind: "removed", element: 'status "Saved"' }],
};
const recording: RecorderCommandType[] = [
  "finish",
  "stop",
  "clear",
  "highlight",
  "clearHighlight",
];
const paused: RecorderCommandType[] = [
  "finish",
  "continue",
  "clear",
  "discard",
  "restore",
  "highlight",
  "clearHighlight",
];

describe("an entry's card", () => {
  it("names an Interaction, its target and the roots of what it changed, each of which can highlight its element", () => {
    expect(entryCardOf(click, recording)).toEqual({
      icon: "click",
      title: "Click",
      target: {
        text: "button “Add to cart”",
        hint: '[data-test="add-to-cart"]',
        highlight: { type: "highlight", entry: entryId("interaction_1") },
      },
      leave: { type: "clearHighlight" },
      discarded: false,
      discard: null,
      restore: null,
      notes: [],
      changes: [
        {
          chip: {
            text: "button “Remove”",
            highlight: {
              type: "highlight",
              entry: entryId("interaction_1"),
              row: 0,
            },
          },
          effect: "appeared",
        },
        {
          chip: {
            text: "link “Cart”",
            highlight: {
              type: "highlight",
              entry: entryId("interaction_1"),
              row: 1,
            },
          },
          effect: "name changed from “Cart” to “Cart, 1 item”",
        },
      ],
    });
  });

  it("asks to highlight the target by its entry alone, naming no row", () => {
    expect(entryCardOf(click, recording).target?.highlight).toStrictEqual({
      type: "highlight",
      entry: entryId("interaction_1"),
    });
  });

  it("shows Playwright's own words for the target's selector on hover, never the raw selector, when the engine has them", () => {
    const worded = {
      ...click,
      interaction: {
        ...click.interaction,
        targetSelector: 'internal:role=button[name="Add to cart"i]',
      },
      targetLocator: "getByRole('button', { name: 'Add to cart' })",
    } as CardEntry;
    expect(entryCardOf(worded, recording).target).toEqual({
      text: "button “Add to cart”",
      hint: "getByRole('button', { name: 'Add to cart' })",
      highlight: { type: "highlight", entry: entryId("interaction_1") },
    });
  });

  it("names a target the engine gives no words for 'element', never by its raw selector, which shows on hover alone", () => {
    const unnamed = { ...click } as Extract<
      TimelineEntry,
      { kind: "interaction" }
    >;
    Reflect.deleteProperty(unnamed, "targetElement");
    expect(entryCardOf(unnamed, recording).target).toEqual({
      text: "element",
      hint: '[data-test="add-to-cart"]',
      highlight: { type: "highlight", entry: entryId("interaction_1") },
    });
  });

  it("shows the raw selector on hover when Playwright gave no words for it", () => {
    expect(entryCardOf(click, recording).target?.hint).toBe(
      '[data-test="add-to-cart"]'
    );
  });

  it("shows the target's ref when it has no selector either, and no target with neither", () => {
    const bare = {
      ...click,
      targetElement: undefined,
      interaction: { id: click.id, type: "press", targetRef: "e9" },
    } as CardEntry;
    expect(entryCardOf(bare, recording).target?.text).toBe("[ref=e9]");
    expect(
      entryCardOf(
        {
          ...bare,
          interaction: { id: click.id, type: "press", targetRef: null },
        } as CardEntry,
        recording
      ).target
    ).toBeNull();
  });

  it("titles a change no Interaction made by what it is, with no target", () => {
    expect(entryCardOf(change, recording)).toMatchObject({
      icon: "change",
      title: "Element removed",
      target: null,
      changes: [{ chip: { text: "status “Saved”" }, effect: "was removed" }],
    });
  });

  it("gives an Interaction of a kind it has no icon for the one for any", () => {
    expect(
      entryCardOf(
        { ...click, interaction: { ...click.interaction, type: "uncheck" } },
        recording
      ).icon
    ).toBe("interaction");
  });

  it("asks for no highlight when it does not apply", () => {
    const card = entryCardOf(click, ["continue", "discard"]);
    expect(card.target?.highlight).toBeNull();
    expect(card.leave).toBeNull();
  });

  it("offers Discard when the state offers it", () => {
    expect(entryCardOf(click, paused)).toMatchObject({
      discard: { type: "discard", entry: entryId("interaction_1") },
      restore: null,
    });
  });

  it("hides what a discarded entry changed and offers Restore", () => {
    expect(entryCardOf({ ...click, discarded: true }, paused)).toMatchObject({
      discarded: true,
      discard: null,
      restore: { type: "restore", entry: entryId("interaction_1") },
      changes: [],
    });
  });

  it("offers neither Discard nor Restore when they do not apply", () => {
    expect(entryCardOf({ ...click, discarded: true }, recording)).toMatchObject(
      { discard: null, restore: null }
    );
    expect(entryCardOf(click, recording)).toMatchObject({
      discard: null,
      restore: null,
    });
  });

  it("folds three or more elements of one role that went in or out of one named parent into one row, which lists each of them, each highlighting its own element", () => {
    const issues = { ref: "e2", name: "Issues" };
    const listed: TimelineEntry = {
      ...click,
      changes: [
        { kind: "added", element: 'heading "Open"' },
        ...["A", "B", "C"].map((name) => ({
          kind: "removed" as const,
          element: `listitem "${name}"`,
          role: "listitem",
          parent: issues,
        })),
      ],
    };
    const highlight = (row: number) => ({
      type: "highlight",
      entry: entryId("interaction_1"),
      row,
    });

    expect(entryCardOf(listed, recording).changes).toEqual([
      {
        chip: { text: "heading “Open”", highlight: highlight(0) },
        effect: "appeared",
      },
      {
        key: "listitem\u0000e2",
        chip: { text: "3 listitems", highlight: null },
        effect: "removed from “Issues”",
        folded: ["A", "B", "C"].map((name, at) => ({
          chip: { text: `listitem “${name}”`, highlight: highlight(at + 1) },
          effect: "was removed",
        })),
      },
    ]);
  });

  it("lists no row for an element whose only change is the cursor, and highlights each other row's element by its place among the entry's rows", () => {
    const pointed: TimelineEntry = {
      ...click,
      changes: [
        {
          kind: "changed",
          element: 'link "Cart"',
          changed: [{ property: "cursor", to: "pointer" }],
        },
        { kind: "added", element: 'button "Remove"' },
      ],
    };

    expect(entryCardOf(pointed, recording).changes).toEqual([
      {
        chip: {
          text: "button “Remove”",
          highlight: {
            type: "highlight",
            entry: entryId("interaction_1"),
            row: 1,
          },
        },
        effect: "appeared",
      },
    ]);
  });

  it("shows a change no Interaction made only while it has a row to show, and every Interaction", () => {
    const pointed = [
      {
        kind: "changed" as const,
        element: 'link "Cart"',
        changed: [{ property: "cursor", to: "pointer" }],
      },
    ];
    expect(entryShows(change)).toBe(true);
    expect(entryShows({ ...change, changes: pointed })).toBe(false);
    expect(entryShows({ ...click, changes: pointed })).toBe(true);
    expect(entryShows({ ...click, changes: null })).toBe(true);
  });

  it("shows nothing of a change of the page's own that could not be read or worked out: that is for the agent that reads the package", () => {
    expect(
      entryShows({ ...change, changes: [], incomplete: ["changeTree"] })
    ).toBe(false);
  });

  it("says in place of its rows that a step's changes cannot be shown, when the package has them and the window cannot list them, asking nothing of the person", () => {
    const unlisted = { ...click, changes: [], changesNotListed: true } as const;

    expect(entryCardOf(unlisted, recording)).toMatchObject({
      notes: [
        {
          text: "These changes cannot be shown here. The Recording Package has them.",
          asks: false,
        },
      ],
      changes: [],
    });
    expect(entryCardOf({ ...unlisted, discarded: true }, paused).notes).toEqual(
      []
    );
  });

  it("asks the person to act on a step whose changes are missing", () => {
    expect(
      entryCardOf(
        { ...click, changes: null, incomplete: ["changeTree"] },
        recording
      ).notes
    ).toEqual([
      {
        text: "What changed after this step is missing. If it matters, discard the step and do it again.",
        asks: true,
      },
    ]);
  });

  it("shows a change of the page's own whose changes cannot be listed, saying so in the words a step's note uses, which name no step", () => {
    const unlisted = {
      ...change,
      changes: [],
      changesNotListed: true,
    } as const;

    expect(entryShows(unlisted)).toBe(true);
    expect(entryCardOf(unlisted, recording).notes).toEqual([
      {
        text: "These changes cannot be shown here. The Recording Package has them.",
        asks: false,
      },
    ]);
  });

  // Ticket #1765.
  it("tells the dialog an Interaction opened and the person's answer, and nothing of one it did not open", () => {
    const opened: TimelineEntry = {
      ...click,
      interaction: {
        ...click.interaction,
        dialog: { type: "confirm", message: "Delete Milk?", answer: "accept" },
      },
    };

    expect(entryCardOf(opened, recording).dialog).toBe(
      'Confirm "Delete Milk?": OK'
    );
    expect(entryCardOf(click, recording)).not.toHaveProperty("dialog");
  });

  it("lists no changes for an Interaction that changed nothing", () => {
    expect(entryCardOf({ ...click, changes: null }, recording).changes).toEqual(
      []
    );
  });
});
