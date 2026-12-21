import { readFileSync } from "node:fs";
import {
  StructuralTree,
  type AriaRef,
} from "@ayme-dev/core/structural-observation";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { SnapshotId, TimelineAddition } from "./recorded";
import { pictureRef } from "./refs";
import type { PackageHeader, Timeline } from "./timeline";
import {
  changeTreesOf,
  header,
  incompleteListsOf,
  page,
  snapshot,
  timelineOf,
  visit,
  changesOf,
} from "../../../testing/timeline/timelineBuilders";
import {
  entryId,
  pageId,
  snapshotId,
  snapshotRefOf,
  traceCallIds,
} from "../../../testing/ids";

// A recording goes on when a read of the page cannot be kept or a step's
// changes cannot be worked out: the step stays, with as much as can be told
// of it, and lists the parts it falls short on as incomplete. A read that cannot be kept holds its place
// and is never compared: what is not known is left out, never made up.

/** A click on the "Add" button, held by the gate between two reads. */
const click = (
  before: SnapshotId,
  after: SnapshotId,
  at: number
): TimelineAddition => ({
  kind: "interaction",
  interaction: {
    page: pageId("page_1"),
    report: {
      type: "click",
      selector: 'internal:role=button[name="Add"i]',
      target: { ref: pictureRef("e2"), tree: counter(0) },
      values: { button: "left" },
    },
    before,
    after,
    at,
  },
});

/** A page with a button and how often it was clicked. */
const counter = (count: number) =>
  page(`- button "Add" [ref=e2]`, `- paragraph [ref=e3]: Count ${count}`);

/**
 * A read core's parser refuses, as Playwright 1.64 returned it for
 * `<main><label for="note">Note</label><input id="note"
 * placeholder="First line\u2028second line"><button>Save</button></main>`:
 * the placeholder holds a line separator (U+2028), which the parser's
 * pattern for a property line does not match.
 */
const unreadable = [
  `- main [ref=e2]:`,
  `  - text: Note`,
  `  - textbox "Note" [ref=e3]:`,
  `    - /placeholder: First line\u2028second line`,
  `  - button "Save" [ref=e4]`,
].join("\n");

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

/** The three clicks of the cart fixture, the second of which makes the page
 * re-create "Add item": Playwright names it e7 from then on, and the
 * package keeps e5. */
const cart = () =>
  JSON.parse(fixture("cart-flow.recording.json")) as {
    header: PackageHeader;
    additions: TimelineAddition[];
  };

/** The cart fixture's package, each Interaction's entry as `entry` writes
 * it: `nth` counts them from 1. */
const cartPackage = (entry: (released: string, nth: number) => string) => {
  const mark = "      - kind: interaction\n";
  const [head, ...entries] = fixture("cart-flow.package.txt").split(mark);
  const [last, tail] = entries.pop()!.split("traceActionPoints:");
  const written = [...entries, last!].map((one, index) =>
    entry(one, index + 1)
  );
  return `${[head, ...written].join(mark)}traceActionPoints:${tail}`;
};

const withoutChangeTree = (entry: string) =>
  entry.split("        changeTree:")[0]!;

/** The line that lists the parts of an entry that are missing or may be
 * wrong, as the package writes it after the entry's Interaction. */
const incomplete = (...parts: string[]) =>
  `        incomplete: [${parts.join(", ")}]\n`;

/** A change of the page's own that may have happened at `at` and could not
 * be read or worked out, as the package writes it. */
const unknownChange = (at: number) =>
  [
    `      - kind: change`,
    `        timestamp: ${at}`,
    `        incomplete: [changeTree]`,
    ``,
  ].join("\n");

/** The `detail` line the package writes for the Recorder's own error. */
const detailLine = (error: string) => `        detail: ${error}\n`;

/** An entry of the cart fixture with that line before its Change Tree. */
const marked = (entry: string, ...parts: string[]) =>
  entry.replace(
    "        changeTree:",
    incomplete(...parts) + "        changeTree:"
  );

/** The cart fixture, replayed up to its second click; `rest` are the
 * second click and all after it. */
async function cartBeforeItsSecondClick() {
  const { header, additions } = cart();
  return {
    header,
    timeline: await timelineOf(additions.slice(0, 6)),
    rest: additions.slice(6),
  };
}

/** Each entry of a Visit by its id, and whether its changes are in the
 * package but cannot be listed. */
const unlistedOf = (timeline: Timeline) =>
  timeline
    .visits()[0]!
    .entries.map(({ id, changesNotListed }) => [id, changesNotListed === true]);

/** Whether core marked what changed on the tree's nodes: a read has no
 * marks. */
const isChangeTree = (tree: StructuralTree) =>
  tree.getAllNodes().some((node) => node.status !== undefined);

const s = (number: number) => snapshotId(`snapshot_${number}`);

/** The package's text from a Visit's first tree to its entries. */
const baselineOf = (text: string, visitId: string) =>
  text
    .split(`visitId: ${visitId}\n`)[1]!
    .split("    baselineTree:")[1]!
    .split("\n    timelineEntries:")[0]!;

/** The parts a Visit lists as incomplete, as the package writes them;
 * null when it lists none. */
const visitIncompleteOf = (text: string, visitId: string) =>
  /\n {4}incomplete: (.*)/.exec(
    "\n" +
      text.split(`visitId: ${visitId}\n`)[1]!.split("    baselineTree:")[0]!
  )?.[1] ?? null;

const changed = (...rows: string[]) =>
  [`- [ref=e1]:`, ...rows.map((row) => `  - <changed> ${row}`)].join("\n");

