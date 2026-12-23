import {
  StructuralTree,
  SyntheticAriaRefFactory,
} from "@ayme-dev/core/structural-observation";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  InteractionReport,
  PressedElement,
  TimelineAddition,
} from "./recorded";
import { pictureRef } from "./refs";
import { Timeline } from "./timeline";
import { pageId, snapshotId } from "../../../testing/ids";
import { changesOf } from "../../../testing/timeline/timelineBuilders";

// Issue #1529: a press no click followed, which Playwright never reports. The
// page names what was pressed; the timeline finds that element in the read
// before the press, keeps the press only when the page acted on it, and the
// package marks it `pressOnly`.

const page = pageId("page_1");
const url = "http://shop.test/";
const header = {
  recordingId: "rec_1",
  createdAt: "2026-12-01T10:00:00.000Z",
  tracePath: null,
};

const lines = (...all: string[]) => all.join("\n");

const listOpen = lines(
  `- textbox "City" [ref=e2]: P`,
  `- listbox "Cities" [ref=e3]:`,
  `  - option "Paris" [ref=e4]`,
  `  - option "Prague" [ref=e5]`
);
const picked = lines(`- textbox "City" [ref=e2]: Paris`);

const press = (pressed: readonly PressedElement[]): InteractionReport => ({
  type: "click",
  selector: null,
  target: null,
  pressed,
  values: { button: "left", modifiers: 0, clickCount: 1 },
});
const paris: PressedElement[] = [
  { role: "option", name: "Paris" },
  { role: "listbox", name: "Cities" },
];

/** A timeline of one press, from a read that looks like `before` to one
 * that looks like `after`; `afterUrl` puts the read after it in a Visit of
 * its own. */
async function pressed(options: {
  before: string;
  after: string;
  report?: InteractionReport;
  afterUrl?: string;
  /** False: the read before it is not known to be from before the press. */
  readBeforeThePress?: boolean;
}) {
  const timeline = new Timeline();
  const additions: TimelineAddition[] = [
    { kind: "visit", page, url, cause: "initial" },
    {
      kind: "snapshot",
      snapshot: {
        id: snapshotId("snapshot_1"),
        page,
        url,
        at: 10,
        tree: options.before,
      },
    },
    ...(options.afterUrl
      ? [
          {
            kind: "visit" as const,
            page,
            url: options.afterUrl,
            cause: "navigate" as const,
          },
        ]
      : []),
    {
      kind: "snapshot",
      snapshot: {
        id: snapshotId("snapshot_2"),
        page,
        url: options.afterUrl ?? url,
        at: 20,
        tree: options.after,
      },
    },
    {
      kind: "interaction",
      interaction: {
        page,
        report: options.report ?? press(paris),
        before: snapshotId("snapshot_1"),
        after: snapshotId("snapshot_2"),
        at: 15,
        ...(options.readBeforeThePress === false
          ? {}
          : { startsBeforeItsPress: true as const }),
      },
    },
  ];
  for (const addition of additions) await timeline.add(addition);
  return timeline;
}

const interactionsOf = (timeline: Timeline) =>
  timeline
    .visits()
    .flatMap((visit) => visit.entries)
    .flatMap((entry) => (entry.kind === "interaction" ? [entry] : []));

