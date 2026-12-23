import type { MonotonicClock } from "./MonotonicClock";
import type { PageActivitySource } from "./PageActivitySource";

export const SETTLED_PAGE_QUIET_MS = 250;
export const SETTLED_PAGE_DEADLINE_MS = 2_000;

/**
 * Resolves once `activity` has been quiet for `quietMs` (`reason: "quiet"`,
 * `stable: true`), when `deadlineMs` passes first (`"deadline"`), or when
 * `signal` aborts (`"aborted"`). Both of the latter report `stable: false`.
 * `settledAfterMs` is how long the wait took on `clock`. An abort
 * unsubscribes from `activity` and clears the timers at once.
 *
 * Core owns the quiet window, the deadline and what stable means, so that a
 * Settled Page means the same in every context; each context supplies only
 * a raw "something happened" signal and how much longer what it has under
 * way takes. It waits on those rather than polling captures: a capture runs
 * on the browser's main thread and costs more as the page grows, and polling
 * a real page kept that thread busy when measured. Work that starts after the
 * quiet window has ended is not seen.
 *
 * What `activity` says is under way counts as activity until it ends, unless
 * that is at or after the deadline: waiting could not show its end, and an
 * endless spinner or a message's five-second countdown would make every
 * action take the whole deadline. While `activity` says the page is waiting
 * for something with no known end, the page is not quiet.
 */
export function waitForSettled(options: {
  activity: PageActivitySource;
  clock: MonotonicClock;
  quietMs: number;
  deadlineMs: number;
  signal?: AbortSignal;
}): Promise<{
  stable: boolean;
  reason: "quiet" | "deadline" | "aborted";
  settledAfterMs: number;
}> {
  const { activity, clock, quietMs, deadlineMs, signal } = options;
  const startedAt = clock.now();

  return new Promise((resolve) => {
    /** In the future while something is under way: when it ends. */
    let lastActivityAt: number = startedAt;
    let quietTimer: ReturnType<typeof setTimeout> | undefined;
    let finished = false;
    let unsubscribe = () => {};

    const onAbort = () => finish("aborted");

    const release = () => {
      try {
        unsubscribe();
      } finally {
        clearTimeout(quietTimer);
        clearTimeout(deadlineTimer);
        signal?.removeEventListener("abort", onAbort);
      }
    };

    const finish = (reason: "quiet" | "deadline" | "aborted") => {
      if (finished) return;
      finished = true;
      resolve({
        stable: reason === "quiet",
        reason,
        settledAfterMs: clock.now() - startedAt,
      });
      // After resolving, so an `unsubscribe` that throws cannot leave the wait pending.
      release();
    };

    const deadlineTimer = setTimeout(() => finish("deadline"), deadlineMs);

    if (signal?.aborted) {
      finish("aborted");
      return;
    }
    signal?.addEventListener("abort", onAbort);

    /** How much longer the page has something under way that ends before the deadline. */
    const longestUnderWay = () => {
      const untilDeadline = deadlineMs - (clock.now() - startedAt);
      return (activity.underWay?.() ?? [])
        .filter((left) => left < untilDeadline)
        .sort((a, b) => b - a)[0];
    };

    const untilQuiet = () => quietMs - (clock.now() - lastActivityAt);

    const scheduleQuietCheck = () => {
      if (finished) return;
      clearTimeout(quietTimer);
      if (untilQuiet() <= 0) {
        // The end of what it waits for is activity, which checks again.
        if (activity.waiting?.()) return;
        const left = longestUnderWay();
        if (left === undefined) {
          finish("quiet");
          return;
        }
        lastActivityAt = clock.now() + left;
      }
      // When it fires, activity may have moved the quiet window on: check again.
      quietTimer = setTimeout(scheduleQuietCheck, untilQuiet());
    };

    try {
      unsubscribe = activity.subscribe(() => {
        lastActivityAt = clock.now();
        scheduleQuietCheck();
      });
    } catch (error) {
      release();
      throw error;
    }
    // The wait may have finished while subscribing, before `unsubscribe` was set.
    if (finished) unsubscribe();
    else scheduleQuietCheck();
  });
}
