import fc from "fast-check";
import { describe, expect, it } from "vitest";

import type { TimelineAddition } from "./recorded";
import { pictureRef } from "./refs";
import {
  changesOf,
  changeTreesOf,
  header,
  refsTwiceInOneTree,
  snapshot,
  timelineOf,
  visit,
} from "../../../testing/timeline/timelineBuilders";
import { pageId, snapshotId } from "../../../testing/ids";

// The identity rules of #1517, on small random pages the page changes
// between reads as a real one does: Playwright keeps an element's ref while
// the element lives with the same role and name, through a move, a wrap or a
// return to the page, and gives a new element, a re-created one included,
// or one whose role or name changed, a ref of its own. One change goes
// beyond Playwright 1.66: a role or name that changes under the same ref,
// which core parses all the same and #1513's pages had.

/** An element of the page, by the ref Playwright gave it. */
type Element = {
  ref: number;
  role: string;
  name?: string;
  children?: Element[];
};

type Shape = Pick<Element, "role" | "name"> & { container: boolean };

const shapes: Shape[] = [
  { role: "button", name: "Save", container: false },
  { role: "button", name: "Add", container: false },
  { role: "link", name: "Home", container: false },
  { role: "heading", name: "Cart", container: false },
  { role: "generic", container: true },
  { role: "region", name: "Cart", container: true },
];

/** What the page does between two reads. Each number picks among what
 * is there at that moment, so every change applies to any page and a
 * shrunk one stays valid. */
type Change = {
  kind:
    | "remove"
    | "add"
    | "wrap"
    | "unwrap"
    | "move"
    | "recreate"
    | "rename"
    | "renameInPlace"
    | "bringBack";
  which: number;
  where: number;
  at: number;
  shape: number;
};

/** A click that ends with a step: on the element `target` picks in the
 * read it starts from, which is `reach` reads before the step's own, or the
 * end of the click before, whichever is later. */
type Click = { reach: number; target: number };
type Step = { changes: Change[]; click: Click | null };
type Flow = { start: Tree; steps: Step[] };
type Tree = { shape: number; children: Tree }[];

/** Elements up to `depth` levels deep, at most three beside each other. */
const treeOf = (depth: number): fc.Arbitrary<Tree> =>
  fc.array(
    fc.record({
      shape: fc.nat(shapes.length - 1),
      children: depth > 1 ? treeOf(depth - 1) : fc.constant([]),
    }),
    { maxLength: 3 }
  );
const tree = treeOf(2);

const change: fc.Arbitrary<Change> = fc.record({
  // Weighted to the changes that test identity most: a page that brings an
  // element back, or makes a new one in its place, under a name it had.
  kind: fc.oneof(
    { arbitrary: fc.constant("recreate" as const), weight: 3 },
    { arbitrary: fc.constant("bringBack" as const), weight: 3 },
    { arbitrary: fc.constant("renameInPlace" as const), weight: 2 },
    ...(["remove", "add", "wrap", "unwrap", "move", "rename"] as const).map(
      (kind) => ({ arbitrary: fc.constant(kind), weight: 1 })
    )
  ),
  which: fc.nat(20),
  where: fc.nat(20),
  at: fc.nat(5),
  shape: fc.nat(shapes.length - 1),
});

const flow: fc.Arbitrary<Flow> = fc.record({
  start: tree.filter((nodes) => nodes.length > 0),
  steps: fc.array(
    fc.record({
      changes: fc.array(change, { minLength: 1, maxLength: 3 }),
      click: fc.option(fc.record({ reach: fc.nat(2), target: fc.nat(20) }), {
        nil: null,
      }),
    }),
    { minLength: 1, maxLength: 4 }
  ),
});

