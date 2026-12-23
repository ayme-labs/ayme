// Stryker disable all
// What the page shows of an element, read from the DOM's own API. Runs in the
// document, with nothing outside this file.

/** Whether `element` is laid out and its style shows it, whatever its size. */
export function isRendered(element: Element): boolean {
  const style = element.ownerDocument.defaultView!.getComputedStyle(element);
  if (style.display === "contents")
    return [...element.childNodes].some(
      (child) =>
        (child.nodeType === Node.ELEMENT_NODE &&
          isRendered(child as Element)) ||
        (child.nodeType === Node.TEXT_NODE && sizeOfText(child))
    );
  // jsdom, which the Inspector's tests run in, has no `checkVisibility`.
  return (
    style.visibility === "visible" && (element.checkVisibility?.() ?? true)
  );
}

/** What `locator.isVisible()` answers for `element`: rendered, with a size. */
export function isVisible(element: Element): boolean {
  const style = element.ownerDocument.defaultView!.getComputedStyle(element);
  if (style.display === "contents") return isRendered(element);
  const { width, height } = element.getBoundingClientRect();
  return width > 0 && height > 0 && isRendered(element);
}

function sizeOfText(text: Node): boolean {
  const range = text.ownerDocument!.createRange();
  range.selectNode(text);
  const { width, height } = range.getBoundingClientRect();
  return width > 0 && height > 0;
}

/** What tells `element` from its siblings at a glance: the first label or text in it that the page renders. */
export function labelOf(element: Element): string {
  const walker = element.ownerDocument.createTreeWalker(
    element,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT
  );
  for (let node: Node | null = element; node; node = walker.nextNode()) {
    const isText = node.nodeType === Node.TEXT_NODE;
    const text = isText ? node.textContent! : ownLabel(node as Element);
    const label = text.replace(/\s+/g, " ").trim();
    if (label && isRendered(isText ? node.parentElement! : (node as Element)))
      return label;
  }
  return "";
}

/** The label `element` states itself: for the Inspector's lists, so not the whole accessible name a snapshot computes. */
function ownLabel(element: Element): string {
  const labels = (element.getAttribute("aria-labelledby") ?? "")
    .split(/\s+/)
    .map((id) => element.ownerDocument.getElementById(id)?.textContent ?? "");
  return (
    labels.join(" ").trim() ||
    element.getAttribute("aria-label") ||
    element.getAttribute("alt") ||
    ""
  );
}