// Issue #1525: a page whose read never answers. The lifecycle tells the
// timeline of the read a click waited on and could not have, so the click
// is recorded at it.
describe("a read of the page that could not be taken", () => {
  const unread = (id: SnapshotId): TimelineAddition => ({
    kind: "unread",
    snapshot: { id, page: pageId("page_1"), url: "http://shop.test/" },
  });

  it("holds its place as a read that could not be kept: the step that starts at it has no element and no Change Tree, and lists both as incomplete", async () => {
    const timeline = await timelineOf([
      visit,
      unread(s(1)),
      snapshot(s(2), 20, counter(1)),
      click(s(1), s(2), 15),
      snapshot(s(3), 30, counter(2)),
      click(s(2), s(3), 25),
    ]);

    const text = (await timeline.package(
      header,
      traceCallIds({ snapshot_2: "20", snapshot_3: "30" })
    ))!;

    expect(changeTreesOf(text)).toEqual([
      { kind: "interaction", changeTree: null },
      {
        kind: "interaction",
        changeTree: changed(`[ref=e3] paragraph: Count 2`),
      },
    ]);
    expect(text).toContain(
      [
        `          id: interaction_1`,
        `          type: click`,
        `          targetRef: null`,
      ].join("\n")
    );
    expect(incompleteListsOf(text)).toEqual(["[targetRef, changeTree]", null]);
    expect(visitIncompleteOf(text, "visit_1")).toBe("[baselineTree]");
  });

  it("ends a step whose 'after' could not be had: it has no Change Tree and lists it as incomplete, and what it changed is no change of the page's own at the next read", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      unread(s(2)),
      click(s(1), s(2), 15),
      snapshot(s(3), 30, counter(1)),
      snapshot(s(4), 40, counter(2)),
      click(s(3), s(4), 35),
    ]);

    const text = (await timeline.package(header))!;

    expect(changeTreesOf(text)).toEqual([
      { kind: "interaction", changeTree: null },
      {
        kind: "interaction",
        changeTree: changed(`[ref=e3] paragraph: Count 2`),
      },
    ]);
    expect(incompleteListsOf(text)).toEqual(["[changeTree]", null]);
  });

  describe("where no step starts or ends", () => {
    const around = (resumes: boolean) => [
      visit,
      snapshot(s(1), 10, counter(0)),
      snapshot(s(2), 20, counter(1)),
      click(s(1), s(2), 15),
      unread(s(3)),
      { ...snapshot(s(4), 40, counter(2)), resumes },
      snapshot(s(5), 50, counter(3)),
      click(s(4), s(5), 45),
    ];

    it("writes a change that may have happened unseen once, on the step out of it, as it has no moment, with no element to light up", async () => {
      const timeline = await timelineOf(around(false));

      const text = (await timeline.package(header))!;
      expect(text.match(/- kind: change/g)).toHaveLength(1);
      expect(text).toContain(unknownChange(40));
      expect(timeline.liveTarget(entryId("change_1"), 0)).toBeNull();
    });

    it("writes none where recording resumes, as what changed while paused is not the recording's", async () => {
      const timeline = await timelineOf(around(true));

      expect(await timeline.package(header)).not.toContain("- kind: change");
    });
  });

  it("measures a step that starts at it to nothing, with no error, when the read before it shows where the focus was", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      unread(s(2)),
      snapshot(s(3), 30, counter(1)),
      click(s(2), s(3), 25),
    ]);

    const text = (await timeline.package(header))!;
    expect(incompleteListsOf(text)).toEqual(["[targetRef, changeTree]"]);
    expect(text).not.toContain("detail:");
  });

  it("measures a step that starts at it to nothing again, with no error, when the step is added again under its key", async () => {
    const keyed = (after: SnapshotId): TimelineAddition => ({
      ...(click(s(1), after, 15) as Extract<
        TimelineAddition,
        { kind: "interaction" }
      >),
      key: "click_1",
    });
    const timeline = await timelineOf([
      visit,
      unread(s(1)),
      snapshot(s(2), 20, counter(1)),
      keyed(s(2)),
      snapshot(s(3), 30, counter(2)),
      keyed(s(3)),
    ]);

    const text = (await timeline.package(header))!;
    expect(incompleteListsOf(text)).toEqual(["[targetRef, changeTree]"]);
    expect(text).not.toContain("detail:");
  });

  it("leaves the first tree of the Visit a step added again under its key led to listed as incomplete, when the page could not be read there", async () => {
    const next = "http://shop.test/next";
    const keyed = (after: SnapshotId): TimelineAddition => ({
      ...(click(s(1), after, 15) as Extract<
        TimelineAddition,
        { kind: "interaction" }
      >),
      key: "click_1",
    });
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      snapshot(s(2), 20, counter(1)),
      keyed(s(2)),
      { kind: "visit", page: pageId("page_1"), url: next, cause: "navigate" },
      {
        kind: "unread",
        snapshot: { id: s(3), page: pageId("page_1"), url: next },
      },
      keyed(s(3)),
      snapshot(s(4), 40, counter(7), next),
    ]);

    const text = (await timeline.package(header))!;
    expect(baselineOf(text, "visit_2")).toContain("Count 7");
    expect(visitIncompleteOf(text, "visit_2")).toBe("[baselineTree]");
  });

  it("keeps the first ref of an element the page re-created across it: recording does not resume there", async () => {
    const recording = cart();
    // The read after the second click, the first to show "Add item"
    // re-created under e7, could not be taken.
    const timeline = await timelineOf(
      recording.additions.map((addition): TimelineAddition =>
        addition.kind === "snapshot" && addition.snapshot.id === s(4)
          ? {
              kind: "unread",
              snapshot: {
                id: s(4),
                page: addition.snapshot.page,
                url: addition.snapshot.url,
              },
            }
          : addition
      )
    );

    const text = (await timeline.package(recording.header))!;
    const third = text.split("id: interaction_3")[1]!;
    expect(third).toContain("targetRef: e5");
  });

  it("is kept in no Visit when its page has none at its address", async () => {
    const timeline = await timelineOf([
      visit,
      {
        kind: "unread",
        snapshot: {
          id: s(1),
          page: pageId("page_1"),
          url: "http://shop.test/elsewhere",
        },
      },
      snapshot(s(2), 20, counter(1)),
      click(s(1), s(2), 15),
    ]);

    expect(await timeline.package(header)).toBeNull();
  });
});

