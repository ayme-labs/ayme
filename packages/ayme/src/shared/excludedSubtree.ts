/**
 * The mark of an excluded subtree: an element that carries it, and everything
 * under it, is no part of the page ayme reads and acts on. Capture leaves it
 * out, Reach looks through it, and picking lets it be. Any client sets it on
 * its own DOM, as the Inspector's panel does on its host.
 */
export const EXCLUDE_ATTRIBUTE = "data-ayme-exclude";

/** Package-internal: the elements that carry the mark. */
export const EXCLUDED_SUBTREE_SELECTOR = `[${EXCLUDE_ATTRIBUTE}]`;

/** The host element Playwright adds under `<html>` to draw highlights in. */
const OVERLAY_HOST = "x-pw-glass";

const isOverlayHost = (node: Node) =>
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
