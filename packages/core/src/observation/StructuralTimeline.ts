import type { MonotonicTimeMs } from "../capture/MonotonicTimeMs";
import type { StructuralTreeEvidence } from "../capture/StructuralTreeEvidence";
import type { PageId } from "../capture/PageId";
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
  entries: ReadonlyArray<StructuralNavigationEntry>,
  fromIndex: number
): number {
  const pageId = entries[fromIndex]?.pageId;
  for (let index = fromIndex + 1; index < entries.length; index += 1) {
    const entry = entries[index]!;
    if (entry.startedVisitId !== undefined && entry.pageId === pageId)
      return index;
  }
  return entries.length;
}

function collectVisitUrls(
  entries: ReadonlyArray<StructuralNavigationEntry>,
  openingIndex: number
): string[] {
  const opening = entries[openingIndex];
  if (!opening) throw new Error("Expected a visit-opening navigation entry.");
  const urls = [opening.toUrl];
  const endIndex = nextVisitBoundaryIndex(entries, openingIndex);
  for (let index = openingIndex + 1; index < endIndex; index += 1) {
    const entry = entries[index]!;
    if (entry.startedVisitId !== undefined || entry.pageId !== opening.pageId)
      continue;
    if (!urls.includes(entry.toUrl)) urls.push(entry.toUrl);
  }
  return urls;
}

function deriveVisitsFromEntries(
  entries: ReadonlyArray<StructuralNavigationEntry>
): StructuralVisitSnapshot[] {
  const visits: StructuralVisitSnapshot[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    if (entry.startedVisitId === undefined) continue;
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
  readonly pageId: PageId;
  /**
   * Lazy handle to the observation's structural tree, resolved only when the identity ledger or
   * `readChange` reads the observation.
   */
  readonly tree: StructuralTreeEvidence;
};

/**
 * A session-wide store of navigations, visit starts among them, kept in the order they were
 * recorded. Observations go to the identity ledger only.
 */
export class StructuralTimeline {
  private readonly _entries: StructuralNavigationEntry[] = [];

  visits(): ReadonlyArray<StructuralVisitSnapshot> {
    return deriveVisitsFromEntries(this._entries);
  }

  latestNavigationUrlForPage(pageId: PageId): string | null {
    let latest: string | null = null;
    for (const entry of this._entries) {
      if (entry.pageId !== pageId) continue;
      latest = entry.toUrl;
    }
    return latest;
  }

  recordNavigation<T extends StructuralNavigationEntry>(entry: T): T {
    this._entries.push(entry);
    return entry;
  }
}