describe("a press no click followed", () => {
  it("names the pressed element by its role and name in the read before it, and carries what the page changed", async () => {
    const timeline = await pressed({ before: listOpen, after: picked });

    const [step] = interactionsOf(timeline);
    expect(step?.interaction).toMatchObject({
      type: "click",
      targetRef: "e4",
      pressOnly: true,
    });
    expect(step?.interaction).not.toHaveProperty("targetSelector");
    expect(step?.targetElement).toBe('option "Paris"');
    expect(step?.changes?.length).toBeGreaterThan(0);
  });

  it("is written in the package as a click with no selector, marked pressOnly", async () => {
    const timeline = await pressed({ before: listOpen, after: picked });

    expect(await timeline.package(header)).toContain(
      lines(
        "          type: click",
        "          targetRef: e4",
        "          button: left",
        "          modifiers: 0",
        "          clickCount: 1",
        "          pressOnly: true"
      )
    );
  });

  it("names the nearest element above it that the read lists once, when the read has two like the pressed one", async () => {
    const rows = lines(
      `- group "Alice" [ref=e2]:`,
      `  - button "Delete" [ref=e3]`,
      `- group "Bob" [ref=e4]:`,
      `  - button "Delete" [ref=e5]`
    );
    const timeline = await pressed({
      before: rows,
      after: lines(`- group "Alice" [ref=e2]:`, `  - button "Delete" [ref=e3]`),
      report: press([
        { role: "button", name: "Delete" },
        { role: "group", name: "Bob" },
      ]),
    });

    expect(interactionsOf(timeline)[0]?.interaction.targetRef).toBe("e4");
  });

  it("passes over a pressed element whose role the page could not tell, though a node of another kind has its name", async () => {
    const timeline = await pressed({
      before: lines(
        `- button "Tip" [ref=e2]`,
        `- group "Hints" [ref=e3]:`,
        `  - paragraph [ref=e4]: More`
      ),
      after: lines(`- button "Tip" [ref=e2]`),
      report: press([
        { role: null, name: "Tip" },
        { role: "group", name: "Hints" },
      ]),
    });

    expect(interactionsOf(timeline)[0]?.interaction.targetRef).toBe("e3");
  });

  it("names a pressed element with no name by the one node of its role that has none", async () => {
    const timeline = await pressed({
      before: lines(
        `- list "Cities" [ref=e2]:`,
        `  - listitem [ref=e3]: Paris`
      ),
      after: lines(`- list "Cities" [ref=e2]`),
      report: press([{ role: "listitem", name: "" }]),
    });

    expect(interactionsOf(timeline)[0]?.interaction.targetRef).toBe("e3");
  });

  it("names no node of another role that has the pressed element's name", async () => {
    const timeline = await pressed({
      before: lines(`- group "Trips" [ref=e2]:`, `  - option "Paris" [ref=e3]`),
      after: lines(`- group "Trips" [ref=e2]`),
      report: press([
        { role: "button", name: "Paris" },
        { role: "group", name: "Trips" },
      ]),
    });

    expect(interactionsOf(timeline)[0]?.interaction.targetRef).toBe("e2");
  });

  it("names a pressed paragraph by its role and its own text, as the window labels it", async () => {
    const timeline = await pressed({
      before: lines(
        `- generic [active] [ref=e1]:`,
        `  - generic [ref=e2]:`,
        `    - paragraph [ref=e3]: The quick brown fox.`,
        `    - paragraph [ref=e4]: A second paragraph.`
      ),
      after: lines(
        `- generic [active] [ref=e1]:`,
        `  - generic [ref=e2]:`,
        `    - paragraph [ref=e3]: The quick brown fox.`,
        `    - paragraph [ref=e4]: A second paragraph.`,
        `  - status [ref=e5]: Copied`
      ),
      report: press([
        { role: "paragraph", name: "", text: "The quick brown fox." },
      ]),
    });

    const [step] = interactionsOf(timeline);
    expect(step?.interaction.targetRef).toBe("e3");
    expect(step?.targetElement).toBe('paragraph "The quick brown fox."');
  });

  it("takes no paragraph that holds more than text for a pressed paragraph: its label is not its text", async () => {
    const withLink = lines(
      `- paragraph [ref=e2]:`,
      `  - link "Terms" [ref=e3]`,
      `- paragraph [ref=e4]: Read the terms.`
    );
    const timeline = await pressed({
      before: withLink,
      after: lines(withLink, `- status [ref=e5]: Copied`),
      report: press([{ role: "paragraph", name: "", text: "Read the terms." }]),
    });

    expect(interactionsOf(timeline)[0]?.interaction.targetRef).toBe("e4");
  });

  it("names the nearest element above a pressed paragraph that the read lists once, when another paragraph has its text", async () => {
    const twice = lines(
      `- region "Intro" [ref=e2]:`,
      `  - paragraph [ref=e3]: Same words.`,
      `- region "Outro" [ref=e4]:`,
      `  - paragraph [ref=e5]: Same words.`
    );
    const timeline = await pressed({
      before: twice,
      after: lines(twice, `- status [ref=e6]: Copied`),
      report: press([
        { role: "paragraph", name: "", text: "Same words." },
        { role: "region", name: "Outro" },
      ]),
    });

    expect(interactionsOf(timeline)[0]?.interaction.targetRef).toBe("e4");
  });

  it("names nothing when the read lists nothing pressed once, and is recorded all the same", async () => {
    const timeline = await pressed({
      before: listOpen,
      after: picked,
      report: press([{ role: "option", name: "Lisbon" }]),
    });

    expect(interactionsOf(timeline)[0]?.interaction.targetRef).toBeNull();
  });

  it("is no step when the page changed nothing after it, and a recording of it alone is empty", async () => {
    const timeline = await pressed({ before: listOpen, after: listOpen });

    expect(interactionsOf(timeline)).toEqual([]);
    expect(await timeline.package(header)).toBeNull();
  });

  // Issue #1537: that read may show what the press did already, so its
  // change cannot be told from it.
  it("is a step that names the pressed element and lists no change when the read before it is not known to be from before the press", async () => {
    const timeline = await pressed({
      before: listOpen,
      after: listOpen,
      readBeforeThePress: false,
    });

    const [step] = interactionsOf(timeline);
    expect(step?.interaction).toMatchObject({
      targetRef: "e4",
      pressOnly: true,
    });
    expect(step?.changes).toBeNull();
  });

  it("is named by the role and name the page gave the pressed element when the read before it no longer lists it or anything above it", async () => {
    const timeline = await pressed({
      before: picked,
      after: picked,
      readBeforeThePress: false,
    });

    const [step] = interactionsOf(timeline);
    expect(step?.interaction.targetRef).toBeNull();
    expect(step?.targetElement).toBe('option "Paris"');
    expect(step?.interaction["pressedElement"]).toBe('option "Paris"');
  });

  it("is named by its role and its own text when the pressed element is a paragraph the read before it no longer lists, as the window labels one", async () => {
    const timeline = await pressed({
      before: picked,
      after: picked,
      report: press([
        { role: "paragraph", name: "", text: "The quick brown fox." },
      ]),
      readBeforeThePress: false,
    });

    const [step] = interactionsOf(timeline);
    expect(step?.interaction.targetRef).toBeNull();
    expect(step?.targetElement).toBe('paragraph "The quick brown fox."');
    expect(step?.interaction["pressedElement"]).toBe(
      'paragraph "The quick brown fox."'
    );
  });

  it("leaves what changed from the read before it to the read after it to a change of the page's own, as a sync that ended then", async () => {
    const timeline = await pressed({
      before: listOpen,
      after: lines(listOpen, `- status [ref=e6]: Synced`),
      readBeforeThePress: false,
    });
    await timeline.package(header);

    const entries = timeline.visits().flatMap((visit) => visit.entries);
    expect(entries.map((entry) => entry.kind)).toEqual([
      "interaction",
      "change",
    ]);
    expect(changesOf(entries[0])).toBeNull();
    expect(JSON.stringify(changesOf(entries[1]))).toContain("Synced");
  });

  it("leaves a focus moved just before it to a change of the page's own, when a press before it that only moved that focus is no step", async () => {
    const open = `- button "Open" [ref=e7]`;
    const trees = [
      lines(`- textbox "City" [ref=e2]: P`, open),
      lines(listOpen, open),
      lines(
        listOpen.replace(`textbox "City"`, `textbox "City" [active]`),
        open
      ),
      lines(picked, open),
    ];
    const pressOf = (
      pressed: readonly PressedElement[],
      from: number,
      readBeforeThePress: boolean
    ): TimelineAddition => ({
      kind: "interaction",
      interaction: {
        page,
        report: press(pressed),
        before: snapshotId(`snapshot_${from}`),
        after: snapshotId(`snapshot_${from + 1}`),
        at: 10 * from + 5,
        ...(readBeforeThePress ? { startsBeforeItsPress: true as const } : {}),
      },
    });
    const timeline = new Timeline();
    const additions: TimelineAddition[] = [
      { kind: "visit", page, url, cause: "initial" },
      ...trees.map((tree, index): TimelineAddition => ({
        kind: "snapshot",
        snapshot: {
          id: snapshotId(`snapshot_${index + 1}`),
          page,
          url,
          at: 10 * (index + 1),
          tree,
        },
      })),
      pressOf([{ role: "button", name: "Open" }], 1, true),
      // It moved only the focus: no step.
      pressOf(paris, 2, true),
      // Its read is not known to be from before it.
      pressOf([{ role: "textbox", name: "City" }], 3, false),
    ];
    for (const addition of additions) await timeline.add(addition);
    await timeline.package(header);

    const entries = timeline.visits().flatMap((visit) => visit.entries);
    expect(entries.map((entry) => entry.kind)).toEqual([
      "interaction",
      "change",
      "interaction",
      "change",
    ]);
    expect(JSON.stringify(changesOf(entries[1]))).toContain("City");
    expect(changesOf(entries[2])).toBeNull();
  });

  it("lists no change of it either when a click after it shows the focus that click's press moved at the read the press ends at", async () => {
    const help = `- link "Help" [ref=e6]`;
    const before = lines(listOpen, help);
    const after = lines(picked, `- link "Help" [active] [ref=e6]`);
    const timeline = new Timeline();
    const additions: TimelineAddition[] = [
      { kind: "visit", page, url, cause: "initial" },
      ...[before, after, after].map((tree, index): TimelineAddition => ({
        kind: "snapshot",
        snapshot: {
          id: snapshotId(`snapshot_${index + 1}`),
          page,
          url,
          at: 10 * (index + 1),
          tree,
        },
      })),
      {
        kind: "interaction",
        interaction: {
          page,
          report: press(paris),
          before: snapshotId("snapshot_1"),
          after: snapshotId("snapshot_2"),
          at: 15,
        },
      },
      {
        kind: "interaction",
        interaction: {
          page,
          report: {
            type: "click",
            selector: 'internal:role=link[name="Help"s]',
            target: { ref: pictureRef("e6"), tree: after },
            values: { button: "left", clickCount: 1 },
          },
          before: snapshotId("snapshot_2"),
          after: snapshotId("snapshot_3"),
          at: 25,
        },
      },
    ];
    for (const addition of additions) await timeline.add(addition);

    const [pressStep, click] = interactionsOf(timeline);
    expect(pressStep?.interaction).toMatchObject({ pressOnly: true });
    expect(pressStep?.changes).toBeNull();
    expect(click?.changes).not.toBeNull();
  });

  it("is no step when the page only moved the focus after it", async () => {
    const timeline = await pressed({
      before: listOpen,
      after: listOpen.replace(
        `textbox "City" [ref=e2]`,
        `textbox "City" [active] [ref=e2]`
      ),
    });

    expect(interactionsOf(timeline)).toEqual([]);
    expect(await timeline.package(header)).toBeNull();
  });

  it("is a step when it moved the focus off the page's root and changed more inside it", async () => {
    const timeline = await pressed({
      before: lines(
        `- generic [active] [ref=e1]:`,
        `  - status [ref=e2]`,
        `  - button "Actions" [ref=e3]`
      ),
      after: lines(
        `- generic [ref=e1]:`,
        `  - status [ref=e2]: Chose Copy`,
        `  - button "Actions" [active] [ref=e3]`
      ),
      report: press([{ role: "button", name: "Actions" }]),
    });

    const [step] = interactionsOf(timeline);
    expect(step?.interaction).toMatchObject({
      targetRef: "e3",
      pressOnly: true,
    });
  });

  it("names no element when two of the read fit the pressed one alike and nothing above it tells them apart", async () => {
    const timeline = await pressed({
      before: lines(
        `- button "Delete" [ref=e2]`,
        `- button "Delete" [ref=e3]`,
        `- status [ref=e4]`
      ),
      after: lines(
        `- button "Delete" [ref=e2]`,
        `- button "Delete" [ref=e3]`,
        `- status [ref=e4]: Deleted`
      ),
      report: press([{ role: "button", name: "Delete" }]),
    });

    const [step] = interactionsOf(timeline);
    expect(step?.interaction.targetRef).toBeNull();
  });

  it("names no element of the read that sits outside an element above the pressed one, as one the page added after the read", async () => {
    const timeline = await pressed({
      before: lines(
        `- group "Alice" [ref=e2]:`,
        `  - button "Delete" [ref=e3]`,
        `- group "Bob" [ref=e4]`
      ),
      after: lines(
        `- group "Alice" [ref=e2]:`,
        `  - button "Delete" [ref=e3]`,
        `- group "Bob" [ref=e4]: Deleted`
      ),
      report: press([
        { role: "button", name: "Delete" },
        { role: "group", name: "Bob" },
      ]),
    });

    const [step] = interactionsOf(timeline);
    expect(step?.interaction.targetRef).toBe("e4");
  });

  // Issue #1562.
  it("is a step when all it did was change the order of a list, as a drag within it does", async () => {
    const [milk, eggs] = [
      `  - listitem [ref=e3]: Milk`,
      `  - listitem [ref=e4]: Eggs`,
    ];
    const timeline = await pressed({
      before: lines(`- list "Cart" [ref=e2]:`, milk!, eggs!),
      after: lines(`- list "Cart" [ref=e2]:`, eggs!, milk!),
      report: press([{ role: "listitem", name: "", text: "Milk" }]),
    });

    expect(interactionsOf(timeline)).toMatchObject([
      {
        interaction: { pressOnly: true },
        changes: [{ element: 'list "Cart"', reordered: true }],
      },
    ]);
  });

  it("is no step when it only moved the focus off the page's root", async () => {
    const timeline = await pressed({
      before: lines(
        `- generic [active] [ref=e1]:`,
        `  - status [ref=e2]`,
        `  - button "Actions" [ref=e3]`
      ),
      after: lines(
        `- generic [ref=e1]:`,
        `  - status [ref=e2]`,
        `  - button "Actions" [active] [ref=e3]`
      ),
      report: press([{ role: "button", name: "Actions" }]),
    });

    expect(interactionsOf(timeline)).toEqual([]);
  });

  it("is a step in the Visit it was pressed in when its page went to another document, whatever the new one shows", async () => {
    const timeline = await pressed({
      before: lines(`- button "Go" [ref=e2]`),
      after: lines(`- heading "Arrived" [level=1] [ref=e2]`),
      report: press([{ role: "button", name: "Go" }]),
      afterUrl: "http://shop.test/arrival",
    });

    const [first, second] = timeline.visits();
    expect(first?.entries).toEqual([
      expect.objectContaining({
        kind: "interaction",
        interaction: expect.objectContaining({
          targetRef: "e2",
          pressOnly: true,
        }),
      }),
    ]);
    expect(second?.cause).toBe("navigate");
  });
});