describe("a read of the page that cannot be kept", () => {
  it("holds its place and is compared with nothing: the step that ends at it and the step that starts at it have no Change Tree, and the steps after are as ever", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      snapshot(s(2), 20, unreadable),
      click(s(1), s(2), 15),
      snapshot(s(3), 30, counter(2)),
      click(s(2), s(3), 25),
      snapshot(s(4), 40, counter(3)),
      click(s(3), s(4), 35),
    ]);

    const text = (await timeline.package(header))!;

    expect(changeTreesOf(text)).toEqual([
      { kind: "interaction", changeTree: null },
      { kind: "interaction", changeTree: null },
      {
        kind: "interaction",
        changeTree: changed(`[ref=e3] paragraph: Count 3`),
      },
    ]);
    // The first is found on the page before it; the second has no page
    // before it.
    expect(text).toContain(
      [
        `          id: interaction_1`,
        `          type: click`,
        `          targetRef: e2`,
      ].join("\n")
    );
    expect(text).toContain(
      [
        `          id: interaction_2`,
        `          type: click`,
        `          targetRef: null`,
      ].join("\n")
    );
    expect(incompleteListsOf(text)).toEqual([
      "[changeTree]",
      "[targetRef, changeTree]",
      null,
    ]);
  });

  it("gives what the page showed at the next read to no step: neither the step it ends nor a change of the page's own", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      snapshot(s(2), 20, unreadable),
      click(s(1), s(2), 15),
      snapshot(s(3), 30, counter(1)),
      snapshot(s(4), 40, counter(2)),
      click(s(3), s(4), 35),
    ]);

    const text = (await timeline.package(header))!;

    expect(changeTreesOf(text)).toEqual([
      { kind: "interaction", changeTree: null },
      {
        kind: "interaction",
        changeTree: changed(`[ref=e3] paragraph: Count 2`),
      },
    ]);
    expect(incompleteListsOf(text)).toEqual(["[changeTree]", null]);
  });

  it("leaves a Visit that starts at it with an empty first tree, listed as incomplete", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, unreadable),
      snapshot(s(2), 20, counter(1)),
      click(s(1), s(2), 15),
    ]);

    const text = (await timeline.package(header))!;

    expect(text).toContain(
      [
        `  - visitId: visit_1`,
        `    url: http://shop.test/`,
        `    cause: initial`,
        `    incomplete: [baselineTree]`,
        `    baselineTree: []`,
      ].join("\n")
    );
    expect(changeTreesOf(text)).toEqual([
      { kind: "interaction", changeTree: null },
    ]);
    expect(incompleteListsOf(text)).toEqual(["[targetRef, changeTree]"]);
  });

  it("holds its place when one ref names two of its elements, which core's record of the elements refuses", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      snapshot(
        s(2),
        20,
        page(`- button "Add" [ref=e2]`, `- paragraph [ref=e2]: Count 1`)
      ),
      click(s(1), s(2), 15),
      snapshot(s(3), 30, counter(2)),
      snapshot(s(4), 40, counter(3)),
      click(s(3), s(4), 35),
    ]);

    const text = (await timeline.package(header))!;

    expect(changeTreesOf(text)).toEqual([
      { kind: "interaction", changeTree: null },
      {
        kind: "interaction",
        changeTree: changed(`[ref=e3] paragraph: Count 3`),
      },
    ]);
    expect(incompleteListsOf(text)).toEqual(["[changeTree]", null]);
  });

  it("leaves a Visit that starts at it with an empty first tree, listed as incomplete, also when the page was read before it: no earlier read stands in for it", async () => {
    const other = pageId("page_2");
    const otherUrl = "http://shop.test/other";
    const read = (id: SnapshotId, at: number, tree: string) => ({
      kind: "snapshot" as const,
      snapshot: { id, page: other, url: otherUrl, at, tree },
    });
    const timeline = await timelineOf([
      visit,
      { kind: "visit", page: other, url: otherUrl, cause: "openPage" },
      read(s(1), 10, counter(7)),
      snapshot(s(2), 20, counter(0)),
      read(s(3), 30, unreadable),
      snapshot(s(4), 40, counter(1)),
      click(s(2), s(4), 35),
      read(s(5), 50, counter(8)),
      {
        kind: "interaction",
        interaction: {
          page: other,
          report: {
            type: "click",
            selector: 'internal:role=button[name="Add"i]',
            target: null,
            values: {},
          },
          before: s(3),
          after: s(5),
          at: 45,
        },
      },
    ]);

    const text = (await timeline.package(
      header,
      traceCallIds({ snapshot_3: "call@33" })
    ))!;

    expect(baselineOf(text, "visit_2")).toBe(" []");
    expect(changeTreesOf(text)).toEqual([
      {
        kind: "interaction",
        changeTree: changed(`[ref=e3] paragraph: Count 1`),
      },
      { kind: "interaction", changeTree: null },
    ]);
    expect(incompleteListsOf(text)).toEqual([null, "[targetRef, changeTree]"]);
    expect(visitIncompleteOf(text, "visit_1")).toBeNull();
    expect(visitIncompleteOf(text, "visit_2")).toBe("[baselineTree]");
  });

  it("leaves a change with no Change Tree at its time when no Interaction starts or ends at it: the step before it and the step after it are as ever", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      snapshot(s(2), 20, counter(1)),
      click(s(1), s(2), 15),
      snapshot(s(3), 30, unreadable),
      // The page went on by itself.
      snapshot(s(4), 40, counter(5)),
      snapshot(s(5), 50, counter(6)),
      click(s(4), s(5), 45),
    ]);

    const text = (await timeline.package(
      header,
      traceCallIds({ snapshot_3: "call@33" })
    ))!;

    expect(changeTreesOf(text)).toEqual([
      {
        kind: "interaction",
        changeTree: changed(`[ref=e3] paragraph: Count 1`),
      },
      { kind: "change", changeTree: null },
      {
        kind: "interaction",
        changeTree: changed(`[ref=e3] paragraph: Count 6`),
      },
    ]);
    expect(text).toContain(
      [
        `      - kind: change`,
        `        timestamp: 30`,
        `        incomplete: [changeTree]`,
        `        detail: "Invalid property line: - /placeholder: First line\u2028second line"`,
        `      - kind: interaction`,
        `        timestamp: 45`,
      ].join("\n")
    );
    expect(timeline.visits()[0]!.entries[1]).toEqual({
      kind: "change",
      id: "change_1",
      timestamp: 30,
      changes: [],
      incomplete: ["changeTree"],
    });
  });

  it.each([
    ["a read of the page's own", false],
    ["the read where recording resumes after a pause", true],
  ])(
    "leaves one change with no Change Tree for it when the next read is %s, which no Interaction starts or ends at either",
    async (_, resumes) => {
      const timeline = await timelineOf([
        visit,
        snapshot(s(1), 10, counter(0)),
        snapshot(s(2), 20, counter(1)),
        click(s(1), s(2), 15),
        snapshot(s(3), 30, unreadable),
        { ...snapshot(s(4), 40, counter(5)), resumes },
        snapshot(s(5), 50, counter(5)),
        snapshot(s(6), 60, counter(6)),
        click(s(5), s(6), 55),
      ]);

      const text = (await timeline.package(header))!;

      expect(
        changeTreesOf(text).map(({ kind, changeTree }) => [kind, changeTree])
      ).toEqual([
        ["interaction", changed(`[ref=e3] paragraph: Count 1`)],
        ["change", null],
        ["interaction", changed(`[ref=e3] paragraph: Count 6`)],
      ]);
      expect(text).toContain(unknownChange(30));
    }
  );

  it("leaves a Visit nothing was done in that starts at it, as the page a click went on to, with an empty first tree listed as incomplete", async () => {
    const next = "http://shop.test/next";
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      click(s(1), s(2), 15),
      { kind: "visit", page: pageId("page_1"), url: next, cause: "navigate" },
      snapshot(s(2), 20, unreadable, next),
    ]);

    const text = (await timeline.package(header))!;

    expect(baselineOf(text, "visit_2")).toBe(" []");
    expect(visitIncompleteOf(text, "visit_2")).toBe("[baselineTree]");
  });

  it("carries nothing over a pause it could not read the end of, neither the page before it as a Visit's first tree nor that page's refs: the page may have loaded again while paused", async () => {
    // The page as it loaded again: the same button, under a ref of its own.
    const reloaded = (count: number) =>
      page(
        `- button "Add" [ref=e7]`,
        `- paragraph [ref=e8]: Count ${count}`,
        `- status [ref=e9]: Loaded again`
      );
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      // Paused, and the page loaded again. Neither the read where
      // recording resumes nor the read before the first click is kept.
      { ...snapshot(s(2), 20, unreadable), resumes: true },
      snapshot(s(3), 30, unreadable),
      snapshot(s(4), 40, reloaded(1)),
      click(s(3), s(4), 35),
      snapshot(s(5), 50, reloaded(2)),
      click(s(4), s(5), 45),
    ]);

    const text = (await timeline.package(header))!;

    expect(baselineOf(text, "visit_1")).toBe(" []");
    expect(changeTreesOf(text)).toEqual([
      { kind: "interaction", changeTree: null },
      {
        kind: "interaction",
        changeTree: changed(`[ref=e8] paragraph: Count 2`),
      },
    ]);
    // Not e2, the ref of the button on the page before the pause.
    expect(text).toContain(
      [
        `          id: interaction_2`,
        `          type: click`,
        `          targetRef: e7`,
      ].join("\n")
    );
    // The read at 20 comes before the Visit's first tree: what the page
    // did then is no change of the recording's.
    expect(incompleteListsOf(text)).toEqual(["[targetRef, changeTree]", null]);
    expect(visitIncompleteOf(text, "visit_1")).toBe("[baselineTree]");
  });

  it("lists each part once for a step that starts and ends at reads that could not be kept", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, unreadable),
      snapshot(s(2), 20, unreadable),
      click(s(1), s(2), 15),
    ]);

    expect(incompleteListsOf((await timeline.package(header))!)).toEqual([
      "[targetRef, changeTree]",
    ]);
  });

  it("leaves the first tree of the Visit a click led to it in listed as incomplete, when the page was read again before anything else was done", async () => {
    const next = "http://shop.test/next";
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      { kind: "visit", page: pageId("page_1"), url: next, cause: "navigate" },
      snapshot(s(2), 20, unreadable, next),
      click(s(1), s(2), 15),
      snapshot(s(3), 30, counter(7), next),
    ]);

    const text = (await timeline.package(header))!;

    expect(baselineOf(text, "visit_2")).toContain("Count 7");
    expect(visitIncompleteOf(text, "visit_1")).toBeNull();
    expect(visitIncompleteOf(text, "visit_2")).toBe("[baselineTree]");
  });

  describe("where recording resumes after a pause", () => {
    const banner = (count: number) =>
      page(
        `- button "Add" [ref=e2]`,
        `- paragraph [ref=e3]: Count ${count}`,
        `- status [ref=e4]: Synced while paused`
      );
    const first = [
      visit,
      snapshot(s(1), 10, counter(0)),
      snapshot(s(2), 20, counter(1)),
      click(s(1), s(2), 15),
      // While paused the count went to 5 and a status appeared.
      { ...snapshot(s(3), 30, unreadable), resumes: true },
    ] satisfies TimelineAddition[];

    it("leaves a click that starts at it with no Change Tree: nothing is compared across the pause", async () => {
      const timeline = await timelineOf([
        ...first,
        snapshot(s(4), 40, banner(6)),
        click(s(3), s(4), 35),
        snapshot(s(5), 50, banner(7)),
        click(s(4), s(5), 45),
      ]);

      const text = (await timeline.package(header))!;

      expect(changeTreesOf(text)).toEqual([
        {
          kind: "interaction",
          changeTree: changed(`[ref=e3] paragraph: Count 1`),
        },
        { kind: "interaction", changeTree: null },
        {
          kind: "interaction",
          changeTree: changed(`[ref=e3] paragraph: Count 7`),
        },
      ]);
      expect(text).not.toContain("<added>");
      expect(incompleteListsOf(text)).toEqual([
        null,
        "[targetRef, changeTree]",
        null,
      ]);
    });

    it("leaves the refs of a recording whose read there was kept as they were: an element re-created before the pause keeps its first ref after it", async () => {
      const recreated = (count: number) =>
        page(`- button "Add" [ref=e9]`, `- paragraph [ref=e3]: Count ${count}`);
      const timeline = await timelineOf([
        visit,
        snapshot(s(1), 10, counter(0)),
        snapshot(s(2), 20, recreated(1)),
        click(s(1), s(2), 15),
        { ...snapshot(s(3), 30, recreated(1)), resumes: true },
        snapshot(s(4), 40, recreated(1)),
        snapshot(s(5), 50, recreated(2)),
        click(s(4), s(5), 45),
      ]);

      expect(await timeline.package(header)).toContain(
        [
          `          id: interaction_2`,
          `          type: click`,
          `          targetRef: e2`,
        ].join("\n")
      );
    });

    it("makes the first read kept after it the point to compare from: a click that starts there shows its own change only", async () => {
      const timeline = await timelineOf([
        ...first,
        snapshot(s(4), 40, banner(5)),
        snapshot(s(5), 50, banner(6)),
        click(s(4), s(5), 45),
      ]);

      const text = (await timeline.package(header))!;

      expect(changeTreesOf(text)).toEqual([
        {
          kind: "interaction",
          changeTree: changed(`[ref=e3] paragraph: Count 1`),
        },
        { kind: "change", changeTree: null },
        {
          kind: "interaction",
          changeTree: changed(`[ref=e3] paragraph: Count 6`),
        },
      ]);
      expect(text).toContain(unknownChange(30));
    });
  });

  describe("after typing", () => {
    const empty = page(`- textbox "Item" [ref=e2]`);
    /** Typing under a key. Its picture of the page at the first key shows
     * a help text the page had just rendered. */
    const typing = (after: SnapshotId, text: string): TimelineAddition => ({
      kind: "interaction",
      key: "fill_1",
      interaction: {
        page: pageId("page_1"),
        report: {
          type: "fill",
          selector: 'internal:role=textbox[name="Item"i]',
          target: {
            ref: pictureRef("e21"),
            tree: [
              `- generic [ref=e20]:`,
              `  - textbox "Item" [ref=e21]: m`,
              `  - paragraph [ref=e22]: Up to 40 letters`,
            ].join("\n"),
          },
          values: { text },
        },
        before: s(1),
        after,
        at: 15,
        beforeFromReport: true,
      },
    });
    const withHelp = (text: string) =>
      page(
        `- textbox "Item" [ref=e2]: ${text}`,
        `- paragraph [ref=e3]: Up to 40 letters`
      );

    it("stays as it was reported, with its latest text, when the read before it is the one that could not be kept: no read after it makes up for that", async () => {
      const timeline = await timelineOf([
        visit,
        snapshot(s(1), 10, unreadable),
        snapshot(s(2), 20, withHelp("m")),
        typing(s(2), "m"),
        snapshot(s(3), 30, withHelp("mi")),
        typing(s(3), "mi"),
      ]);

      const text = (await timeline.package(header))!;

      expect(text).toContain(
        [
          `          targetRef: null`,
          `          targetSelector: internal:role=textbox[name="Item"i]`,
          `          text: mi`,
        ].join("\n")
      );
      expect(changeTreesOf(text)).toEqual([
        { kind: "interaction", changeTree: null },
      ]);
      expect(incompleteListsOf(text)).toEqual(["[targetRef, changeTree]"]);
      expect(visitIncompleteOf(text, "visit_1")).toBe("[baselineTree]");
    });

    it("invents no change: what its picture shows is compared with no earlier page", async () => {
      const timeline = await timelineOf([
        visit,
        snapshot(s(1), 10, empty),
        snapshot(s(2), 20, unreadable),
        typing(s(2), "m"),
      ]);

      const text = (await timeline.package(header))!;

      expect(text).not.toContain("<removed>");
      expect(changeTreesOf(text).at(-1)).toEqual({
        kind: "interaction",
        changeTree: null,
      });
      // The help text the picture showed is a change of the page's own.
      expect(incompleteListsOf(text)).toEqual([null, "[changeTree]"]);
    });

    it("keeps what it changed up to its last kept read, with its latest text and the failed read's place in the trace, and is measured again at the next kept read", async () => {
      const timeline = await timelineOf([
        visit,
        snapshot(s(1), 10, empty),
        snapshot(s(2), 20, withHelp("m")),
        typing(s(2), "m"),
        snapshot(s(3), 30, unreadable),
        typing(s(3), "mi"),
        typing(s(3), "mil"),
      ]);
      const callIds = traceCallIds({
        snapshot_1: "11",
        snapshot_2: "22",
        snapshot_3: "33",
        snapshot_4: "44",
      });

      const lost = (await timeline.package(header, callIds))!;

      expect(lost).toContain("text: mil");
      expect(changeTreesOf(lost).at(-1)).toEqual({
        kind: "interaction",
        changeTree: changed(`[ref=e2] textbox "Item": m`),
      });
      expect(lost).toContain(`    afterSnapshotId: "33"`);
      // There and possibly short of what it changed since.
      expect(incompleteListsOf(lost)).toEqual([null, "[changeTree]"]);

      await timeline.add(snapshot(s(4), 40, withHelp("milk")));
      await timeline.add(typing(s(4), "milk"));

      const measured = (await timeline.package(header, callIds))!;
      expect(changeTreesOf(measured).at(-1)).toEqual({
        kind: "interaction",
        changeTree: changed(`[ref=e2] textbox "Item": milk`),
      });
      expect(incompleteListsOf(measured)).toEqual([null, null]);
    });
  });

  it("moves a fill's place in the trace on to it when it is the fill's latest read, also when nothing else of the fill is new", async () => {
    const fill = (after: SnapshotId): TimelineAddition => ({
      kind: "interaction",
      key: "fill_1",
      interaction: {
        page: pageId("page_1"),
        report: {
          type: "fill",
          selector: 'internal:role=textbox[name="Item"i]',
          target: null,
          values: { text: "m" },
        },
        before: s(1),
        after,
        at: 15,
      },
    });
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, page(`- textbox "Item" [ref=e2]`)),
      // The fill ends at the read it started at, the Visit's first.
      fill(s(1)),
      fill(s(1)),
    ]);
    const callIds = traceCallIds({
      snapshot_1: "11",
      snapshot_2: "22",
      snapshot_3: "33",
    });

    expect(await timeline.package(header, callIds)).toContain(
      [
        `    afterSnapshotId: "11"`,
        `    startedAt: 15`,
        `    endedAt: 10`,
      ].join("\n")
    );

    await timeline.add(
      snapshot(s(2), 20, page(`- textbox "Item" [ref=e2]: m`))
    );
    await timeline.add(fill(s(2)));
    await timeline.add(snapshot(s(3), 30, unreadable));
    await timeline.add(fill(s(3)));

    expect(await timeline.package(header, callIds)).toContain(
      [
        `    afterSnapshotId: "33"`,
        `    startedAt: 15`,
        `    endedAt: 30`,
      ].join("\n")
    );
  });

  it("leaves an assertion whose element was picked in it with its selector only: a ref of an earlier read may name another element", async () => {
    const saved = page(
      `- button "Save" [ref=e2]`,
      `- paragraph [ref=e3]: Saved`
    );
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, saved),
      snapshot(s(2), 20, unreadable),
      {
        kind: "interaction",
        interaction: {
          page: pageId("page_1"),
          report: {
            type: "assertVisible",
            selector: 'internal:role=paragraph >> internal:has-text="Saved"i',
            target: null,
            // The read before has an element under this ref too.
            snapshotTarget: snapshotRefOf("e3"),
            locator: "getByRole('paragraph').filter({ hasText: 'Saved' })",
            values: {},
          },
          before: s(1),
          after: s(1),
          at: 10,
          targetRead: s(2),
        },
      },
    ]);

    expect(timeline.visits()[0]!.entries[0]).toMatchObject({
      interaction: {
        targetRef: null,
        targetSelector: 'internal:role=paragraph >> internal:has-text="Saved"i',
      },
      targetElement: "getByRole('paragraph').filter({ hasText: 'Saved' })",
    });
    // Whether the page changed by itself up to that read is not known.
    expect(incompleteListsOf((await timeline.package(header))!)).toEqual([
      "[targetRef]",
      "[changeTree]",
    ]);
  });

  it("finds an entry's target by its selector while it is the page's latest read: no ref of an earlier read is asked for", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      snapshot(s(2), 20, counter(1)),
      click(s(1), s(2), 15),
      snapshot(s(3), 30, unreadable),
    ]);

    expect(timeline.liveTarget(entryId("interaction_1"))).toEqual({
      page: pageId("page_1"),
      find: { by: "selector", selector: 'internal:role=button[name="Add"i]' },
    });
  });

  it("keeps its place in the trace, which still holds the page it could not keep", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      snapshot(s(2), 20, unreadable),
      click(s(1), s(2), 15),
    ]);

    expect(
      await timeline.package(
        header,
        traceCallIds({ snapshot_1: "11", snapshot_2: "17" })
      )
    ).toContain(
      [
        `  - interactionId: interaction_1`,
        `    pageId: page_1`,
        `    beforeSnapshotId: "11"`,
        `    afterSnapshotId: "17"`,
      ].join("\n")
    );
  });

  it("costs the next click the focus its press moved, which shows against the read before it; an element the lost read was the first to show re-created still keeps its first ref", async () => {
    const recording = cart();
    // The read after the second click: the first to show "Add item"
    // re-created, under e7.
    const timeline = await timelineOf(
      recording.additions.map((addition) =>
        addition.kind === "snapshot" && addition.snapshot.id === s(4)
          ? {
              ...addition,
              snapshot: { ...addition.snapshot, tree: unreadable },
            }
          : addition
      )
    );

    expect(await timeline.package(recording.header)).toBe(
      cartPackage((released, nth) =>
        nth === 1
          ? released
          : nth === 2
            ? withoutChangeTree(released) +
              incomplete("changeTree") +
              detailLine(
                `"Invalid property line: - /placeholder: First line\u2028second line"`
              )
            : // The focus its press moved shows against the read before
              // it, which is the one that could not be kept.
              released
                .replace(
                  `            - <changed> [ref=e5] button "Add item" [active]\n`,
                  ""
                )
                .replace(
                  `            - <changed> [ref=e6] button "Redraw"\n`,
                  ""
                )
      )
    );
  });
});

