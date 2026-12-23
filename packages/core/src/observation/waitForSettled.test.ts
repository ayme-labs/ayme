import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MonotonicTimeMsSchema } from "../capture/MonotonicTimeMs";
import type { PageActivitySource } from "./PageActivitySource";
import { waitForSettled } from "./waitForSettled";

describe("waitForSettled", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves stable true once no activity was reported for quietMs from the call", async () => {
    const { clock, activity, advance } = createHarness();
    const result = waitForSettled({
      activity,
      clock,
      quietMs: 250,
      deadlineMs: 2_000,
    });

    await advance(250);
    await expect(result).resolves.toEqual({
      stable: true,
      reason: "quiet",
      settledAfterMs: 250,
    });
  });

  it("restarts the quiet window when activity is reported", async () => {
    const { clock, activity, emit, advance } = createHarness();
    const result = waitForSettled({
      activity,
      clock,
      quietMs: 250,
      deadlineMs: 2_000,
    });

    await advance(200);
    emit();
    await advance(200);
    await advance(49);
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    await advance(1);
    await expect(result).resolves.toEqual({
      stable: true,
      reason: "quiet",
      settledAfterMs: 450,
    });
  });

  it("resolves stable false when the deadline passes first", async () => {
    const { clock, activity, emit, advance } = createHarness();
    const result = waitForSettled({
      activity,
      clock,
      quietMs: 250,
      deadlineMs: 2_000,
    });

    for (let at = 0; at < 1_900; at += 100) {
      await advance(100);
      emit();
    }
    await advance(100);
    await expect(result).resolves.toEqual({
      stable: false,
      reason: "deadline",
      settledAfterMs: 2_000,
    });
  });

  describe("with something under way", () => {
    /** Waits on a page with work that ends at `ends`, in milliseconds from the call. */
    const waitingOn = (...ends: number[]) => {
      const startAt = 1_000;
      const harness = createHarness(startAt);
      const result = waitForSettled({
        activity: {
          ...harness.activity,
          underWay: () =>
            ends
              .map((end) => startAt + end - harness.now())
              .filter((left) => left > 0),
        },
        clock: harness.clock,
        quietMs: 250,
        deadlineMs: 2_000,
      });
      return { ...harness, ends, result };
    };

    it.each([
      ["waits until it ended and the page was quiet after it", [400], 650],
      ["waits for the last of several to end", [400, 600, 500], 850],
      ["waits for nothing that has no end", [Infinity], 250],
      ["waits for nothing that ends at the deadline or later", [2_000], 250],
      ["waits for what ends in time beside what does not", [5_000, 400], 650],
    ])("%s", async (_what, ends, settledAfterMs) => {
      const { result, advance } = waitingOn(...ends);

      await advance(250);
      for (let at = 250; at < settledAfterMs; at += 50) await advance(50);

      expect(vi.getTimerCount()).toBe(0);
      await expect(result).resolves.toEqual({
        stable: true,
        reason: "quiet",
        settledAfterMs,
      });
    });

    it("resolves stable false at the deadline when the quiet after it does not fit", async () => {
      const { result, advance } = waitingOn(1_900);

      for (let at = 0; at < 2_000; at += 50) await advance(50);

      await expect(result).resolves.toEqual({
        stable: false,
        reason: "deadline",
        settledAfterMs: 2_000,
      });
    });

    it("resolves stable false at the deadline when something new is always under way", async () => {
      const { activity, clock, advance } = createHarness();
      const result = waitForSettled({
        activity: { ...activity, underWay: () => [10] },
        clock,
        quietMs: 250,
        deadlineMs: 2_000,
      });

      for (let at = 0; at < 2_000; at += 10) await advance(10);

      expect(vi.getTimerCount()).toBe(0);
      await expect(result).resolves.toEqual({
        stable: false,
        reason: "deadline",
        settledAfterMs: 2_000,
      });
    });

    it("restarts the quiet window from activity that comes before the end it was told of", async () => {
      const { result, ends, emit, advance } = waitingOn(1_500);

      await advance(300);
      ends.length = 0;
      emit();
      await advance(250);

      await expect(result).resolves.toEqual({
        stable: true,
        reason: "quiet",
        settledAfterMs: 550,
      });
    });
  });

  describe("with a page that is waiting", () => {
    const waitingPage = () => {
      const harness = createHarness();
      const page = { waiting: true };
      const result = waitForSettled({
        activity: { ...harness.activity, waiting: () => page.waiting },
        clock: harness.clock,
        quietMs: 250,
        deadlineMs: 2_000,
      });
      return { ...harness, page, result };
    };

    it("settles once the page was quiet after what it waited for ended", async () => {
      const { page, result, emit, advance } = waitingPage();

      await advance(250);
      await advance(450);
      page.waiting = false;
      emit();
      await advance(249);
      expect(vi.getTimerCount()).toBeGreaterThan(0);
      await advance(1);

      await expect(result).resolves.toEqual({
        stable: true,
        reason: "quiet",
        settledAfterMs: 950,
      });
    });

    it("resolves stable false when the deadline passes while it waits", async () => {
      const { result, advance } = waitingPage();

      await advance(250);
      await advance(1_750);

      await expect(result).resolves.toEqual({
        stable: false,
        reason: "deadline",
        settledAfterMs: 2_000,
      });
    });
  });

  it("subscribes on call and unsubscribes when it resolves", async () => {
    const subscribe = vi.fn<(onActivity: () => void) => () => void>();
    const unsubscribe = vi.fn();
    subscribe.mockReturnValue(unsubscribe);
    const activity: PageActivitySource = { subscribe };
    let now = 0;
    const clock = { now: () => MonotonicTimeMsSchema.parse(now) };
    const result = waitForSettled({
      activity,
      clock,
      quietMs: 250,
      deadlineMs: 2_000,
    });

    expect(subscribe).toHaveBeenCalledOnce();
    expect(unsubscribe).not.toHaveBeenCalled();

    now = 250;
    await vi.advanceTimersByTimeAsync(250);
    await result;

    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("reschedules when the timer fires before the clock reaches quietMs", async () => {
    const listeners = new Set<() => void>();
    let now = 0;
    const clock = { now: () => MonotonicTimeMsSchema.parse(now) };
    const activity: PageActivitySource = {
      subscribe(onActivity) {
        listeners.add(onActivity);
        return () => listeners.delete(onActivity);
      },
    };

    const result = waitForSettled({
      activity,
      clock,
      quietMs: 250,
      deadlineMs: 2_000,
    });

    // Advance the timer by 250 ms but leave the clock short.
    now = 249;
    await vi.advanceTimersByTimeAsync(250);

    // The timer fired but clock.now() - lastActivityAt < quietMs.
    // Without the reschedule fix this would fall through and only the
    // deadline timer would remain, resolving { stable: false } at 2 s.
    now = 500;
    await vi.advanceTimersByTimeAsync(250);
    await expect(result).resolves.toEqual({
      stable: true,
      reason: "quiet",
      settledAfterMs: 500,
    });
  });

  it("re-arms the quiet check on activity, whatever the clock reads when the old timer fires", async () => {
    let now = 0;
    const listeners = new Set<() => void>();
    const clock = { now: () => MonotonicTimeMsSchema.parse(now) };
    const activity: PageActivitySource = {
      subscribe(onActivity) {
        listeners.add(onActivity);
        return () => listeners.delete(onActivity);
      },
    };
    const result = waitForSettled({
      activity,
      clock,
      quietMs: 250,
      deadlineMs: 475,
    });

    await vi.advanceTimersByTimeAsync(200);
    now = 200;
    for (const listener of listeners) listener();
    // The deadline timer and exactly one quiet timer.
    expect(vi.getTimerCount()).toBe(2);

    // The first quiet timer's time passes while the clock still reads 200.
    await vi.advanceTimersByTimeAsync(50);
    now = 450;
    await vi.advanceTimersByTimeAsync(200);

    await expect(result).resolves.toMatchObject({ reason: "quiet" });
  });

  it("resolves and clears every timer even when unsubscribing throws", async () => {
    const clock = { now: () => MonotonicTimeMsSchema.parse(0) };

    const result = waitForSettled({
      activity: {
        subscribe: () => () => {
          throw new Error("cannot unsubscribe");
        },
      },
      clock,
      quietMs: 0,
      deadlineMs: 2_000,
    });

    await expect(result).resolves.toMatchObject({ reason: "quiet" });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reports how long the wait took on the clock, not the clock's own time", async () => {
    const { clock, activity, advance } = createHarness(1_000);
    const result = waitForSettled({
      activity,
      clock,
      quietMs: 250,
      deadlineMs: 2_000,
    });

    await advance(250);
    await expect(result).resolves.toMatchObject({ settledAfterMs: 250 });
  });

  it("resolves quiet at once when quietMs is zero", async () => {
    const { clock, activity } = createHarness();

    const result = waitForSettled({
      activity,
      clock,
      quietMs: 0,
      deadlineMs: 2_000,
    });

    await expect(result).resolves.toEqual({
      stable: true,
      reason: "quiet",
      settledAfterMs: 0,
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("ignores activity an activity source reports after it resolved", async () => {
    let now = 0;
    let report = () => {};
    const clock = { now: () => MonotonicTimeMsSchema.parse(now) };
    const result = waitForSettled({
      activity: {
        subscribe(onActivity) {
          report = onActivity;
          return () => {};
        },
      },
      clock,
      quietMs: 250,
      deadlineMs: 2_000,
    });

    now = 250;
    await vi.advanceTimersByTimeAsync(250);
    await result;
    report();

    expect(vi.getTimerCount()).toBe(0);
  });

  describe("with an AbortSignal", () => {
    it("resolves aborted at once, unsubscribes and clears every timer", async () => {
      const { clock, activity, emit, advance, listenerCount } = createHarness();
      const controller = new AbortController();
      const result = waitForSettled({
        activity,
        clock,
        quietMs: 250,
        deadlineMs: 2_000,
        signal: controller.signal,
      });

      await advance(100);
      emit();
      await advance(50);
      controller.abort();

      await expect(result).resolves.toEqual({
        stable: false,
        reason: "aborted",
        settledAfterMs: 150,
      });
      expect(listenerCount()).toBe(0);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("resolves aborted without subscribing when the signal is already aborted", async () => {
      const subscribe = vi.fn<(onActivity: () => void) => () => void>();
      const clock = { now: () => MonotonicTimeMsSchema.parse(0) };

      const result = waitForSettled({
        activity: { subscribe },
        clock,
        quietMs: 250,
        deadlineMs: 2_000,
        signal: AbortSignal.abort(),
      });

      await expect(result).resolves.toEqual({
        stable: false,
        reason: "aborted",
        settledAfterMs: 0,
      });
      expect(subscribe).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("keeps the first outcome when the signal aborts after it resolved", async () => {
      const { clock, activity, advance } = createHarness();
      const controller = new AbortController();
      const result = waitForSettled({
        activity,
        clock,
        quietMs: 250,
        deadlineMs: 2_000,
        signal: controller.signal,
      });

      await advance(250);
      controller.abort();

      await expect(result).resolves.toMatchObject({ reason: "quiet" });
    });

    it("cleans up when the signal aborts while subscribing", async () => {
      const controller = new AbortController();
      const unsubscribe = vi.fn();
      const clock = { now: () => MonotonicTimeMsSchema.parse(0) };

      const result = waitForSettled({
        activity: {
          subscribe: () => {
            controller.abort();
            return unsubscribe;
          },
        },
        clock,
        quietMs: 250,
        deadlineMs: 2_000,
        signal: controller.signal,
      });

      await expect(result).resolves.toMatchObject({ reason: "aborted" });
      expect(unsubscribe).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("rejects with the subscription error and leaves no timer or listener behind", async () => {
      const signal = new AbortController().signal;
      const removeEventListener = vi.spyOn(signal, "removeEventListener");
      const failure = new Error("cannot subscribe");
      const clock = { now: () => MonotonicTimeMsSchema.parse(0) };

      const result = waitForSettled({
        activity: {
          subscribe: () => {
            throw failure;
          },
        },
        clock,
        quietMs: 250,
        deadlineMs: 2_000,
        signal,
      });

      await expect(result).rejects.toBe(failure);
      expect(vi.getTimerCount()).toBe(0);
      expect(removeEventListener).toHaveBeenCalledWith(
        "abort",
        expect.any(Function)
      );
    });

    it("keeps the first reason when unsubscribing aborts the signal", async () => {
      const controller = new AbortController();
      const unsubscribe = vi.fn(() => controller.abort());
      const clock = { now: () => MonotonicTimeMsSchema.parse(0) };

      const result = waitForSettled({
        activity: { subscribe: () => unsubscribe },
        clock,
        quietMs: 0,
        deadlineMs: 2_000,
        signal: controller.signal,
      });

      await expect(result).resolves.toMatchObject({ reason: "quiet" });
      expect(unsubscribe).toHaveBeenCalledOnce();
    });

    it("stops listening to the signal once it resolved", async () => {
      const { clock, activity, advance } = createHarness();
      const signal = new AbortController().signal;
      const removeEventListener = vi.spyOn(signal, "removeEventListener");
      const result = waitForSettled({
        activity,
        clock,
        quietMs: 250,
        deadlineMs: 2_000,
        signal,
      });

      await advance(250);
      await result;

      expect(removeEventListener).toHaveBeenCalledWith(
        "abort",
        expect.any(Function)
      );
    });
  });
});

function createHarness(startAt = 0) {
  let now = startAt;
  const listeners = new Set<() => void>();
  const clock = {
    now: () => MonotonicTimeMsSchema.parse(now),
  };
  const activity: PageActivitySource = {
    subscribe(onActivity) {
      listeners.add(onActivity);
      return () => listeners.delete(onActivity);
    },
  };
  const emit = () => {
    for (const listener of listeners) listener();
  };
  const advance = async (ms: number) => {
    now += ms;
    await vi.advanceTimersByTimeAsync(ms);
  };
  return {
    clock,
    activity,
    emit,
    advance,
    listenerCount: () => listeners.size,
    now: () => now,
  };
}