/** The page through a flow, as Playwright reads it after each step. */
function readsOf({ start, steps }: Flow): string[] {
  let next = 1;
  const fresh = (shape: Shape, children: Element[] = []): Element => ({
    ref: next++,
    role: shape.role,
    ...(shape.name ? { name: shape.name } : {}),
    ...(shape.container ? { children } : {}),
  });
  const build = (nodes: Tree): Element[] =>
    nodes.map((node) => {
      const shape = shapes[node.shape]!;
      return fresh(shape, shape.container ? build(node.children) : []);
    });
  const root: Element = { ref: next++, role: "generic", children: [] };
  root.children = build(start);
  const removed: Element[] = [];
  // Changes pick the elements touched last first: fast-check favours small
  // numbers, so a change often follows up on the one before it, as the
  // pages of #1512 and #1513 did.
  const touched: Element[] = [];
  const touch = (element: Element) => {
    const index = touched.indexOf(element);
    if (index >= 0) touched.splice(index, 1);
    touched.unshift(element);
  };

  const below = (element: Element): Element[] =>
    (element.children ?? []).flatMap((child) => [child, ...below(child)]);
  const parentOf = (element: Element) =>
    [root, ...below(root)].find((one) => one.children?.includes(element))!;
  const detach = (element: Element) => {
    const siblings = parentOf(element).children!;
    siblings.splice(siblings.indexOf(element), 1);
  };
  const insert = (into: Element, at: number, element: Element) =>
    into.children!.splice(at % (into.children!.length + 1), 0, element);
  const replace = (element: Element, ...by: Element[]) => {
    const siblings = parentOf(element).children!;
    siblings.splice(siblings.indexOf(element), 1, ...by);
  };
  const recreated = (element: Element): Element =>
    fresh(
      { ...element, container: element.children !== undefined },
      element.children?.map(recreated)
    );

  const apply = ({ kind, which, where, at, shape }: Change) => {
    const present = below(root);
    const elements = [
      ...touched.filter((one) => present.includes(one)),
      ...present.filter((one) => !touched.includes(one)),
    ];
    const target = elements[which % Math.max(elements.length, 1)];
    const containersOutside = (element?: Element) =>
      [root, ...below(root)].filter(
        (one) =>
          one.children !== undefined &&
          (!element || (one !== element && !below(element).includes(one)))
      );
    switch (kind) {
      case "add": {
        const into = containersOutside();
        const added = fresh(shapes[shape]!);
        insert(into[where % into.length]!, at, added);
        touch(added);
        return;
      }
      case "bringBack": {
        if (removed.length === 0) return;
        const back = removed.splice(
          removed.length - 1 - (which % removed.length),
          1
        )[0]!;
        const into = containersOutside();
        insert(into[where % into.length]!, at, back);
        touch(back);
        return;
      }
    }
    if (!target) return;
    switch (kind) {
      case "remove":
        detach(target);
        removed.push(target);
        return;
      case "wrap":
        replace(target, fresh(shapes[4]!, [target]));
        touch(target);
        return;
      case "unwrap":
        if (!target.children) return;
        replace(target, ...target.children);
        target.children = [];
        removed.push(target);
        return;
      case "move": {
        const into = containersOutside(target);
        detach(target);
        insert(into[where % into.length]!, at, target);
        touch(target);
        return;
      }
      case "recreate": {
        const copy = recreated(target);
        replace(target, copy);
        removed.push(target);
        touch(copy);
        return;
      }
      case "rename":
      case "renameInPlace": {
        const to = shapes[shape]!;
        if (
          (to.role === target.role && to.name === target.name) ||
          (!to.container && target.children?.length)
        )
          return;
        if (kind === "rename") target.ref = next++;
        target.role = to.role;
        if (to.name) target.name = to.name;
        else delete target.name;
        if (to.container) target.children ??= [];
        else delete target.children;
        touch(target);
        return;
      }
    }
  };

  const read = () => yamlOf(root, 0);
  return [
    read(),
    ...steps.map((step) => {
      step.changes.forEach(apply);
      return read();
    }),
  ];
}

const yamlOf = (element: Element, depth: number): string => {
  const name = element.name ? ` "${element.name}"` : "";
  const level = element.role === "heading" ? " [level=2]" : "";
  const line = `${"  ".repeat(depth)}- ${element.role}${name}${level} [ref=e${element.ref}]`;
  if (!element.children?.length) return line;
  return [
    `${line}:`,
    ...element.children.map((child) => yamlOf(child, depth + 1)),
  ].join("\n");
};

/** The clicks of a flow, by the reads they start and end at. At least one
 * step is a click, since a recording with none has no package. */