/** Makes core's comparison of two trees fail: `always`, or only where it
 * is told which elements are the same by more than their refs. */
const comparisonFails = (always: boolean) => {
  const reconcile = StructuralTree.reconcile.bind(StructuralTree);
  vi.spyOn(StructuralTree, "reconcile").mockImplementation(
    (before, after, options) => {
      // Told of no identities: core's own record of the elements.
      if (!options) return reconcile(before, after);
      const sameByMore = options.sameIdentity!(
        "e5" as AriaRef,
        "e7" as AriaRef
      );
      if (always || sameByMore) throw new Error("no comparison");
      return reconcile(before, after, options);
    }
  );
};

// The three stages a step's changes are worked out in have no input known
// to break them: the pages that did are fixed. So each is broken here where
// it calls core, as the fixed ones broke.
describe("a step whose changes cannot be worked out", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps its Change Tree when only its rows cannot be named: the package is the same, and the entry says its changes cannot be listed", async () => {
    const ancestorsOf = StructuralTree.prototype.getAncestorsOf;
    vi.spyOn(StructuralTree.prototype, "getAncestorsOf").mockImplementation(
      function (this: StructuralTree, ref) {
        if (isChangeTree(this))
          throw new Error("Structural tree contains a parent cycle at e5");
        return ancestorsOf.call(this, ref);
      }
    );
    const { header, additions } = cart();

    const timeline = await timelineOf(additions);

    expect(await timeline.package(header)).toBe(
      fixture("cart-flow.package.txt")
    );
    expect(timeline.visits()[0]!.entries.map(changesOf)).toEqual([[], [], []]);
    // It has no row to find an element by either.
    expect(timeline.liveTarget(entryId("interaction_3"), 0)).toBeNull();
    expect(unlistedOf(timeline)).toEqual(
      [1, 2, 3].map((nth) => [`interaction_${nth}`, true])
    );
  });

  describe("when its elements cannot be written under their first refs", () => {
    // Core keeps the later ref of an element it matched under two. Each
    // Change Tree is there, and may be wrong.
    const underOwnRefs = cartPackage((released) =>
      marked(released, "changeTree")
    ).replaceAll(
      `<changed> [ref=e5] button "Add item"`,
      `<changed> [ref=e7] button "Add item"`
    );

    it("keeps core's Change Tree under the refs the page gave: a re-created element shows under its new ref, and the target under its first", async () => {
      const beforeNode = StructuralTree.prototype.getBeforeNode;
      const failed = new WeakSet<StructuralTree>();
      vi.spyOn(StructuralTree.prototype, "getBeforeNode").mockImplementation(
        function (this: StructuralTree, ref) {
          // Once for each Change Tree: as it is renamed, not as its rows
          // are named after.
          if (isChangeTree(this) && !failed.has(this)) {
            failed.add(this);
            throw new Error("Cannot read properties of undefined");
          }
          return beforeNode.call(this, ref);
        }
      );
      const { header, additions } = cart();

      const timeline = await timelineOf(additions);

      expect(await timeline.package(header)).toBe(
        underOwnRefs.replaceAll(
          incomplete("changeTree"),
          incomplete("changeTree") +
            detailLine("Cannot read properties of undefined")
        )
      );
    });

    it("does the same when the renaming leaves one ref on two elements", async () => {
      const duplicateRef = StructuralTree.prototype.findDuplicateRef;
      vi.spyOn(StructuralTree.prototype, "findDuplicateRef").mockImplementation(
        function (this: StructuralTree) {
          return isChangeTree(this)
            ? ("e5" as AriaRef)
            : duplicateRef.call(this);
        }
      );
      const { header, additions } = cart();

      const timeline = await timelineOf(additions);

      expect(await timeline.package(header)).toBe(underOwnRefs);
    });

    it("keeps the Change Tree of a change of the page's own too, and lists it as incomplete", async () => {
      const duplicateRef = StructuralTree.prototype.findDuplicateRef;
      vi.spyOn(StructuralTree.prototype, "findDuplicateRef").mockImplementation(
        function (this: StructuralTree) {
          return isChangeTree(this)
            ? ("e3" as AriaRef)
            : duplicateRef.call(this);
        }
      );

      const timeline = await timelineOf([
        visit,
        snapshot(s(1), 10, counter(0)),
        snapshot(s(2), 20, counter(1)),
        click(s(1), s(2), 15),
        // The page went on by itself.
        snapshot(s(3), 30, counter(5)),
        snapshot(s(4), 40, counter(6)),
        click(s(3), s(4), 35),
      ]);
      const text = (await timeline.package(header))!;

      expect(changeTreesOf(text)).toEqual([
        {
          kind: "interaction",
          changeTree: changed(`[ref=e3] paragraph: Count 1`),
        },
        { kind: "change", changeTree: changed(`[ref=e3] paragraph: Count 5`) },
        {
          kind: "interaction",
          changeTree: changed(`[ref=e3] paragraph: Count 6`),
        },
      ]);
      expect(incompleteListsOf(text)).toEqual([
        "[changeTree]",
        "[changeTree]",
        "[changeTree]",
      ]);
      expect(text).toContain(
        [
          `      - kind: change`,
          `        timestamp: 30`,
          `        incomplete: [changeTree]`,
          `        changeTree:`,
        ].join("\n")
      );
    });

    it("still answers where a row's element is now, by the selector of its label", async () => {
      const duplicateRef = StructuralTree.prototype.findDuplicateRef;
      vi.spyOn(StructuralTree.prototype, "findDuplicateRef").mockImplementation(
        function (this: StructuralTree) {
          return isChangeTree(this)
            ? ("e5" as AriaRef)
            : duplicateRef.call(this);
        }
      );

      const timeline = await timelineOf(cart().additions);

      // The second row of the third click: "Add item", under e7.
      expect(timeline.liveTarget(entryId("interaction_3"), 1)).toEqual({
        page: pageId("page_1"),
        find: {
          by: "selector",
          selector: 'internal:role=button[name="Add item"s]',
        },
      });
    });
  });

  it("is compared again with only an element under the same ref taken for the same one: a re-created element shows as removed and added", async () => {
    const { header, timeline, rest } = await cartBeforeItsSecondClick();
    comparisonFails(false);
    for (const addition of rest) await timeline.add(addition);

    expect(await timeline.package(header)).toBe(
      cartPackage((released, nth) =>
        nth === 1
          ? released
          : marked(
              nth === 2
                ? released.replace(
                    `            - <changed> [ref=e5] button "Add item"\n`,
                    [
                      `            - <added> [ref=e7] button "Add item"`,
                      `            - <removed> [ref=e5] button "Add item" [active]`,
                      ``,
                    ].join("\n")
                  )
                : released,
              "changeTree"
            ).replace(
              incomplete("changeTree"),
              incomplete("changeTree") + detailLine("no comparison")
            )
      )
    );
  });

  it("has no Change Tree when no comparison can be made, and keeps its target and what was entered", async () => {
    const { header, timeline, rest } = await cartBeforeItsSecondClick();
    comparisonFails(true);
    for (const addition of rest) await timeline.add(addition);

    // A step between two reads that no Interaction spans cannot be
    // compared either: whether the page changed there is not known.
    const unknownAfter = [2942.489, 4556.149, 6939.468];
    expect(await timeline.package(header)).toBe(
      cartPackage(
        (released, nth) =>
          (nth === 1
            ? released
            : withoutChangeTree(released) +
              incomplete("changeTree") +
              detailLine("no comparison")) +
          (nth <= 3
            ? unknownChange(unknownAfter[nth - 1]!) +
              detailLine("no comparison")
            : "")
      )
    );
  });

  it("stays in the recording with what Playwright reported of it when nothing of it can be measured: its type, its selector, its values and its place in the trace", async () => {
    const { header, timeline, rest } = await cartBeforeItsSecondClick();
    vi.spyOn(StructuralTree.prototype, "getAncestorsOf").mockImplementation(
      () => {
        throw new Error("Structural tree contains a parent cycle at e5");
      }
    );
    for (const addition of rest) await timeline.add(addition);

    const text = (await timeline.package(
      header,
      traceCallIds({ snapshot_3: "31", snapshot_4: "42" })
    ))!;

    expect(text.split("traceActionPoints:")[0]).toBe(
      cartPackage((released, nth) =>
        nth === 1
          ? released
          : withoutChangeTree(released).replace(
              /targetRef: e\d/,
              "targetRef: null"
            ) +
            incomplete("targetRef", "changeTree") +
            detailLine("Structural tree contains a parent cycle at e5")
      ).split("traceActionPoints:")[0]
    );
    expect(text).toContain(
      [
        `  - interactionId: interaction_2`,
        `    pageId: page_1`,
        `    beforeSnapshotId: "31"`,
        `    afterSnapshotId: "42"`,
      ].join("\n")
    );
  });
});

