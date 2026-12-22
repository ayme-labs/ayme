// Stryker disable all
// The document's navigation watcher, one per document, armed when its module
// is installed: the navigations that stay in the document, which count as a
// change to the page since a presence predicate may read the URL, and the
// start of a full load, which the actions in flight tell their host of.

/**
 * Calls `onNavigate` after every same-document navigation of `view`'s
 * document: through the Navigation API where the browser has one, otherwise
 * through `popstate`, `hashchange` (a fragment navigation such as assigning
 * `location.hash`) and wrapped `history.pushState` / `replaceState`, which
 * fire no event.
 */
export function watchSameDocumentNavigations(
  view: Window,
  onNavigate: () => void
): void {
  const navigation = (
    view as Window & {
      navigation?: Pick<EventTarget, "addEventListener">;
    }
  ).navigation;
  if (navigation) {
    navigation.addEventListener("currententrychange", onNavigate);
    return;
  }
  view.addEventListener("popstate", onNavigate);
  view.addEventListener("hashchange", onNavigate);
  const history = view.history;
  for (const method of ["pushState", "replaceState"] as const) {
    const original = history[method];
    history[method] = function (this: History, ...args) {
      original.apply(this, args);
      onNavigate();
    };
  }
}

/**
 * Calls `onLoad` with the destination URL each time a navigation of `view`
 * starts a full load of another document; whether a document then commits,
 * or none does, as for a download, a 204 or a `mailto:` link, only a host
 * that outlives this document sees. A navigation that stays in the
 * document does not: a fragment change, a same-document traversal, or one a
 * listener intercepted, such as a router. Nor does one a listener cancelled,
 * one aborted before it loads, by a precommit handler that rejected or by a
 * navigation after it, or a download. Without the Navigation API no full
 * load is told.
 *
 * Whether a listener intercepted it is known only after every listener ran:
 * then an intercepted navigation is in transition, or has committed its entry
 * already, while a full load leaves the entry as it was until the new
 * document commits. A navigation started from script is dispatched on that
 * script's stack, so a microtask reads the outcome as soon as dispatch has
 * ended. One a person's click starts, or a trusted click from Playwright, is
 * dispatched from the browser, which runs microtasks between listeners: the
 * read waits a task for the listeners after this one. Should the destination
 * commit first, the read never runs, and a Node Host hears of the load as the
 * old document's context goes. A cross-document traversal cannot be
 * intercepted, so for one the listeners' order does not matter.
 */
export function watchFullLoads(
  view: Window,
  onLoad: (url: string) => void
): void {
  const navigation = view.navigation;
  if (!navigation) return;
  navigation.addEventListener("navigate", (event) => {
    if (event.destination.sameDocument || event.downloadRequest !== null)
      return;
    const entry = navigation.currentEntry;
    const stays = () =>
      navigation.transition !== null ||
      navigation.currentEntry !== entry ||
      event.signal.aborted;
    const read = () => {
      if (!stays() && !event.defaultPrevented) onLoad(event.destination.url);
    };
    queueMicrotask(() => {
      // Dispatch is still on: the listeners after this one have not run.
      if (event.eventPhase !== Event.NONE) setTimeout(read);
      else read();
    });
  });
}
