import type { StructuralActionId } from "./StructuralAction";
import type { VisitId, VisitStartedCause } from "./Visit";
import {
  MonotonicTimeMsSchema,
  type MonotonicTimeMs,
} from "../capture/MonotonicTimeMs";
import type { PageId } from "../capture/PageId";
import { StructuralTree } from "../tree/StructuralTree";
import {
  StructuralTimeline,
  normalizeNavigationUrl,
  startsNewVisit,
  type StructuralVisitSnapshot,
  type StructuralActionCompletedEntry,
  type StructuralActionStartedEntry,
  type StructuralActionTimelineEvidence,
  type StructuralTreeEvidenceResolver,
  type StructuralNavigationEntry,
  type StructuralObservationEntry,
  type StructuralVisitOpeningNavigationEntry,
  type StructuralVisitTimelineEvidence,
} from "./StructuralTimeline";
import { VisitIdFactory } from "./VisitIdFactory";
import {
  StructuralIdentityLedger,
  type StructuralLifecycleMoment,
} from "./StructuralIdentityLedger";

export type { StructuralVisitSnapshot } from "./StructuralTimeline";

/**
 * A page's identity ledger and the observations it has not reconciled yet.
 * One per page across its same-document Visits, not one per Visit, so an
 * element seen before a same-document navigation is still known after it.
 * ayme's runtime keeps none: its in-page module holds each element it names.
 */
type PageIdentities = {
  readonly ledger: StructuralIdentityLedger;
  readonly pending: {
    entry: StructuralObservationEntry;
    moment: StructuralLifecycleMoment;
  }[];
  /** The observation the ledger last reconciled. */
  through: StructuralObservationEntry | null;
  drained: Promise<unknown>;
};

export type StructuralObservationSessionOptions = {
  clock: { now(): number };
};

export type NavigationSignal = {
  pageId: PageId;
  url: string;
  cause: VisitStartedCause;
};

export type NavigationRegistration =
  | { kind: "ignored" }
  | { kind: "navigation-recorded"; entry: StructuralNavigationEntry }
  | {
      kind: "visit-started";
      entry: StructuralVisitOpeningNavigationEntry;
      visit: StructuralVisitSnapshot;
    };

export type PreparedNavigation = {
  registration: NavigationRegistration;
  commit(): NavigationRegistration;
};

export class StructuralObservationSession {
  private readonly _visitIdSource = new VisitIdFactory();
  private readonly _clock: { now(): number };
  private _timeline: StructuralTimeline;
  private _identities = new Map<PageId, PageIdentities>();

  constructor(options: StructuralObservationSessionOptions) {
    this._clock = options.clock;
    this._timeline = new StructuralTimeline();
  }

  recordNavigation(signal: NavigationSignal): NavigationRegistration {
    return this.prepareNavigation(signal).commit();
  }

  prepareNavigation(signal: NavigationSignal): PreparedNavigation {
    const fromUrl = this._timeline.latestNavigationUrlForPage(signal.pageId);
    const url = signal.url;

    if (
      fromUrl !== null &&
      normalizeNavigationUrl(fromUrl) === normalizeNavigationUrl(url)
    ) {
      const registration = { kind: "ignored" } as const;
      return { registration, commit: () => registration };
    }

    const startedAt = this._monotonicNow();
    let committed = false;

    if (!startsNewVisit(fromUrl, url)) {
      const entry = {
        kind: "navigation",
        at: startedAt,
        pageId: signal.pageId,
        fromUrl,
        toUrl: url,
        cause: signal.cause,
      } as const;
      const registration = { kind: "navigation-recorded", entry } as const;
      return {
        registration,
        commit: () => {
          if (!committed) {
            this._timeline.recordNavigation(entry);
            committed = true;
          }
          return registration;
        },
      };
    }

    const visitId = this._visitIdSource.create();
    const entry: StructuralVisitOpeningNavigationEntry = {
      kind: "navigation",
      at: startedAt,
      pageId: signal.pageId,
      fromUrl,
      toUrl: url,
      cause: signal.cause,
      startedVisitId: visitId,
    };
    const visit: StructuralVisitSnapshot = {
      id: visitId,
      pageId: signal.pageId,
      urls: [url],
    };
    const registration = { kind: "visit-started", entry, visit } as const;
    return {
      registration,
      commit: () => {
        if (!committed) {
          this._timeline.recordNavigation(entry);
          committed = true;
        }
        return registration;
      },
    };
  }

  recordObservation(
    entry: StructuralObservationEntry
  ): StructuralObservationEntry {
    this._timeline.recordObservation(entry);
    this._pageIdentities(entry.pageId).pending.push({
      entry,
      moment: {
        visitId:
          entry.capturedForVisitId ??
          this._timeline.currentVisitIdForPage(entry.pageId),
        afterActionId:
          entry.relation !== "before" && entry.capturedForActionId
            ? entry.capturedForActionId
            : this._timeline.latestActionStartedForPage(
                entry.pageId,
                entry.at,
                entry.capturedForActionId
              ),
      },
    });
    return entry;
  }