describe("a change of the page's own whose changes cannot be listed", () => {
  afterEach(() => vi.restoreAllMocks());

  /** Makes the rows of every Change Tree impossible to name. */
  const rowsCannotBeNamed = () => {
    const ancestorsOf = StructuralTree.prototype.getAncestorsOf;
    vi.spyOn(StructuralTree.prototype, "getAncestorsOf").mockImplementation(
      function (this: StructuralTree, ref) {
        if (isChangeTree(this))
          throw new Error("Structural tree contains a parent cycle at e5");
        return ancestorsOf.call(this, ref);
      }
    );
  };
  /** Typing "m" under a key. Its picture of the page at the first key
   * shows a help text the read before it does not have. */
  const typing = (after: SnapshotId | null): TimelineAddition => ({
    kind: "interaction",
    key: "fill_1",
    interaction: {
      page: pageId("page_1"),
      report: {
        type: "fill",
        selector: 'internal:role=textbox[name="Item"i]',
        target: {
          ref: pictureRef("e21"),
          tree: [
            `- generic [ref=e20]:`,
            `  - textbox "Item" [ref=e21]: m`,
            `  - paragraph [ref=e22]: Up to 40 letters`,
          ].join("\n"),
        },
        values: { text: "m" },
      },
      before: s(1),
      after,
      at: 15,
      beforeFromReport: true,
    },
  });
  const empty = page(`- textbox "Item" [ref=e2]`);
  const withHelp = page(
    `- textbox "Item" [ref=e2]: m`,
    `- paragraph [ref=e3]: Up to 40 letters`
  );

  it("says so on itself, as each Interaction does: the package is as it is", async () => {
    rowsCannotBeNamed();

    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      snapshot(s(2), 20, counter(1)),
      click(s(1), s(2), 15),
      // The page went on by itself, twice.
      snapshot(s(3), 30, counter(5)),
      snapshot(s(5), 32, counter(7)),
      snapshot(s(4), 40, counter(8)),
      click(s(5), s(4), 35),
    ]);

    expect(await timeline.package(header)).toContain(
      [`      - kind: change`, `        timestamp: 30`].join("\n")
    );
    expect(unlistedOf(timeline)).toEqual([
      ["interaction_1", true],
      ["change_1", true],
      ["change_2", true],
      ["interaction_2", true],
    ]);
  });

  it("says so on itself when no Interaction is before it, as what had changed by the first key of typing", async () => {
    rowsCannotBeNamed();

    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, empty),
      typing(null),
    ]);

    expect(unlistedOf(timeline)).toEqual([
      ["change_1", true],
      // Its own changes are none.
      ["interaction_1", false],
    ]);
  });

  it("says so on itself when a later read names its elements and its rows cannot be named again", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, empty),
      typing(null),
    ]);
    rowsCannotBeNamed();
    await timeline.add(snapshot(s(2), 20, withHelp));
    await timeline.add(typing(s(2)));

    expect(
      timeline
        .visits()[0]!
        .entries.map((entry) => [entry.kind, changesOf(entry)])
    ).toEqual([
      ["change", []],
      ["interaction", []],
    ]);
    expect(unlistedOf(timeline)).toEqual([
      ["change_1", true],
      ["interaction_1", true],
    ]);
  });

  it("leaves a change with no Change Tree at the time of each step that cannot be worked out", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      snapshot(s(2), 20, counter(1)),
      click(s(1), s(2), 15),
    ]);
    comparisonFails(true);
    await timeline.add(snapshot(s(3), 30, counter(2)));
    await timeline.add(snapshot(s(4), 40, counter(3)));

    const text = (await timeline.package(header))!;

    const failed = detailLine("no comparison");
    expect(text).toContain(
      unknownChange(30) + failed + unknownChange(40) + failed
    );
    expect(changeTreesOf(text).map(({ kind }) => kind)).toEqual([
      "interaction",
      "change",
      "change",
    ]);
  });
});

