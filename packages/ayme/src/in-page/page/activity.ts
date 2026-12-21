// Stryker disable all
// The document's activity watcher, one per document, armed when its module
// is installed: what a Settled Page waits out (core's `waitForSettled`). Its listeners hear
// of activity in batches, one call per batch of mutations the observer
// delivers, and never across documents: a new document arms its own.
import type { PageActivitySource } from "@ayme-dev/core/structural-observation";

import { isOverlayHost, onlyOwnMarks } from "../../shared";

/** The events that are activity besides mutations. */
const activityEvents = [
  "transitionrun",
  "transitionstart",
  "transitionend",
  "transitioncancel",
  "animationstart",
  "animationiteration",
  "animationend",
  "animationcancel",
  "scroll",
  "resize",
] as const;

/**
 * Watches `target` from now on: its DOM mutations, those inside its open
 * shadow roots included, and the transition, animation, scroll and resize
 * events of it and its window.
 */
export function watchActivity(target: Document): PageActivitySource {
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of [...listeners]) listener();
  };
  const observed = new WeakSet<Node>();
  const observer = new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes)
        if (node instanceof Element)
          for (const element of [node, ...node.querySelectorAll("*")])
            observeShadowRootOf(element);
    // A shadow root stays observed after its host leaves the document, and
    // ayme's and Playwright's own marks are no activity of the page either.
    const live = records.filter((record) => record.target.isConnected);
    if (live.length && !onlyOwnMarks(live)) notify();
  });
  const observe = (root: Document | ShadowRoot) => {
    observed.add(root);
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    for (const element of root.querySelectorAll("*"))
      observeShadowRootOf(element);
  };
  const observeShadowRootOf = (element: Element) => {
    // Playwright's overlay is open in its own tests, and no activity.
    if (element.shadowRoot && !isOverlayHost(element))
      observe(element.shadowRoot);
  };
  observe(target);
  // A shadow root attached to an element already observed comes with no
  // mutation to see, so the call itself tells of it.
  const prototype = target.defaultView?.Element.prototype;
  if (prototype) {
    const attachShadow = prototype.attachShadow;
    const attach: typeof attachShadow = function (this: Element, init) {
      const root = attachShadow.call(this, init);
      if (observed.has(this.getRootNode())) observeShadowRootOf(this);
      return root;
    };
    // An assignment would throw, and the install with it, on a page that
    // froze the prototype; `Reflect.set` leaves such a page without this.
    Reflect.set(prototype, "attachShadow", attach);
  }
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
  };
}
