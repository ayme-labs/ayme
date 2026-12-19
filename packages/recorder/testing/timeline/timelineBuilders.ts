import type { TimelineEntry } from "../../src/contract";
import type {
  PageSnapshot,
  TimelineAddition,
} from "../../src/timeline/domain/recorded";
import {
  Timeline,
  type PackageHeader,
} from "../../src/timeline/domain/timeline";
import type { SnapshotId } from "../../src/timeline/domain/recorded";
import { pageId } from "../ids";

// Builders the timeline's tests share: a package header, the first Visit, a
// snapshot of its page, and a timeline replayed from additions. Test-only:
// only tests import this folder (docs/testing.md#test-only-code).

export const header: PackageHeader = {
  recordingId: "rec_20261112T145047604Z",
  createdAt: "2026-11-12T14:50:47.604Z",
  tracePath: null,
};

export const url = "http://shop.test/";

/** The recording's first Visit, of page_1 at `url`. */
export const visit: TimelineAddition = {
  kind: "visit",
  page: pageId("page_1"),
  url,
  cause: "initial",
};

/** A snapshot of page_1, taken at `at`. */
export const snapshot = (
  id: SnapshotId,
  at: number,
  tree: string,
  /** The address the page was at as it was read. */
  address = url
): { kind: "snapshot"; snapshot: PageSnapshot } => ({
  kind: "snapshot",
  snapshot: { id, page: pageId("page_1"), url: address, at, tree },
});

/** A timeline that was given these additions, in order. */
export async function timelineOf(additions: readonly TimelineAddition[]) {
  const timeline = new Timeline();
  for (const addition of additions) await timeline.add(addition);
  return timeline;
}

/** A tree of these elements under one generic root. */
export const page = (...elements: string[]) =>
  [`- generic [ref=e1]:`, ...elements.map((line) => `  ${line}`)].join("\n");

/**
 * Each entry of a package's text, in order across its Visits: the parts its
 * `incomplete` lists, as the package writes them, such as "[changeTree]";
 * null when it has none.
 */
export function incompleteListsOf(text: string): (string | null)[] {
  return text
    .split("traceActionPoints:")[0]!
    .split("\n      - kind: ")
    .slice(1)
    .map((entry) => /\n {8}incomplete: (.*)/.exec(entry)?.[1] ?? null);
}

/**
 * Each entry of a package's text, in order across its Visits: its kind, and
 * its Change Tree as the compact text the package writes, without the
 * package's indent; null when it has none, and "[]" when it is empty.
 */
export function changeTreesOf(
  text: string
): { kind: string; changeTree: string | null }[] {
  return text
    .split("traceActionPoints:")[0]!
    .split("\n      - kind: ")
    .slice(1)
    .map((entry) => {
      const [, tree] = entry.split("\n        changeTree:");
      return {
        kind: entry.split("\n", 1)[0]!,
        changeTree:
          tree === undefined
            ? null
            : tree.startsWith(" []")
              ? "[]"
              : tree
                  .split("\n")
                  .filter((line) => line.startsWith("          "))
                  .map((line) => line.slice(10))
                  .join("\n"),
      };
    });
}

/**
 * The refs that appear more than once in one tree of a package: in a
 * Visit's first tree, or in one Change Tree. A tree starts at its key and
 * holds the lines below it that stand further in.
 */
export function refsTwiceInOneTree(text: string): string[] {
  const twice: string[] = [];
  const lines = text.split("\n");
  lines.forEach((line, start) => {
    const key = /^(\s*)(baselineTree|changeTree):$/.exec(line);
    if (!key) return;
    const seen = new Set<string>();
    for (const below of lines.slice(start + 1)) {
      if (below.search(/\S/) <= key[1]!.length) break;
      for (const [, ref] of below.matchAll(/\[ref=([^\]]+)\]/g)) {
        if (seen.has(ref!))
          twice.push(`${ref} in the ${key[2]} at line ${start + 1}`);
        seen.add(ref!);
      }
    }
  });
  return twice;
}

/** What an entry changed, as subscribers are told it; undefined for a
 * Recording Gap, which changes nothing. */
export const changesOf = (entry: TimelineEntry | undefined) =>
  entry && entry.kind !== "gap" ? entry.changes : undefined;
