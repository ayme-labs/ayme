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

/** What tells `element` from its siblings at a glance: its label, else its first text the page renders. */
export function labelOf(element: Element): string {
  const label = element.getAttribute("aria-label")?.trim();
  if (label) return label;
  const walker = element.ownerDocument.createTreeWalker(
    element,
    NodeFilter.SHOW_TEXT
  );
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent!.replace(/\s+/g, " ").trim();
    if (text && isRendered(node.parentElement!)) return text;
  }
  return "";
}
