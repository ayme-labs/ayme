// Stryker disable all
// Actions as the document's module runs them: the Settled Page wait, in the
// document, so a host pays no round trip while the page goes quiet. A full
// load that starts while an action is in flight is told to its host, which
// alone sees whether a new document commits.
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
 * quiet before the deadline, or, as its host reads it, a full load of
 * `loading` replaced the document first.
 */
export type Settled = { stable: boolean } | { loading: string };

/** What the module tells the host of an action when a full load starts. */
export type LoadStarted = { kind: "loading"; action: number; url: string };

type InFlight = {
  host: HostKey;
  /** Whether its host was told of a full load. */
  told?: boolean;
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
      actions.set(action, { host });
      return { action };
    },

    /**
     * Waits for a Settled Page after `host`'s `action`. A full load that
     * starts does not end the wait: it may end without a new document.
     */
    async settle(host: HostKey, action: number): Promise<Settled> {
      const inFlight = actions.get(action);
      if (inFlight?.host !== host)
        throw new Error(`This host has no action ${action} in flight.`);
      try {
        const { stable } = await waitForSettled({
          activity,
          clock,
          quietMs: SETTLED_PAGE_QUIET_MS,
          deadlineMs: SETTLED_PAGE_DEADLINE_MS,
        });
        return { stable };
      } finally {
        actions.delete(action);
      }
    },

    /** A full load of `url` started: the host of each action in flight hears of it at once. */
    loadStarted(url: string): void {
      for (const [action, inFlight] of actions) {
        if (inFlight.told) continue;
        inFlight.told = true;
        tell(inFlight.host, { kind: "loading", action, url });
      }
    },
  };
}
