// SPIKE (recorder Page Objects): the project's Page Objects beside a
// recording. A Session reads them (ADR-0069), so the Recorder asks one, once
// beside each of its own reads of the page, and never waits for the answer:
// a read is kept when it arrives, and dropped when the person did something
// on the page while it was under way, since it may show the page before or
// after that. Nothing here is on the path of a click.

import type { PageId, SnapshotId } from "./recorded";

/** One read of a page's Page Object Tree, as a Session answered it. */
export type PageObjectsRead = {
  /** The Session's name for the read, which `changes` takes. */
  readonly id: string;
  /** The Session's id of the Tab, which `changes` takes. */
  readonly tab: string;
  /** The Page Object Tree, as `ayme page-objects` prints it. */
  readonly tree: string;
  /** Each class's Page Object Actions on the page, by class name. */
  readonly actions: Readonly<Record<string, readonly string[]>>;
};

/** Whoever reads a page's Page Objects for the Recorder: a Session. */
export type PageObjectsReader = {
  /** The Page Objects of the page that shows `url` now; null when there is
   * nobody to read them, or the read failed or ran out of time. */
  readonly read: (url: string) => Promise<PageObjectsRead | null>;
  /** How the tree changed between two reads of the Tab, in the notation of
   * a Page Object Tool's `changes`: "" for nothing, null when not known. */
  readonly changes: (
    tab: string,
    before: string,
    after: string
  ) => Promise<string | null>;
};

/** How long each part of a read took, for the spike's measurements. */
export type PageObjectsTiming = {
  readonly snapshot: SnapshotId;
  readonly ms: number;
  readonly outcome: "kept" | "overtaken" | "none";
};

const pairOf = (from: SnapshotId, to: SnapshotId) => `${from}>${to}`;

/** The reads of a recording, by the Recorder's own read each was taken
 * beside. */
export class PageObjectsLog {
  private readonly kept = new Map<SnapshotId, PageObjectsRead>();
  private readonly underWay = new Map<SnapshotId, { overtaken: boolean }>();
  private readonly compared = new Map<string, string | null>();
  private readonly comparing = new Set<string>();
  private readonly waits = new Set<Promise<unknown>>();
  private readonly listeners = new Set<() => void>();
  /** Each read's time, in the order they ended. */
  readonly timings: PageObjectsTiming[] = [];

  constructor(
    private readonly reader: PageObjectsReader,
    private readonly now: () => number = () => performance.now()
  ) {}

  /** Calls `listener` whenever a read or a comparison arrived. */
  onNews(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private news() {
    for (const listener of this.listeners) listener();
  }

  private wait<T>(work: Promise<T>): Promise<T> {
    this.waits.add(work);
    void work.finally(() => this.waits.delete(work)).catch(() => {});
    return work;
  }

  /** The Recorder starts its read `snapshot` of the page at `url`: the Page
   * Objects are read beside it. Returns at once. */
  reading(snapshot: SnapshotId, _page: PageId, url: string): void {
    const state = { overtaken: false };
    this.underWay.set(snapshot, state);
    const started = this.now();
    void this.wait(
      this.reader.read(url).then(
        (read) => read,
        () => null
      )
    ).then((read) => {
      this.underWay.delete(snapshot);
      const outcome = !read ? "none" : state.overtaken ? "overtaken" : "kept";
      this.timings.push({ snapshot, ms: this.now() - started, outcome });
      if (outcome !== "kept") return;
      this.kept.set(snapshot, read!);
      this.news();
    });
  }

  /** The person's input reached a page, or the page went elsewhere: a read
   * under way may show the page on either side of that, so it is dropped. */
  overtake(): void {
    for (const state of this.underWay.values()) state.overtaken = true;
  }

  /** Whether any read was kept: without one, a recording says nothing of
   * Page Objects. */
  any(): boolean {
    return this.kept.size > 0;
  }

  /** The read kept beside the Recorder's read `snapshot`. */
  at(snapshot: SnapshotId): PageObjectsRead | undefined {
    return this.kept.get(snapshot);
  }

  /**
   * How the Page Objects changed between the reads kept beside `from` and
   * `to`: "" for nothing, null when it is not known, and undefined while
   * the Session is still asked, which this starts.
   */
  changes(from: SnapshotId, to: SnapshotId): string | null | undefined {
    const [before, after] = [this.kept.get(from), this.kept.get(to)];
    if (!before || !after) return null;
    if (before.id === after.id) return "";
    const pair = pairOf(from, to);
    if (this.compared.has(pair)) return this.compared.get(pair)!;
    if (!this.comparing.has(pair)) {
      this.comparing.add(pair);
      void this.wait(
        this.reader.changes(after.tab, before.id, after.id).then(
          (changes) => changes,
          () => null
        )
      ).then((changes) => {
        this.comparing.delete(pair);
        this.compared.set(pair, changes);
        this.news();
      });
    }
    return undefined;
  }

  /** Whether the read beside `snapshot` is still under way. */
  pending(snapshot: SnapshotId): boolean {
    return this.underWay.has(snapshot);
  }

  /** Whether a read or a comparison is under way. */
  busy(): boolean {
    return this.waits.size > 0;
  }

  /** Forgets every read, as Clear starts a recording afresh: one under way
   * is dropped when it arrives. */
  clear(): void {
    this.overtake();
    this.kept.clear();
    this.compared.clear();
  }

  /** Resolves once nothing is under way: no read and no comparison. */
  async settled(): Promise<void> {
    while (this.waits.size > 0) await Promise.allSettled([...this.waits]);
  }
}

// A collection's Page Objects past this many are counted, not listed: a
// list of thousands of rows would bury the rest of the package.
const SHOWN_ITEMS = 5;

/**
 * A Page Object Tree's text with each long run of a collection's items cut
 * after its first few, and the rest counted: the tree at a Visit's start
 * says which Page Objects there are, and each step's changes show the ones
 * that matter in full.
 */
export function shortTree(tree: string): string {
  const lines = tree.split("\n");
  const indentOf = (line: string) => line.length - line.trimStart().length;
  const out: string[] = [];
  for (let at = 0; at < lines.length;) {
    const line = lines[at]!;
    if (!line.trimStart().startsWith("- ")) {
      out.push(line);
      at += 1;
      continue;
    }
    // A run of items at one indent, each with the deeper lines under it.
    const indent = indentOf(line);
    const items: string[][] = [];
    while (
      at < lines.length &&
      indentOf(lines[at]!) === indent &&
      lines[at]!.trimStart().startsWith("- ")
    ) {
      const item = [lines[at++]!];
      while (at < lines.length && indentOf(lines[at]!) > indent)
        item.push(lines[at++]!);
      items.push(item);
    }
    out.push(...items.slice(0, SHOWN_ITEMS).flat());
    if (items.length > SHOWN_ITEMS)
      out.push(
        `${" ".repeat(indent)}- (${items.length - SHOWN_ITEMS} more not shown)`
      );
  }
  return out.join("\n");
}
