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

/** The latest URL of each page of a session, which decides whether the next one starts a Visit. */
export class StructuralTimeline {
  private readonly _latestUrls = new Map<PageId, string>();

  latestNavigationUrlForPage(pageId: PageId): string | null {
    return this._latestUrls.get(pageId) ?? null;
  }

  recordNavigation(entry: StructuralNavigationEntry): void {
    this._latestUrls.set(entry.pageId, entry.toUrl);
  }
}
