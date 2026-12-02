import { describe, expect, it } from "vitest";

import type {
  InteractionReport,
  PressedElement,
  TimelineAddition,
} from "./recorded";
import { Timeline } from "./timeline";
import { pageId, snapshotId } from "../../../testing/ids";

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
        startsBeforeItsPress: true,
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
    expect(step?.changes).not.toBeNull();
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
