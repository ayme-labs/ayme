import type { AymeRuns, Run } from "@ayme-dev/ayme";

/**
 * While a Run is running, the Inspector's panel takes no pointer events, so a
 * Run's click reaches the app under the floating panel, as on a phone, where
 * the panel covers the app. The Run log says a Run is running before its
 * first action and that it ended, failed or not, at once. The panel's own
 * styles keep `pointer-events` out of the page's reach, so the page makes its
 * host `inert`, which hit testing passes through. Returns what stops it and
 * gives the panel its clicks back.
 */
export function letRunsThroughInspector(runs: AymeRuns) {
  const inert = (on: boolean) =>
    document
      .querySelector("[data-ayme-inspector-host]")
      ?.toggleAttribute("inert", on);
  const follow = (list: readonly Run[]) =>
    inert(list.some(({ status }) => status === "running"));
  follow(runs.list());
  const stop = runs.subscribe(follow);
  return () => {
    stop();
    inert(false);
  };
}