function clicksOf({ steps }: Flow) {
  const clicks: { before: number; after: number; target: number }[] = [];
  steps.forEach(({ click }, index) => {
    const last = index === steps.length - 1 && clicks.length === 0;
    if (!click && !last) return;
    const { reach, target } = click ?? { reach: 0, target: 0 };
    clicks.push({
      before: Math.max(index - reach, clicks.at(-1)?.after ?? 0),
      after: index + 1,
      target,
    });
  });
  return clicks;
}

/** The selector Playwright's recorder writes for an element of a read, and
 * its ref there. */
function targetIn(read: string, which: number) {
  const elements = [
    ...read.matchAll(/- (\w+)(?: "([^"]*)")?.*? \[ref=(e\d+)\]/g),
  ];
  const [, role, name, ref] = elements[which % elements.length]!;
  return {
    selector: `internal:role=${role}${name ? `[name="${name}"i]` : ""}`,
    ref: pictureRef(ref!),
  };
}

/** The timeline's additions for a flow: a read after each step, and each
 * click once the read it ends at is in. */
function additionsOf(flow: Flow, reads: string[]): TimelineAddition[] {
  const clicks = clicksOf(flow);
  const additions: TimelineAddition[] = [
    visit,
    snapshot(snapshotId("snapshot_0"), 10, reads[0]!),
  ];
  flow.steps.forEach((_, index) => {
    additions.push(
      snapshot(
        snapshotId(`snapshot_${index + 1}`),
        10 * (index + 2),
        reads[index + 1]!
      )
    );
    for (const { before, after, target } of clicks.filter(
      (click) => click.after === index + 1
    )) {
      const { selector, ref } = targetIn(reads[before]!, target);
      additions.push({
        kind: "interaction",
        interaction: {
          page: pageId("page_1"),
          report: {
            type: "click",
            selector,
            target: { ref, tree: reads[before]! },
            values: {},
          },
          before: snapshotId(`snapshot_${before}`),
          after: snapshotId(`snapshot_${after}`),
          at: 10 * (before + 1) + 5,
        },
      });
    }
  });
  return additions;
}

async function record(flow: Flow) {
  const reads = readsOf(flow);
  const timeline = await timelineOf(additionsOf(flow, reads));
  const text = (await timeline.package(header))!;
  const entries = timeline.visits().flatMap((one) => one.entries);
  return {
    reads,
    text,
    told: entries.map((entry) => changesOf(entry) ?? null),
    unlisted: entries
      .filter((entry) => entry.changesNotListed)
      .map(({ id }) => id),
  };
}

// Each rule draws the same flows from the same seed, so a flow is recorded
// once for all of them.
const records = new Map<string, ReturnType<typeof record>>();
function recorded(flow: Flow) {
  const key = JSON.stringify(flow);
  if (!records.has(key)) records.set(key, record(flow));
  return records.get(key)!;
}

/** The elements of a read, without their refs or places: those of two reads
 * differ when an element appeared or went. Core marks no move, so a step
 * that only moved elements may have no Change Tree. */
const elementsOf = (read: string) =>
  read
    .split("\n")
    .map((line) => line.trim().replace(/ \[ref=e\d+\]:?$/, ""))
    .sort()
    .join("\n");

/** A `<removed>` row under an `<added>` one: an element the page before
 * held, inside one it did not hold. */
const removedUnderAdded = (changeTree: string) =>
  changeTree.split("\n").filter((line, index, lines) => {
    if (!line.includes("<removed>")) return false;
    const depth = line.search(/\S/);
    const parent = lines
      .slice(0, index)
      .findLast((above) => above.search(/\S/) < depth);
    return parent?.includes("<added>") ?? false;
  });

/** Each element a Change Tree marks, in its order: how, and its role and
 * name, such as `button "Save"`; none for one with neither. */
