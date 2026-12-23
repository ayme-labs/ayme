import { describe, expect, it } from "vitest";

import type { RecordedDialog } from "../../contract";
import { pressedWords } from "./packageText";
import type { InteractionReport, TimelineAddition } from "./recorded";
import { Timeline, type PackageHeader } from "./timeline";
import {
  clickDocumentId,
  entryId,
  pageId,
  snapshotId,
} from "../../../testing/ids";

// How a recording is written: the released layout of the Recording Package,
// where the fixture of three clicks does not reach.

const header: PackageHeader = {
  recordingId: "rec_20261112T145047604Z",
  createdAt: "2026-11-12T14:50:47.604Z",
  tracePath: null,
};
const url = "http://shop.test/";
const lines = (...all: string[]) => all.join("\n");

/** A timeline of one click, held by the gate, between two snapshots. */
async function clicked(input: {
  before: string;
  after: string;
  selector?: string | null;
  values?: Record<string, unknown>;
  heldClick?: InteractionReport["heldClick"];
  dialog?: RecordedDialog;
}) {
  const timeline = new Timeline();
  const additions: TimelineAddition[] = [
    { kind: "visit", page: pageId("page_1"), url, cause: "initial" },
    ...[input.before, input.after].map((tree, index): TimelineAddition => ({
      kind: "snapshot",
      snapshot: {
        id: snapshotId(`snapshot_${index + 1}`),
        page: pageId("page_1"),
        url,
        at: 10 * (index + 1),
        tree,
      },
    })),
    {
      kind: "interaction",
      interaction: {
        page: pageId("page_1"),
        report: {
          type: "click",
          selector: input.selector ?? null,
          target: null,
          values: input.values ?? {},
          heldClick: input.heldClick,
        },
        before: snapshotId("snapshot_1"),
        after: snapshotId("snapshot_2"),
        at: 15,
        ...(input.dialog ? { dialog: input.dialog } : {}),
      },
    },
  ];
  for (const addition of additions) await timeline.add(addition);
  return timeline;
}
const page = (...elements: string[]) =>
  lines(`- generic [ref=e1]:`, ...elements.map((line) => `  ${line}`));
const idle = page(`- button "Save" [ref=e2]`);

