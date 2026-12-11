import type { MonotonicTimeMs } from "../capture/MonotonicTimeMs";
import type { StructuralTreeEvidence } from "../capture/StructuralTreeEvidence";
import type { PageId } from "../capture/PageId";
import type { StructuralActionId } from "./StructuralAction";
import type { VisitId, VisitStartedCause } from "./Visit";

export type StructuralNavigationEntry = {
  readonly kind: "navigation";
  readonly at: MonotonicTimeMs;
  readonly pageId: PageId;
  readonly fromUrl: string | null;
  readonly toUrl: string;
  readonly cause: VisitStartedCause;
  readonly startedVisitId?: VisitId;
};

export type StructuralVisitOpeningNavigationEntry =
  StructuralNavigationEntry & {
    readonly startedVisitId: VisitId;
  };

export type StructuralVisitSnapshot = {
  id: VisitId;
  pageId: PageId;
  urls: string[];
};

function nextVisitBoundaryIndex(
  entries: ReadonlyArray<StructuralTimelineEntry>,
  fromIndex: number
): number {
  const pageId = entries[fromIndex]?.pageId;
  for (let index = fromIndex + 1; index < entries.length; index += 1) {
    const entry = entries[index]!;
    if (
      entry.kind === "navigation" &&
      entry.startedVisitId !== undefined &&
      entry.pageId === pageId
    )
      return index;
  }
  return entries.length;
}

function collectVisitUrls(
  entries: ReadonlyArray<StructuralTimelineEntry>,
  openingIndex: number
): string[] {
  const opening = entries[openingIndex];
  if (opening?.kind !== "navigation")
    throw new Error("Expected a visit-opening navigation entry.");
  const urls = [opening.toUrl];
  const endIndex = nextVisitBoundaryIndex(entries, openingIndex);
  for (let index = openingIndex + 1; index < endIndex; index += 1) {
    const entry = entries[index]!;
    if (
      entry.kind !== "navigation" ||
      entry.startedVisitId !== undefined ||
      entry.pageId !== opening.pageId
    )
      continue;
    if (!urls.includes(entry.toUrl)) urls.push(entry.toUrl);
  }
  return urls;
}

function deriveVisitsFromEntries(
  entries: ReadonlyArray<StructuralTimelineEntry>
): StructuralVisitSnapshot[] {
  const visits: StructuralVisitSnapshot[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    if (entry.kind !== "navigation" || entry.startedVisitId === undefined)
      continue;
    visits.push({
      id: entry.startedVisitId,
      pageId: entry.pageId,
      urls: collectVisitUrls(entries, index),
    });
  }
  return visits;
}

export function normalizeNavigationUrl(raw: string): string {
  try {
    return new URL(raw).href;
  } catch {
    return raw;
  }
}

function isSameOriginAndPath(fromUrl: string, toUrl: string): boolean {
  try {
    const previous = new URL(fromUrl);
    const next = new URL(toUrl);
    // Not `origin`: every opaque origin (`about:`, `data:`, `file:`) is "null".
    return (
      previous.protocol === next.protocol &&
      previous.host === next.host &&
      previous.pathname === next.pathname
    );
  } catch {
    return false;
  }
}

export function startsNewVisit(
  previousUrl: string | null,
  nextUrl: string
): boolean {
  if (previousUrl === null) return true;
  if (normalizeNavigationUrl(previousUrl) === normalizeNavigationUrl(nextUrl))
    return false;
  // A change to the query or the hash alone stays in the current visit.
  return !isSameOriginAndPath(previousUrl, nextUrl);
}