describe("typing whose picture of the page cannot be read at all", () => {
  afterEach(() => vi.restoreAllMocks());

  it("stays in the recording with its text, and with no target and no Change Tree", async () => {
    const empty = page(`- textbox "Item" [ref=e2]`);
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, empty),
      snapshot(s(2), 20, page(`- textbox "Item" [ref=e2]: m`)),
    ]);
    // Core compares the two reads for the picture, and fails.
    vi.spyOn(StructuralTree, "reconcile").mockImplementation(() => {
      throw new Error("no comparison");
    });
    await timeline.add({
      kind: "interaction",
      interaction: {
        page: pageId("page_1"),
        report: {
          type: "fill",
          selector: 'internal:role=textbox[name="Item"i]',
          target: { ref: pictureRef("e2"), tree: empty },
          values: { text: "m" },
        },
        before: s(1),
        after: s(2),
        at: 15,
        beforeFromReport: true,
      },
    });

    expect(await timeline.package(header)).toContain(
      [
        `    timelineEntries:`,
        `      - kind: interaction`,
        `        timestamp: 15`,
        `        interaction:`,
        `          id: interaction_1`,
        `          type: fill`,
        `          targetRef: null`,
        `          targetSelector: internal:role=textbox[name="Item"i]`,
        `          text: m`,
        `        incomplete: [targetRef, changeTree]`,
        `        detail: no comparison`,
        `traceActionPoints: []`,
      ].join("\n")
    );
  });
});

