// Stryker disable all
// Actions as the document's module runs them: the Settled Page wait, in the
// document, so a host pays no round trip while the page goes quiet. A full
// load that starts while an action is in flight ends it at once.
import {
  SETTLED_PAGE_DEADLINE_MS,
  SETTLED_PAGE_QUIET_MS,
  waitForSettled,
  type MonotonicClock,
  type MonotonicTimeMs,
  type PageActivitySource,
} from "@ayme-dev/core/structural-observation";

type HostKey = string;

/** A begun action: its number in the document. */
export type Begun = { action: number };

/**
 * How an action ended: the page settled, `stable` saying whether it went
 * quiet before the deadline, or a full load of `loading` started first.
 */
export type Settled = { stable: boolean } | { loading: string };

/** What the module tells the host of an action when a full load ends it. */
export type LoadStarted = { kind: "loading"; action: number; url: string };

type InFlight = {
  host: HostKey;
  loading?: string;
  /** Ends its Settled Page wait early. */
  stopWaiting?: () => void;
  /** Whether a request the action started is still unanswered, as its host says. */
  requestsOpen: boolean;
  /** Tells its Settled Page wait of activity, once it has one. */
  heard: () => void;
};

const clock: MonotonicClock = {
  now: () => performance.now() as MonotonicTimeMs,
};

/** The document's actions, waiting on `activity`. */
export function createActions({
  activity,
  tell,
}: {
  activity: PageActivitySource;
  tell(host: HostKey, message: LoadStarted): void;
}) {
  const actions = new Map<number, InFlight>();
  let lastAction = 0;

  return {
    /** Arms the full-load watch for an action of `host`. */
    begin(host: HostKey): Begun {
      const action = ++lastAction;
      actions.set(action, { host, requestsOpen: false, heard: () => {} });
      return { action };
    },

    /**
     * Waits for a Settled Page after `host`'s `action`, unless a full load
     * ends the action first.
     */
    async settle(host: HostKey, action: number): Promise<Settled> {
      const inFlight = actions.get(action);
      if (inFlight?.host !== host)
        throw new Error(`This host has no action ${action} in flight.`);
      try {
        if (inFlight.loading) return { loading: inFlight.loading };
        const waiting = new AbortController();
        inFlight.stopWaiting = () => waiting.abort();
        const { stable } = await waitForSettled({
          activity: {
            subscribe(onActivity) {
              inFlight.heard = onActivity;
              return activity.subscribe(onActivity);
            },
            underWay: () => activity.underWay?.() ?? [],
            waiting: () => inFlight.requestsOpen,
          },
          clock,
          quietMs: SETTLED_PAGE_QUIET_MS,
          deadlineMs: SETTLED_PAGE_DEADLINE_MS,
          signal: waiting.signal,
        });
        return inFlight.loading ? { loading: inFlight.loading } : { stable };
      } finally {
        actions.delete(action);
      }
    },

    /**
     * A request that `host`'s `action` started began or ended: whether any
     * is still unanswered. Either is activity, since a page renders what a
     * request brought after it came.
     */
    requests(host: HostKey, action: number, open: boolean): void {
      const inFlight = actions.get(action);
      if (inFlight?.host !== host) return;
      inFlight.requestsOpen = open;
      inFlight.heard();
    },

    /**
     * A full load of `url` started: each action in flight ends, and its host
     * hears of it at once.
     */
    loadStarted(url: string): void {
      for (const [action, inFlight] of actions) {
        if (inFlight.loading) continue;
        inFlight.loading = url;
        inFlight.stopWaiting?.();
        tell(inFlight.host, { kind: "loading", action, url });
      }
    },
  };
}
