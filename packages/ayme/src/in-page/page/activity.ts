// Stryker disable all
// The document's activity watcher, one per document, armed when its module
// is installed: what a Settled Page waits out (core's `waitForSettled`). Its listeners hear
// of activity in batches, one call per batch of mutations the observer
// delivers, and never across documents: a new document arms its own.
import type { PageActivitySource } from "@ayme-dev/core/structural-observation";

import { onlyOwnMarks } from "../../shared";

/**
 * The events that are activity besides mutations. `animationiteration` is
 * none: a spinner with a turn shorter than the quiet window would keep the
 * page from ever settling, and `timeLeft` covers an animation with an end.
 */
const activityEvents = [
  "transitionrun",
  "transitionstart",
  "transitionend",
  "transitioncancel",
  "animationstart",
  "animationend",
  "animationcancel",
  "scroll",
  "resize",
] as const;

/**
 * How much longer a running animation or transition takes, in milliseconds:
 * `Infinity` for an endless one, nothing for one that stands still. The
 * browser tells of its start and its end only, however long it is.
 */
function timeLeft(animation: Animation): number[] {
  const { playState, playbackRate, currentTime, effect } = animation;
  const end = effect?.getComputedTiming().endTime;
  // One a scroll drives has no time of its own, and the scroll is activity.
  if (
    playState !== "running" ||
    playbackRate === 0 ||
    typeof end !== "number" ||
    typeof currentTime !== "number"
  )
    return [];
  return [
    playbackRate < 0
      ? currentTime / -playbackRate
      : (end - currentTime) / playbackRate,
  ];
}

/**
 * Watches `target` from now on: its DOM mutations, and the transition,
 * animation, scroll and resize events of it and its window. The animations
 * and transitions that still run are under way.
 */
export function watchActivity(target: Document): PageActivitySource {
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  new MutationObserver((records) => {
    // ayme's and Playwright's own marks are no activity of the page.
    if (!onlyOwnMarks(records)) notify();
  }).observe(target, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  for (const type of activityEvents)
    for (const eventTarget of [target, target.defaultView])
      eventTarget?.addEventListener(type, notify, {
        capture: true,
        passive: true,
      });
  return {
    subscribe(listener) {
      const subscribed = () => listener();
      listeners.add(subscribed);
      return () => {
        listeners.delete(subscribed);
      };
    },
    underWay: () => target.getAnimations().flatMap(timeLeft),
  };
}