describe("the Recording Package's text", () => {
  it("lists of an Interaction what Playwright said of it and no more, in the released order of fields", async () => {
    const timeline = await clicked({
      before: idle,
      after: idle,
      selector: "internal:role=button",
      // As Playwright gives them, in another order, with one the package
      // does not know.
      values: { clickCount: 2, startTime: 99, modifiers: 0, button: "left" },
    });

    const [entry] = timeline.visits()[0]!.entries;
    if (entry?.kind !== "interaction") throw new Error("No Interaction.");
    expect(Object.entries(entry.interaction)).toEqual([
      ["id", entryId("interaction_1")],
      ["type", "click"],
      ["targetRef", null],
      ["targetSelector", "internal:role=button"],
      ["button", "left"],
      ["modifiers", 0],
      ["clickCount", 2],
    ]);
  });

  it("lists everything Playwright can say of an Interaction in the released order", async () => {
    const timeline = await clicked({
      before: idle,
      after: idle,
      // In no order of the package's.
      values: {
        options: ["Large"],
        files: ["report.pdf"],
        key: "Enter",
        position: { x: 3, y: 4 },
        clickCount: 1,
        modifiers: 0,
        button: "left",
        text: "milk",
        value: "Large",
        url: "http://shop.test/cart",
      },
    });

    const [entry] = timeline.visits()[0]!.entries;
    if (entry?.kind !== "interaction") throw new Error("No Interaction.");
    expect(Object.keys(entry.interaction)).toEqual([
      "id",
      "type",
      "targetRef",
      "url",
      "value",
      "text",
      "button",
      "modifiers",
      "clickCount",
      "position",
      "key",
      "files",
      "options",
    ]);
    expect(entry.interaction).toMatchObject({
      url: "http://shop.test/cart",
      value: "Large",
      position: { x: 3, y: 4 },
      files: ["report.pdf"],
      options: ["Large"],
    });
  });

  // Issue #1558.
  it("marks a double click that selected text, after what Playwright said of it", async () => {
    const page = `- paragraph [ref=e1]: The quick brown fox`;
    const timeline = await clicked({
      before: page,
      after: page,
      values: { button: "left", modifiers: 0, clickCount: 2 },
      heldClick: {
        document: clickDocumentId("document"),
        seq: 2,
        count: 2,
        selectedText: true,
      },
    });

    expect(await timeline.package(header)).toContain(
      lines(
        `          clickCount: 2`,
        `          selectedText: true`,
        `traceActionPoints:`
      )
    );
  });

  // Ticket #1765.
  it("lists the dialog a click opened last, with the person's answer", async () => {
    const timeline = await clicked({
      before: idle,
      after: idle,
      selector: "internal:role=button",
      values: { button: "left" },
      dialog: {
        type: "prompt",
        message: "Name the list:",
        answer: "accept",
        promptText: "Groceries",
      },
    });

    expect(await timeline.package(header)).toContain(
      lines(
        `          targetSelector: internal:role=button`,
        `          button: left`,
        `          dialog:`,
        `            type: prompt`,
        `            message: "Name the list:"`,
        `            answer: accept`,
        `            promptText: Groceries`
      )
    );
  });

  it("writes a long selector on one line, as the released recorder does", async () => {
    const selector =
      'internal:role=button[name="Add the selected item to the shopping cart and continue to the checkout page"i]';
    const timeline = await clicked({ before: idle, after: idle, selector });

    expect(await timeline.package(header)).toContain(
      `          targetSelector: ${selector}\n`
    );
  });

  it("writes the tree of an empty page as an empty list", async () => {
    const timeline = await clicked({ before: "", after: idle });

    expect(await timeline.package(header)).toContain(
      lines(
        `    cause: initial`,
        `    baselineTree: []`,
        `    timelineEntries:`,
        `      - kind: interaction`
      )
    );
  });

  it("writes no property of a node, such as a link's address, in a Visit's first tree or in a Change Tree", async () => {
    const timeline = await clicked({
      before: page(`- link "Cart" [ref=e2]:`, `  - /url: /cart`),
      after: page(
        `- link "Cart" [ref=e2]:`,
        `  - /url: /cart`,
        `- link "Help" [ref=e3]:`,
        `  - /url: /help`
      ),
    });

    const text = await timeline.package(header);
    expect(text).toContain(
      lines(
        `    baselineTree:`,
        `      - [ref=e1]:`,
        `        - [ref=e2] link "Cart"`,
        `    timelineEntries:`
      )
    );
    expect(text).toContain(
      lines(
        `        changeTree:`,
        `          - [ref=e1]:`,
        `            - <added> [ref=e3] link "Help"`,
        `traceActionPoints: []`
      )
    );
  });

  it("writes a node on the way to a change without the text it holds itself", async () => {
    const timeline = await clicked({
      before: page(
        `- listitem [ref=e2]:`,
        `  - text: Milk`,
        `  - button "Remove" [ref=e3]`
      ),
      after: page(
        `- listitem [ref=e2]:`,
        `  - text: Milk`,
        `  - button "Remove" [disabled] [ref=e3]`
      ),
    });

    expect(await timeline.package(header)).toContain(
      lines(
        `        changeTree:`,
        `          - [ref=e1]:`,
        `            - [ref=e2] listitem:`,
        `              - <changed> [ref=e3] button "Remove" [disabled]`,
        `traceActionPoints: []`
      )
    );
  });
});

