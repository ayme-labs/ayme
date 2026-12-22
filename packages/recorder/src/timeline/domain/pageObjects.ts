// SPIKE (recorder Page Objects): the project's Page Objects beside a
// recording. A Session reads them (ADR-0069), so the Recorder asks one, once
// beside each of its own reads of the page, and never waits for the answer:
// a read is kept when it arrives, and dropped when the person did something
// on the page while it was under way, since it may show the page before or
// after that. Nothing here is on the path of a click.

import type {
  AriaRef,
  StructuralTree,
} from "@ayme-dev/core/structural-observation";
import type { PageId, SnapshotId } from "./recorded";

/** Who holds each element of a page, as a Session lists them in the page's
 * order: its role, its name, and the index in `owners` of the Page Object
 * member or Page Object Root that holds it; -1 when none does. */
export type PageObjectTargets = {
  readonly owners: readonly string[];
  readonly nodes: readonly (readonly [string, string, number])[];
};

/** An element by what both a Recorder's read and a Session's read say of
 * it: its role, its name, and its place among the `of` elements with that
 * role and name, in the page's order. The two give it different refs
 * (#1517), so this is all they share. */
export type TargetPlace = {
  readonly role: string;
  readonly name: string;
  readonly index: number;
  readonly of: number;
};

/** A step's target that no Page Object member or Page Object Root holds. */
export const OUTSIDE_PAGE_OBJECTS = "outside every Page Object";

/** Where the element `ref` names is in `tree`; undefined when it is not there. */
export function targetPlace(
  tree: StructuralTree,
  ref: AriaRef | undefined
): TargetPlace | undefined {
  const target = ref && tree.getNode(ref);
  if (!target) return undefined;
  let of = 0;
  let index = -1;
  tree.walk((node) => {
    if (node.role !== target.role || node.name !== target.name) return;
    if (node.ref === target.ref) index = of;
    of += 1;
  });
  return index < 0
    ? undefined
    : { role: target.role, name: target.name, index, of };
}

/**
 * Who holds the element at `place`, in the words of `targets`' owners, or
 * `OUTSIDE_PAGE_OBJECTS`. Null when the Session's read lists another number
 * of elements with that role and name than the Recorder's: the two reads do
 * not show the same page, so the place may be another element's.
 */
export function pageObjectTargetAt(
  targets: PageObjectTargets,
  place: TargetPlace
): string | null {
  const same = targets.nodes.filter(
    ([role, name]) => role === place.role && name === place.name
  );
  if (same.length !== place.of) return null;
  const owner = same[place.index]![2];
  return owner < 0 ? OUTSIDE_PAGE_OBJECTS : (targets.owners[owner] ?? null);
}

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
  /** Who holds each element of the page. Absent from a Session too old to
   * say. */
  readonly targets?: PageObjectTargets;
  /** How long each part of the read took: the spike's measurements. */
  readonly phases?: Readonly<Record<string, number>>;
};

/** A Session's answer that the page has more Page Objects than it reads
 * beside a recording. */
export const TOO_MANY = "tooMany";

/** Whoever reads a page's Page Objects for the Recorder: a Session. */
export type PageObjectsReader = {
  /** The Page Objects of the page that shows `url` now; null when there is
   * nobody to read them, or the read failed or ran out of time. */
  readonly read: (
    url: string
  ) => Promise<PageObjectsRead | typeof TOO_MANY | null>;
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
  readonly outcome:
    "kept" | "overtaken" | "none" | "skipped" | "gaveUp" | typeof TOO_MANY;
  readonly phases?: Readonly<Record<string, number>>;
};

// A read that takes longer than this cannot keep up with a person's steps:
// the page has too many Page Objects for a Session to read beside a
// recording. The log then asks for no more, so a slow page is loaded by one
// read at most, never by one per step.
export const SLOW_READ_MS = 2_000;

type Asked = {
  readonly snapshot: SnapshotId;
  readonly url: string;
  readonly state: { overtaken: boolean };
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
  /** One read at a time: a Session reads a page's Page Objects with many
   * small questions to the page, and two reads at once only slow both. */
  private flying = false;
  /** The newest read asked for while one was under way. */
  private queued: Asked | undefined;
  /** How long the read took that was too slow, once one was. */
  private slow: number | undefined;
  /** Whether a page was too large to ask about: its own reads go on being
   * checked, so a smaller page later in the recording is read. */
  private large = false;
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
    if (this.slow !== undefined) {
      this.timings.push({ snapshot, ms: 0, outcome: "gaveUp" });
      return;
    }
    const asked: Asked = { snapshot, url, state: { overtaken: false } };
    this.underWay.set(snapshot, asked.state);
    if (!this.flying) return this.start(asked);
    // Only the newest waits: an older one would show a page long gone.
    if (this.queued) this.drop(this.queued, "skipped");
    this.queued = asked;
  }

  private drop({ snapshot }: Asked, outcome: PageObjectsTiming["outcome"]) {
    this.underWay.delete(snapshot);
    this.timings.push({ snapshot, ms: 0, outcome });
  }

  private start({ snapshot, url, state }: Asked): void {
    this.flying = true;
    const started = this.now();
    void this.wait(
      this.reader
        .read(url)
        .then(
          (read) => read,
          () => null
        )
        .then((read) => {
          this.flying = false;
          this.underWay.delete(snapshot);
          const ms = this.now() - started;
          const outcome = !read
            ? "none"
            : read === TOO_MANY
              ? TOO_MANY
              : state.overtaken
                ? "overtaken"
                : "kept";
          const phases = typeof read === "object" ? read?.phases : undefined;
          this.timings.push({
            snapshot,
            ms,
            outcome,
            ...(phases ? { phases } : {}),
          });
          if (read && read !== TOO_MANY && outcome === "kept")
            this.kept.set(snapshot, read);
          if (ms > SLOW_READ_MS || read === TOO_MANY) this.slow = ms;
          const next = this.queued;
          this.queued = undefined;
          if (next && this.slow !== undefined) this.drop(next, "gaveUp");
          else if (next?.state.overtaken) this.drop(next, "overtaken");
          else if (next) this.start(next);
          this.news();
        })
    );
  }

  /** The Recorder's own read found the page too large to ask about. */
  tooLarge(): void {
    this.large = true;
  }

  /** How long the read took after which the log asked for no more, in
   * milliseconds; undefined while reads keep up. */
  tooSlow(): number | undefined {
    return this.slow ?? (this.large ? 0 : undefined);
  }

  /** The person's input reached a page, or the page went elsewhere: a read
   * under way may show the page on either side of that, so it is dropped. */
  overtake(): void {
    for (const state of this.underWay.values()) state.overtaken = true;
  }

  /** Each class's Page Object Actions, by class name, as the kept reads
   * listed them. */
  actions(): Readonly<Record<string, readonly string[]>> {
    const all: Record<string, readonly string[]> = {};
    for (const { actions } of this.kept.values()) Object.assign(all, actions);
    return all;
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