describe("a Visit's first tree that cannot be written under its elements' first refs", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is written under the refs the page gave, and listed as incomplete", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      // The page re-created the button before the first step.
      snapshot(
        s(2),
        20,
        page(`- button "Add" [ref=e9]`, `- paragraph [ref=e3]: Count 0`)
      ),
      snapshot(
        s(3),
        30,
        page(`- button "Add" [ref=e9]`, `- paragraph [ref=e3]: Count 1`)
      ),
      click(s(2), s(3), 25),
    ]);
    vi.spyOn(StructuralTree.prototype, "findDuplicateRef").mockReturnValue(
      "e2" as AriaRef
    );

    const text = (await timeline.package(header))!;

    expect(baselineOf(text, "visit_1")).toBe(
      [
        ``,
        `      - [ref=e1]:`,
        `        - [ref=e9] button "Add"`,
        `        - [ref=e3] paragraph: Count 0`,
      ].join("\n")
    );
    expect(text).toContain("targetRef: e2");
    expect(visitIncompleteOf(text, "visit_1")).toBe("[baselineTree]");
  });
  it("is written under the refs the page gave, and listed as incomplete, when writing it under first refs breaks", async () => {
    const timeline = await timelineOf([
      visit,
      snapshot(s(1), 10, counter(0)),
      snapshot(s(2), 20, counter(1)),
      click(s(1), s(2), 15),
    ]);
    vi.spyOn(StructuralTree.prototype, "getBeforeNode").mockImplementation(
      () => {
        throw new Error("Cannot read properties of undefined");
      }
    );

    const text = (await timeline.package(header))!;

    expect(baselineOf(text, "visit_1")).toContain(`[ref=e2] button "Add"`);
    expect(visitIncompleteOf(text, "visit_1")).toBe("[baselineTree]");
  });
});