// Issue #1562.
describe("a Change Tree in the Recording Package whose elements changed order", () => {
  const queue = (...items: string[]) =>
    page(`- list "Queue" [ref=e2]:`, ...items.map((item) => `  ${item}`));
  const [alpha, bravo, charlie] = [
    `- listitem [ref=e3]: Alpha`,
    `- listitem [ref=e4]: Bravo`,
    `- listitem [ref=e5]: Charlie`,
  ];
  const written = async (before: string, after: string) =>
    (await (await clicked({ before, after })).package(header))!
      .split("changeTree:\n")[1]
      ?.split("\ntraceActionPoints")[0];

  it("marks the parent, and lists each element in it once, in the new order", async () => {
    expect(
      await written(queue(alpha, bravo, charlie), queue(charlie, alpha, bravo))
    ).toBe(
      lines(
        `          - [ref=e1]:`,
        `            - <reordered> [ref=e2] list "Queue":`,
        `              - [ref=e5] listitem: Charlie`,
        `              - [ref=e3] listitem: Alpha`,
        `              - [ref=e4] listitem: Bravo`
      )
    );
  });

  it("lists of an element that only changed place its own text, and nothing inside it that did not change", async () => {
    const [milk, eggs] = [
      [`- listitem [ref=e3]:`, `  - text: Milk`, `  - button "Buy" [ref=e4]`],
      [`- listitem [ref=e5]:`, `  - text: Eggs`, `  - button "Buy" [ref=e6]`],
    ];
    const bought = [...eggs!.slice(0, 2), `  - button "Bought" [ref=e6]`];

    expect(
      await written(queue(...milk!, ...eggs!), queue(...bought, ...milk!))
    ).toBe(
      lines(
        `          - [ref=e1]:`,
        `            - <reordered> [ref=e2] list "Queue":`,
        `              - [ref=e5] listitem:`,
        `                - text: Eggs`,
        `                - <changed> [ref=e6] button "Bought"`,
        `              - [ref=e3] listitem: Milk`
      )
    );
  });

  it("marks what appeared, was removed or changed beside it as ever, the parent too", async () => {
    expect(
      await written(
        queue(alpha, bravo, charlie),
        queue(charlie, `- listitem [ref=e6]: Delta`, alpha).replace(
          `"Queue"`,
          `"Queue" [active]`
        )
      )
    ).toBe(
      lines(
        `          - [ref=e1]:`,
        `            - <reordered> <changed> [ref=e2] list "Queue" [active]:`,
        `              - <removed> [ref=e4] listitem: Bravo`,
        `              - [ref=e5] listitem: Charlie`,
        `              - <added> [ref=e6] listitem: Delta`,
        `              - [ref=e3] listitem: Alpha`
      )
    );
  });

  it("marks no order when an element only came or went and the others stand as they did", async () => {
    expect(
      await written(queue(alpha, bravo), queue(charlie, alpha, bravo))
    ).toBe(
      lines(
        `          - [ref=e1]:`,
        `            - [ref=e2] list "Queue":`,
        `              - <added> [ref=e5] listitem: Charlie`
      )
    );
    expect(
      await written(queue(alpha, bravo, charlie), queue(alpha, charlie))
    ).toBe(
      lines(
        `          - [ref=e1]:`,
        `            - [ref=e2] list "Queue":`,
        `              - <removed> [ref=e4] listitem: Bravo`
      )
    );
  });
});

describe("a press no click followed, in words", () => {
  it("is the nearest pressed element the page gave a role, by that role and its name", () => {
    expect(
      pressedWords([
        { role: null, name: "Paris" },
        { role: "option", name: "Paris" },
        { role: "listbox", name: "Cities" },
      ])
    ).toBe('option "Paris"');
  });

  it("passes over a pressed element whose role says nothing of it, as an empty presentation span in a button", () => {
    expect(
      pressedWords([
        { role: "presentation", name: "" },
        { role: "button", name: "Save" },
      ])
    ).toBe('button "Save"');
  });

  it("is none for an input that was no such press, and for a press the page gave no role", () => {
    expect(pressedWords()).toBeUndefined();
    expect(pressedWords([{ role: null, name: "Paris" }])).toBeUndefined();
  });
});