// What the page changed after a press cannot always be told: the press is
// kept then, as one the page may have acted on.
describe("a press no click followed, when what the page changed cannot be told", () => {
  afterEach(() => vi.restoreAllMocks());

  /** A read core refuses: ARIA 1.3's `sectionheader` is not in its role table. */
  const unreadable = lines(
    `- main [ref=e2]:`,
    `  - sectionheader [ref=e3]: Notes`,
    `  - button "Save" [ref=e4]`
  );

  // The cases below pass whether or not core keeps a read, so they need
  // core to refuse this one.
  it("uses a read core refuses", () => {
    expect(() =>
      StructuralTree.fromAriaSnapshotYaml(
        unreadable,
        new SyntheticAriaRefFactory()
      )
    ).toThrow(/Unknown aria role/);
  });

  it.each([
    { name: "the read before it", before: unreadable, after: picked },
    { name: "the read after it", before: listOpen, after: unreadable },
  ])("is kept when $name could not be kept", async ({ before, after }) => {
    const timeline = await pressed({ before, after });

    expect(interactionsOf(timeline)).toEqual([
      expect.objectContaining({
        interaction: expect.objectContaining({ pressOnly: true }),
      }),
    ]);
  });

  it("is kept when core cannot compare the reads before and after it", async () => {
    const reconcile = StructuralTree.reconcile.bind(StructuralTree);
    vi.spyOn(StructuralTree, "reconcile").mockImplementation(
      (before, after, options) => {
        // Told of no identities: core's own record of the elements, which
        // keeps each read.
        if (!options) return reconcile(before, after);
        throw new Error("no comparison");
      }
    );

    const timeline = await pressed({ before: listOpen, after: listOpen });

    expect(interactionsOf(timeline)).toEqual([
      expect.objectContaining({
        interaction: expect.objectContaining({ pressOnly: true }),
      }),
    ]);
  });
});
