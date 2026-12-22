/**
 * The mark of an excluded subtree: an element that carries it, and everything
 * under it, is no part of the page ayme reads and acts on. Capture leaves it
 * out and picking lets it be. Reach looks through it only when it also
 * carries `HIT_TEST_THROUGH_ATTRIBUTE`; otherwise it is in the way of what it
 * covers, as it is of a Run's click. Any client sets it on its own DOM, as the
 * Inspector's panel does on its host.
 */
export const EXCLUDE_ATTRIBUTE = "data-ayme-exclude";

/**
 * The opt-in of an excluded subtree that gets out of a Run's way, as the
 * Inspector's panel does by going inert while a Run runs: Reach looks through
 * only such a subtree, since a click lands through no other. Set it once,
 * with `EXCLUDE_ATTRIBUTE`, before the element joins the page, so setting it
 * is no page activity.
 */
export const HIT_TEST_THROUGH_ATTRIBUTE = "data-ayme-hit-test-through";

/** Package-internal: the elements that carry the mark. */
export const EXCLUDED_SUBTREE_SELECTOR = `[${EXCLUDE_ATTRIBUTE}]`;

/** The host element Playwright adds under `<html>` to draw highlights in. */
const OVERLAY_HOST = "x-pw-glass";

/** Package-internal: whether `node` is Playwright's highlight overlay host. */
export const isOverlayHost = (node: Node) =>
  node instanceof Element && node.localName === OVERLAY_HOST;

/**
 * Package-internal: whether `records` are only marks of Playwright's own on
 * the page, which are no activity of it: its highlight overlay host under
 * `<html>` coming and going. An observer that took them for activity would
 * extend a settle wait, or probe without end.
 */
export function onlyOwnMarks(records: readonly MutationRecord[]): boolean {
  return (
    records.length > 0 &&
    records.every((record) =>
      record.type === "attributes"
        ? isOverlayHost(record.target)
        : record.type === "childList" &&
          record.addedNodes.length + record.removedNodes.length > 0 &&
          [...record.addedNodes, ...record.removedNodes].every(isOverlayHost)
    )
  );
}