export type StructuralObservationEntry = {
  readonly kind: "observation";
  readonly at: MonotonicTimeMs;
  readonly pageId: PageId;
  /**
   * Lazy handle to the observation's structural tree. Selecting boundaries reads only metadata
   * (`at`, `capturedForActionId`); the concrete tree is resolved (replayed/parsed) only for the
   * observations actually chosen as evidence.
   */
  readonly tree: StructuralTreeEvidence;
  /**
   * Set when this observation was captured for a specific action. With no `relation`, or `"after"`,
   * it is the explicit post-action capture: the authoritative after-state for that action, which
   * polling observations (which leave this absent) cannot override merely by having an earlier
   * timestamp.
   */
  readonly capturedForActionId?: StructuralActionId;
  /**
   * How this observation relates to `capturedForActionId`: `"before"` when the host captured it right
   * before the action started, `"after"` (the default) when it is the action's post-action capture.
   * The timeline stores it and reads it as a boundary; what it means to the host is the host's business.
   */
  readonly relation?: "before" | "after";
  /**
   * Set when this observation is a visit's start capture. It belongs to that visit whatever its `at`,
   * and to no other visit's window: a capture whose read returns only after the page navigated again
   * still starts the visit it was taken for.
   */
  readonly capturedForVisitId?: VisitId;
};

export type StructuralActionStartedEntry = {
  readonly kind: "action-started";
  readonly at: MonotonicTimeMs;
  readonly pageId: PageId;
  readonly actionId: StructuralActionId;
};

export type StructuralActionCompletedEntry = {
  readonly kind: "action-completed";
  readonly at: MonotonicTimeMs;
  readonly pageId: PageId;
  readonly actionId: StructuralActionId;
};

export type StructuralTimelineEntry =
  | StructuralNavigationEntry
  | StructuralObservationEntry
  | StructuralActionStartedEntry
  | StructuralActionCompletedEntry;

/**
 * A session-wide, time-ordered structural event store. It records visit starts, structural
 * observations, and action start/completion signals as entries ordered by their monotonic `at`
 * timestamp (capture order is not event-time order: background polling and delayed action completion
 * can interleave, so entries are inserted in order rather than appended).
 *
 * Evidence resolution is pure and idempotent. Queries scope their observations to the owning visit's
 * window (from its visit-opening navigation entry up to the next one for the same page), so a navigating
 * action whose completion lands in a later visit is still attributed to its source visit and resolved
 * against that window's observations rather than leaking into the destination visit's tree.
 */
export class StructuralTimeline {
  private readonly _entries: StructuralTimelineEntry[] = [];

  visits(): ReadonlyArray<StructuralVisitSnapshot> {
    return deriveVisitsFromEntries(this._entries);
  }

  currentVisitIdForPage(pageId: PageId): VisitId | null {
    let current: VisitId | null = null;
    for (const entry of this._entries) {
      if (
        entry.kind !== "navigation" ||
        entry.startedVisitId === undefined ||
        entry.pageId !== pageId
      )
        continue;
      current = entry.startedVisitId;
    }
    return current;
  }

  /**
   * The action most recently started on the page, in timeline order, at or
   * before `at`; with `startedBefore`, the latest one started before that
   * action. Null before any.
   */
  latestActionStartedForPage(
    pageId: PageId,
    at: MonotonicTimeMs,
    startedBefore?: StructuralActionId
  ): StructuralActionId | null {
    let latest: StructuralActionId | null = null;
    for (const entry of this._entries) {
      if (entry.at > at) break;
      if (entry.kind !== "action-started" || entry.pageId !== pageId) continue;
      if (entry.actionId === startedBefore) break;
      latest = entry.actionId;
    }
    return latest;
  }

  latestNavigationUrlForPage(pageId: PageId): string | null {
    let latest: string | null = null;
    for (const entry of this._entries) {
      if (entry.kind !== "navigation" || entry.pageId !== pageId) continue;
      latest = entry.toUrl;
    }
    return latest;
  }

  recordNavigation<T extends StructuralNavigationEntry>(entry: T): T {
    this._insert(entry);
    return entry;
  }

  recordObservation(
    entry: StructuralObservationEntry
  ): StructuralObservationEntry {
    this._insert(entry);
    return entry;
  }

  recordActionStarted(
    entry: StructuralActionStartedEntry
  ): StructuralActionStartedEntry {
    this._insert(entry);
    return entry;
  }

  recordActionCompleted(
    entry: StructuralActionCompletedEntry
  ): StructuralActionCompletedEntry {
    this._insert(entry);
    return entry;
  }

  private _insert(entry: StructuralTimelineEntry): void {
    let index = this._entries.length;
    while (index > 0 && this._entries[index - 1]!.at > entry.at) index -= 1;
    this._entries.splice(index, 0, entry);
  }
}