const marksIn = (changeTree: string) =>
  [
    ...changeTree.matchAll(
      /<(added|removed|changed)> \[ref=[^\]]+\](?: (\w+(?: "[^"]*")?))?/g
    ),
  ].map(([, kind, element]) => ({ kind: kind!, element }));

/** The marked elements with a name that are inside no other marked one: each
 * has a row of its own. */
const topmostNamed = (changeTree: string) =>
  changeTree.split("\n").flatMap((line, index, lines) => {
    const [mark] = marksIn(line);
    if (!mark?.element?.includes('"')) return [];
    let depth = line.search(/\S/);
    for (const above of lines.slice(0, index).reverse()) {
      const at = above.search(/\S/);
      if (at < 0 || at >= depth) continue;
      if (marksIn(above).length > 0) return [];
      depth = at;
    }
    return [`${mark.kind} ${mark.element}`];
  });

/** The element a row names, without what tells it from its look-alikes: a
 * named element around it (`region "Cart" › …`) or a count
 * (`… (1st of 2)`). */
const elementIn = (row: string) =>
  row
    .split(" › ")
    .at(-1)!
    .replace(/ \(\d+\w+ of \d+\)$/, "");

// Fixed, so CI and every local run try the same pages and a failure is the
// same failure everywhere. On the code before #1513, this seed finds the ref
// listed twice in one tree on run 116.
const settings = { seed: 2, numRuns: 1000 };

const holds = (rule: (flow: Flow) => Promise<void>) =>
  fc.assert(fc.asyncProperty(flow, rule), settings);

// The first rule records every flow: half a second alone, but 8 seconds on a
// CI machine that runs every package's tests at once.
const slow = { timeout: 60_000 };

describe("the timeline on random pages", slow, () => {
  it("names one element by one ref in every tree of the package", () =>
    holds(async (flow) => {
      expect(refsTwiceInOneTree((await recorded(flow)).text)).toEqual([]);
    }));

  it("works out a Change Tree for every step between two reads, and gives one to every click an element appeared or went with", () =>
    holds(async (flow) => {
      const { reads, text } = await recorded(flow);
      const changedClicks = clicksOf(flow).map(
        ({ before, after }) =>
          elementsOf(reads[before]!) !== elementsOf(reads[after]!)
      );
      const interactions = changeTreesOf(text).filter(
        (entry) => entry.kind === "interaction"
      );
      expect(interactions).toHaveLength(changedClicks.length);
      expect(
        interactions.flatMap(({ changeTree }, nth) =>
          changedClicks[nth] && changeTree === null ? [nth + 1] : []
        )
      ).toEqual([]);
    }));

  it("lists every row of a Change Tree, and a removed row only inside an element the page held before", () =>
    holds(async (flow) => {
      const { text, unlisted } = await recorded(flow);
      expect(unlisted).toEqual([]);
      expect(
        changeTreesOf(text).flatMap(({ changeTree }) =>
          changeTree ? removedUnderAdded(changeTree) : []
        )
      ).toEqual([]);
    }));

  // Rule F6 in lifecycle-model/Recorder.tla is the same of which entries the
  // two list; this is of what each entry changed.
  it("tells subscribers the changes the package writes: each row is an element its entry's Change Tree marks so, in its order, and none of the topmost named ones is left out", () =>
    holds(async (flow) => {
      const { text, told } = await recorded(flow);
      const trees = changeTreesOf(text);
      expect(told).toHaveLength(trees.length);
      trees.forEach(({ changeTree }, nth) => {
        const rows = told[nth]!;
        if (changeTree === null) return expect(rows).toBeNull();
        const named = rows!.map(
          ({ kind, element }) => `${kind} ${elementIn(element)}`
        );
        for (const topmost of topmostNamed(changeTree)) {
          const at = named.indexOf(topmost);
          expect(at, `no row for ${topmost} in\n${changeTree}`).not.toBe(-1);
          named.splice(at, 1);
        }
        const marks = marksIn(changeTree);
        expect(new Set(rows!.map(({ kind }) => kind))).toContain(
          marks[0]!.kind
        );
        for (const { kind, element } of rows!) {
          const named = elementIn(element);
          const at = marks.findIndex(
            (mark) =>
              mark.kind === kind &&
              // One with no role and no name is named by what is near it.
              (mark.element === named || mark.element === undefined)
          );
          expect(at, `${kind} ${element} in\n${changeTree}`).not.toBe(-1);
          marks.splice(0, at + 1);
        }
      });
    }));

  it("works out every step without a fallback", () =>
    holds(async (flow) => {
      expect((await recorded(flow)).text).not.toContain("incomplete:");
    }));
});
