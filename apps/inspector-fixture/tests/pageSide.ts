// What the Playwright suite and the e2e suite share of the fixture pages.
// The functions here run in the page, sent there as their source by either
// runner, so each uses nothing but the page's own globals.

/**
 * A fixture page, and the Page Object the Inspector shows on it: the list
 * app, or a to-do list whose items are child Page Objects.
 */
export const FIXTURE_PAGES = {
  "/": "ListPage",
  "/models.html": "TodoPage",
  "/models.html?broken": "TodoPage",
} as const;
export type FixturePage = keyof typeof FIXTURE_PAGES;

/**
 * In the page, before its scripts run: Playwright draws the Inspector's
 * highlights in an overlay under `<html>` whose shadow root is closed. Opens
 * it, so `highlightAt` can read the boxes.
 */
export function openHighlightOverlay() {
  const attachShadow = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    return attachShadow.call(
      this,
      this.localName === "x-pw-glass" ? { ...init, mode: "open" } : init
    );
  };
}

/** A highlight as the page draws it: its outline style ("dashed" for what
 * is hovered, "solid" for the selection) and colour, or "none". */
export type Highlight = { style: string; color: string };

/**
 * In the page: the highlight Playwright draws over the box `rect`, an
 * element's box in the viewport, or none. The page's own elements carry no
 * mark for it.
 */
export function highlightAt(rect: {
  x: number;
  y: number;
  width: number;
  height: number;
}): Highlight {
  const boxes = [...document.querySelectorAll("x-pw-glass")].flatMap(
    (glass) => [...(glass.shadowRoot?.querySelectorAll("x-pw-highlight") ?? [])]
  ) as HTMLElement[];
  const near = (a: number, b: number) => Math.abs(a - b) < 1;
  const box = boxes.find((candidate) => {
    const at = candidate.getBoundingClientRect();
    return (
      candidate.style.display === "block" &&
      near(at.x, rect.x) &&
      near(at.y, rect.y) &&
      near(at.width, rect.width) &&
      near(at.height, rect.height)
    );
  });
  return box
    ? { style: box.style.outlineStyle, color: box.style.outlineColor }
    : { style: "none", color: "" };
}