// Story 31 of #1841: the Recorder's own error text is on the entry it left
// short, so that a bug report with the package carries it.
describe("the Recorder's own error, on the entry it left short", () => {
  afterEach(() => vi.restoreAllMocks());

  /** The entries' `detail` lines, by the entry's kind, in order. */
  const detailsOf = (text: string) =>
    text
      .split("      - kind: ")
      .slice(1)
      .map((entry) => [
        entry.split("\n")[0],
        /^ {8}detail: (.*)$/m.exec(entry)?.[1],
      ]);
  const twoClicks = [
    visit,
    snapshot(s(1), 10, counter(0)),
    snapshot(s(2), 20, counter(1)),
    click(s(1), s(2), 15),
    snapshot(s(3), 30, counter(5)),
    snapshot(s(4), 40, counter(6)),
    click(s(3), s(4), 35),
  ];

  it("is on an Interaction and on a change of the page's own that could not be compared", async () => {
    comparisonFails(true);

    const text = (await (await timelineOf(twoClicks)).package(header))!;

    expect(detailsOf(text)).toEqual([
      ["interaction", "no comparison"],
      ["change", "no comparison"],
      ["interaction", "no comparison"],
    ]);
  });

  it("is on an Interaction compared again after core's record of its elements failed", async () => {
    comparisonFails(false);
    const { header, timeline, rest } = await cartBeforeItsSecondClick();
    for (const addition of rest) await timeline.add(addition);

    expect(detailsOf((await timeline.package(header))!)).toEqual([
      ["interaction", undefined],
      ["interaction", "no comparison"],
      ["interaction", "no comparison"],
    ]);
  });

  it("is on an Interaction whose Change Tree could not be written under its elements' first refs", async () => {
    const beforeNode = StructuralTree.prototype.getBeforeNode;
    vi.spyOn(StructuralTree.prototype, "getBeforeNode").mockImplementation(
      function (this: StructuralTree, ref) {
        if (isChangeTree(this))
          throw new Error("Cannot read properties of undefined");
        return beforeNode.call(this, ref);
      }
    );
    const { header, additions } = cart();

    const text = (await (await timelineOf(additions)).package(header))!;

    expect(detailsOf(text).map(([, detail]) => detail)).toEqual([
      "Cannot read properties of undefined",
      "Cannot read properties of undefined",
      "Cannot read properties of undefined",
    ]);
  });

  describe("that cost it a read of the page", () => {
    /** Core's parser's error for `unreadable`. */
    const refused = expect.stringContaining("Invalid property line");
    const twoOnOneRef = page(
      `- button "Add" [ref=e2]`,
      `- paragraph [ref=e2]: Count 1`
    );

    it("is on the step that ends at the read and on the step that starts at it, and on no step after", async () => {
      const timeline = await timelineOf([
        visit,
        snapshot(s(1), 10, counter(0)),
        snapshot(s(2), 20, unreadable),
        click(s(1), s(2), 15),
        snapshot(s(3), 30, counter(2)),
        click(s(2), s(3), 25),
        snapshot(s(4), 40, counter(3)),
        click(s(3), s(4), 35),
      ]);

      expect(detailsOf((await timeline.package(header))!)).toEqual([
        ["interaction", refused],
        ["interaction", refused],
        ["interaction", undefined],
      ]);
    });

    it("is the error of the read a step starts at, when the read it ends at could not be kept either", async () => {
      const timeline = await timelineOf([
        visit,
        snapshot(s(1), 10, twoOnOneRef),
        snapshot(s(2), 20, unreadable),
        click(s(1), s(2), 15),
      ]);

      const [[, detail]] = detailsOf((await timeline.package(header))!);

      expect(detail).toEqual(expect.any(String));
      expect(detail).not.toEqual(refused);
    });

    it("is on an assertion whose element was picked in the read, and on the change of the page's own up to it", async () => {
      const timeline = await timelineOf([
        visit,
        snapshot(s(1), 10, counter(0)),
        snapshot(s(2), 20, unreadable),
        {
          kind: "interaction",
          interaction: {
            page: pageId("page_1"),
            report: {
              type: "assertVisible",
              selector: "internal:role=paragraph",
              target: null,
              snapshotTarget: snapshotRefOf("e3"),
              values: {},
            },
            before: s(1),
            after: s(1),
            at: 10,
            targetRead: s(2),
          },
        },
      ]);

      expect(detailsOf((await timeline.package(header))!)).toEqual([
        ["interaction", refused],
        ["change", refused],
      ]);
    });

    it("is not on a step that left its page for one whose first read could not be kept: the step is short of nothing", async () => {
      const next = "http://shop.test/next";
      const timeline = await timelineOf([
        visit,
        snapshot(s(1), 10, counter(0)),
        { kind: "visit", page: pageId("page_1"), url: next, cause: "navigate" },
        snapshot(s(2), 20, unreadable, next),
        click(s(1), s(2), 15),
      ]);

      expect(detailsOf((await timeline.package(header))!)).toEqual([
        ["interaction", undefined],
      ]);
    });

    it("stays on typing that ends at the read when Playwright revises its text", async () => {
      const fill = (text: string) => ({
        type: "fill" as const,
        selector: 'internal:role=textbox[name="Item"i]',
        target: null,
        values: { text },
      });
      const timeline = await timelineOf([
        visit,
        snapshot(s(1), 10, page(`- textbox "Item" [ref=e2]`)),
        snapshot(s(2), 20, unreadable),
        {
          kind: "interaction",
          key: "fill_1",
          interaction: {
            page: pageId("page_1"),
            report: fill("milk"),
            before: s(1),
            after: s(2),
            at: 15,
          },
        },
        { kind: "text", key: "fill_1", report: fill("milky") },
      ]);

      const text = (await timeline.package(header))!;

      expect(text).toContain("text: milky");
      expect(detailsOf(text)).toEqual([["interaction", refused]]);
    });
  });

  it("is on an Interaction nothing of which could be measured", async () => {
    const { header, timeline, rest } = await cartBeforeItsSecondClick();
    vi.spyOn(StructuralTree.prototype, "getAncestorsOf").mockImplementation(
      () => {
        throw new Error("Structural tree contains a parent cycle at e5");
      }
    );
    for (const addition of rest) await timeline.add(addition);

    expect(detailsOf((await timeline.package(header))!)).toEqual([
      ["interaction", undefined],
      ["interaction", "Structural tree contains a parent cycle at e5"],
      ["interaction", "Structural tree contains a parent cycle at e5"],
    ]);
  });
});