  recordActionStarted(
    entry: StructuralActionStartedEntry
  ): StructuralActionStartedEntry {
    return this._timeline.recordActionStarted(entry);
  }

  /**
   * Read the page's identity ledger once every observation recorded so far is
   * reconciled into it, in recording order. Continuity runs through every
   * observation of the page, across its Visits; each appearance and
   * disappearance names its Visit and the action it followed.
   *
   * `read` runs in the same step as the last reconcile and receives the
   * observation the ledger now stands at, so a caller can pair the ledger's
   * current refs with that observation's own data. Reads are serialized.
   *
   * The ledger is its own reconciliation chain, run lazily here: one
   * reconcile per recorded observation, against the page's previous one. An
   * observation whose tree fails to resolve fails the read and stays pending,
   * so lineage is never skipped over. An observation whose tree the ledger
   * rejects fails the read and is dropped: retrying cannot change its tree,
   * and the ledger stays at the last observation it accepted.
   */
  async readIdentityLedger<T>(
    pageId: PageId,
    read: (
      ledger: StructuralIdentityLedger,
      through: StructuralObservationEntry | null
    ) => T
  ): Promise<T> {
    const page = this._pageIdentities(pageId);
    const result = page.drained
      .catch(() => {})
      .then(async () => {
        while (page.pending.length > 0) {
          const { entry, moment } = page.pending[0]!;
          const tree = await entry.tree.resolve();
          page.pending.shift();
          page.ledger.advance(tree, moment);
          page.through = entry;
        }
        return read(page.ledger, page.through);
      });
    page.drained = result;
    return result;
  }

  recordActionCompleted(
    entry: StructuralActionCompletedEntry
  ): StructuralActionCompletedEntry {
    return this._timeline.recordActionCompleted(entry);
  }

  /**
   * What changed on a page between two of its recorded observations: `from`'s
   * tree reconciled against `to`'s, so a node present in both keeps its
   * identity (`getBeforeNodeForAfterRef`) and the rest carries an added,
   * removed or updated status. Two refs name one node only when the page's
   * identity ledger says so, so a node removed and replaced by a look-alike in
   * between reads as removed and added, as ref resolution would have it. The
   * two trees are resolved and reconciled once; the ledger advances through
   * the observations recorded so far as `readIdentityLedger` does, one
   * reconcile per observation it has not seen, and an observation it cannot
   * take fails this reading too. The session remembers nothing about who
   * asked, so a host keeps its own notion of where each reader stands.
   */
  async readChange(
    pageId: PageId,
    from: StructuralObservationEntry,
    to: StructuralObservationEntry
  ): Promise<StructuralTree> {
    for (const entry of [from, to])
      if (entry.pageId !== pageId)
        throw new Error(
          `Observation of page ${String(entry.pageId)} is not an observation of page ${String(pageId)}.`
        );
    const [before, after] = await Promise.all([
      from.tree.resolve(),
      to.tree.resolve(),
    ]);
    return this.readIdentityLedger(pageId, (ledger) =>
      StructuralTree.reconcile(before, after, {
        sameIdentity: (beforeRef, afterRef) =>
          ledger.sameIdentity(beforeRef, afterRef),
      })
    );
  }

  currentVisitIdForPage(pageId: PageId): VisitId | null {
    return this._timeline.currentVisitIdForPage(pageId);
  }

  async getVisitEvidence(
    visitId: VisitId,
    resolveTree?: StructuralTreeEvidenceResolver
  ): Promise<StructuralVisitTimelineEvidence> {
    return this._timeline.getVisitEvidence(visitId, resolveTree);
  }

  async getActionEvidence(
    actionId: StructuralActionId,
    resolveTree?: StructuralTreeEvidenceResolver
  ): Promise<StructuralActionTimelineEvidence> {
    return this._timeline.getActionEvidence(actionId, resolveTree);
  }

  actionCrossedVisitBoundary(actionId: StructuralActionId): boolean {
    return this._timeline.actionCrossedVisitBoundary(actionId);
  }

  actionOwningVisitId(actionId: StructuralActionId): VisitId {
    return this._timeline.actionOwningVisitId(actionId);
  }

  actionOwningVisitHasEnded(actionId: StructuralActionId): boolean {
    return this._timeline.actionOwningVisitHasEnded(actionId);
  }

  getNavigationSignalForAction(
    actionId: StructuralActionId
  ): { toUrl: string } | null {
    return this._timeline.getNavigationSignalForAction(actionId);
  }

  getVisits(): StructuralVisitSnapshot[] {
    return [...this._timeline.visits()];
  }

  reset(): void {
    this._timeline = new StructuralTimeline();
    this._visitIdSource.reset();
    this._identities = new Map();
  }

  private _pageIdentities(pageId: PageId): PageIdentities {
    let page = this._identities.get(pageId);
    if (!page) {
      page = {
        ledger: new StructuralIdentityLedger(),
        pending: [],
        through: null,
        drained: Promise.resolve(),
      };
      this._identities.set(pageId, page);
    }
    return page;
  }

  private _monotonicNow(): MonotonicTimeMs {
    return MonotonicTimeMsSchema.parse(this._clock.now());
  }
}
