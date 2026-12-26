// Stryker disable all
// Reach (ADR-0062), measured in the document: whether a click on an element
// would land, what blocks it, what it would hit instead. The in-page module
// carries it, so Availability reads the same in the browser and in Node.
// Runs in the document, with nothing outside this file and what it imports.
import {
  containsThroughShadow as contains,
  EXCLUDED_SUBTREE_SELECTOR,
  HIT_TEST_THROUGH_ATTRIBUTE,
  parentElement,
  type ReachMeasurement,
} from "../../shared";
import {
  getAriaRole,
  getElementAccessibleName,
  isElementHiddenForAria,
  normalizeWhiteSpace,
} from "virtual:ayme-aria-snapshot";
import { hitTargetOf, type HitTarget } from "./hitTarget";

/** `ReachMeasurement` before its elements are named. */
type Measured = {
  present: boolean;
  available: boolean;
  blocker?: Element;
  hit?: Element;
};

const absent: Measured = { present: false, available: false };
const reached: Measured = { present: true, available: true };

type Rect = { left: number; right: number; top: number; bottom: number };
/** Where the scroll containers stand: as now, or scrolled to centre the element. */
type ScrollAlignment = "current" | "center";
type Axis = "x" | "y";

/**
 * How Playwright's click scrolls its element on each retry after its default
 * scroll left something in the way, in that order, in every supported
 * version: `scrollOptions` in `_retryPointerAction` (`server/dom.ts`).
 */
const RETRY_ALIGNMENTS = ["end", "center", "start"] as const;

const styleOf = (element: Element) =>
  element.ownerDocument.defaultView!.getComputedStyle(element);

function establishesContainingBlock(style: CSSStyleDeclaration): boolean {
  return (
    // A browser without one of these, such as an older Safari without
    // `backdrop-filter`, reports undefined.
    [
      style.transform,
      style.translate,
      style.rotate,
      style.scale,
      style.backdropFilter,
    ].some((value) => value && value !== "none") ||
    style.perspective !== "none" ||
    style.filter !== "none" ||
    /layout|paint|strict|content/.test(style.contain) ||
    /transform|perspective|filter/.test(style.willChange)
  );
}

/** Whether `style` lays out no box of its own, so positions and clips nothing. */
const isBoxless = (style: CSSStyleDeclaration) => style.display === "contents";

/** The ancestors whose scrolling moves `element`, nearest first. */
function layoutAncestors(element: Element) {
  const ancestors: Element[] = [];
  let node = element;
  while (true) {
    const style = styleOf(node);
    const position = isBoxless(style) ? "static" : style.position;
    let parent = parentElement(node);
    if (position === "fixed" || position === "absolute") {
      while (parent && parent !== element.ownerDocument.documentElement) {
        const style = styleOf(parent);
        if (
          !isBoxless(style) &&
          (establishesContainingBlock(style) ||
            (position === "absolute" && style.position !== "static"))
        )
          break;
        parent = parentElement(parent);
      }
      if (
        position === "fixed" &&
        (!parent || !establishesContainingBlock(styleOf(parent)))
      )
        return { ancestors, fixedToViewport: true };
    }
    if (!parent) return { ancestors, fixedToViewport: false };
    ancestors.push(parent);
    node = parent;
  }
}

/** Whether an overflow lets the user scroll. */
const scrollable = (overflow: string) =>
  /^(auto|scroll|overlay)$/.test(overflow);

const overflowOf = (style: CSSStyleDeclaration, axis: Axis) =>
  axis === "x" ? style.overflowX : style.overflowY;

/**
 * The overflow that scrolls the viewport: the root element's, or the body's
 * when the root's is visible, and a visible one scrolls as auto does.
 */
function viewportOverflow(document: Document, axis: Axis): string {
  const html = overflowOf(styleOf(document.documentElement), axis);
  const value =
    html === "visible" && document.body
      ? overflowOf(styleOf(document.body), axis)
      : html;
  return value === "visible" ? "auto" : value;
}

/** The viewport's box; in quirks mode the root element is as tall as the page. */
function viewportOf(document: Document): Rect {
  const { clientWidth, clientHeight } =
    document.compatMode === "BackCompat" && document.body
      ? document.body
      : document.documentElement;
  return { left: 0, top: 0, right: clientWidth, bottom: clientHeight };
}

/** Whether `element` is a sticky box a scroll along `axis` can leave in place. */
function sticksAlong(element: Element, axis: Axis): boolean {
  const style = styleOf(element);
  if (isBoxless(style) || style.position !== "sticky") return false;
  const insets =
    axis === "x" ? [style.left, style.right] : [style.top, style.bottom];
  return insets.some((inset) => inset !== "auto");
}

/**
 * The scroll containers whose scroll along `axis` moves `element`, the
 * document's scrolling element standing for the viewport. A box that is
 * `stuck` does not move with its nearest one.
 */
function scrollersOf(
  element: Element,
  axis: Axis,
  stuck: (box: Element) => boolean
): Element[] {
  const document = element.ownerDocument;
  const { ancestors, fixedToViewport } = layoutAncestors(element);
  const bodyScrollsViewport = overflowsVisibly(
    styleOf(document.documentElement)
  );
  const scrollers: Element[] = [];
  let held = stuck(element);
  const add = (scroller: Element) => {
    if (!held) scrollers.push(scroller);
    held = false;
  };
  for (const ancestor of ancestors) {
    if (ancestor === document.documentElement) break;
    if (ancestor === document.body && bodyScrollsViewport) continue;
    const style = styleOf(ancestor);
    if (!isBoxless(style) && !/visible|clip/.test(overflowOf(style, axis)))
      add(ancestor);
    held ||= stuck(ancestor);
  }
  if (!fixedToViewport && document.scrollingElement)
    add(document.scrollingElement);
  return scrollers;
}

/**
 * Whether a cover from `from` to `to` leaves bare any point a click on a box
 * of `length` uses along one axis, from the box at the start of `view` to the
 * box at its end: the middle of what the viewport, `size` long, shows of it.
 * That middle stays put for a box as long as the viewport, but for the
 * scroller's scroll padding, `pad`, which the click's scroll keeps clear.
 */
function leavesClickPointBare(
  length: number,
  view: readonly [start: number, end: number],
  size: number,
  from: number,
  to: number,
  pad: readonly [start: number, end: number]
): boolean {
  const middle = (start: number) =>
    (Math.max(0, start) + Math.min(size, start + length)) / 2;
  const ends = [
    view[0],
    view[0] + pad[0],
    view[1] - length,
    view[1] - length - pad[1],
  ].map(middle);
  return from > Math.min(...ends) || to <= Math.max(...ends);
}

/**
 * Whether a scroll the user can make moves `element` and not `cover`, and may
 * bring the point a click on `element` uses out from under it.
 */
function scrollMayClear(element: Element, cover: Element): boolean {
  // An inline element around a block has empty boxes beside the block's.
  const own = [...element.getClientRects()].find(
    ({ width, height }) => width * height > 0.99
  );
  // A click cannot scroll to an element with no box of its own.
  if (!own) return false;
  const document = element.ownerDocument;
  const viewport = viewportOf(document);
  const box = cover.getBoundingClientRect();
  const clears = (scroller: Element, axis: Axis) => {
    const isViewport = scroller === document.scrollingElement;
    const overflow = isViewport
      ? viewportOverflow(document, axis)
      : overflowOf(styleOf(scroller), axis);
    const view = isViewport
      ? viewport
      : clip(scrollport(scroller).port, viewport, true, true);
    if (!view || !scrollable(overflow)) return false;
    const style = styleOf(scroller);
    // `auto` is none; a percentage counts as less than it is.
    const px = (length: string) => Number.parseFloat(length) || 0;
    return axis === "x"
      ? scroller.scrollWidth > scroller.clientWidth &&
          leavesClickPointBare(
            own.width,
            [view.left, view.right],
            viewport.right,
            box.left,
            box.right,
            [px(style.scrollPaddingLeft), px(style.scrollPaddingRight)]
          )
      : scroller.scrollHeight > scroller.clientHeight &&
          leavesClickPointBare(
            own.height,
            [view.top, view.bottom],
            viewport.bottom,
            box.top,
            box.bottom,
            [px(style.scrollPaddingTop), px(style.scrollPaddingBottom)]
          );
  };
  return (["x", "y"] as const).some((axis) => {
    // A sticky box over `element` is stuck, since unstuck it lies in the flow
    // beside it. One that holds both moves both, and whether one that holds
    // only `element` is stuck shows at the call.
    const movingCover = scrollersOf(
      cover,
      axis,
      (box) => sticksAlong(box, axis) && !contains(box, element)
    );
    return scrollersOf(element, axis, () => false).some(
      (scroller) => !movingCover.includes(scroller) && clears(scroller, axis)
    );
  });
}

/** The elements at `point` that take pointer events, topmost first, through open shadow roots. */
function elementsAt(
  root: Document | ShadowRoot,
  point: HitTarget["point"]
): Element[] {
  return root
    .elementsFromPoint(point.x, point.y)
    .filter((element) => element.getRootNode() === root)
    .flatMap((element) => {
      const inner = element.shadowRoot && elementsAt(element.shadowRoot, point);
      return inner?.length ? inner : [element];
    });
}

/**
 * Whether everything over `element` at `point` is something a scroll may
 * bring it out from under, such as a fixed footer or a stuck header: then the
 * hit test waits for the call, as it does for an element out of view. A
 * layer behind the topmost one counts too, such as a dialog's backdrop. The
 * excluded subtrees step aside for the click, but not the one `hit`, what the
 * click would hit, is in.
 */
function waitsForScroll(
  element: Element,
  point: HitTarget["point"],
  hit: Element
): boolean {
  const staying = excludedSubtreeOf(hit);
  for (const over of elementsAt(element.ownerDocument, point)) {
    const excluded = excludedSubtreeOf(over);
    if (excluded && excluded !== staying) continue;
    if (contains(element, over)) return true;
    if (!scrollMayClear(element, over)) return false;
  }
  return false;
}

/**
 * What blocks both every click on `element`, whatever covers it, and its
 * focus: the last opened native modal when the element is not in one, else
 * its inert ancestor.
 */
function blockingAncestor(element: Element): Element | undefined {
  const modals = openModals(element.ownerDocument);
  if (
    modals.length &&
    !modals.some(
      (modal) => contains(modal, element) || contains(element, modal)
    )
  )
    return modals.at(-1);
  for (let node: Element | null = element; node; node = parentElement(node)) {
    if (node.hasAttribute("inert")) return node;
    // A modal escapes inherited inertness, but not its own inert attribute.
    if (modals.includes(node)) break;
  }
  return undefined;
}

/** The native modals open in `document`, in document order. */
function openModals(document: Document): Element[] {
  try {
    return [...document.querySelectorAll(":modal")];
  } catch {
    return [];
  }
}

/**
 * The ancestor a modal layer opened over the rest of the page hid, when
 * `element` lies in it and takes no pointer events: what a modal library
 * (such as Radix) does instead of the native `:modal` or `inert`, hiding the
 * page's content from assistive technology and turning off its pointer
 * events. While nothing it renders turns them back on, it blocks every
 * click on `element` wherever `element` is scrolled, so an element out of
 * view is judged by it without the scroll a hit test would need.
 */
function hiddenBehindLayer(element: Element): Element | undefined {
  let hidden: Element | undefined;
  for (
    let node: Element | null = element;
    node && !hidden;
    node = parentElement(node)
  )
    if (node.getAttribute("aria-hidden") === "true") hidden = node;
  return hidden && !takesPointerEvents(element) ? hidden : undefined;
}

/**
 * Whether `element` or anything it renders takes pointer events: its
 * descendants, the content of its open shadow root and the elements assigned
 * to its slots.
 */
function takesPointerEvents(element: Element): boolean {
  if (styleOf(element).pointerEvents !== "none") return true;
  const rendered = [
    ...element.children,
    ...(element.shadowRoot?.children ?? []),
    ...(element instanceof HTMLSlotElement
      ? element.assignedElements({ flatten: true })
      : []),
  ];
  return rendered.some(takesPointerEvents);
}

/**
 * What an Availability Reason names `element` by when it is in the way: its
 * role and accessible name as Playwright's snapshot prints them, or its role
 * alone when the snapshot prints no name, as for one longer than 900
 * characters; undefined for an element whose role is generic, none or
 * presentation, which says nothing an agent could find it by, and for one no
 * snapshot shows: one in an excluded subtree or hidden from the
 * accessibility tree, or the document element, whose role is `document`.
 */
function describe(element: Element): string | undefined {
  if (
    element === element.ownerDocument.documentElement ||
    excludedSubtreeOf(element) ||
    isElementHiddenForAria(element)
  )
    return undefined;
  const role = getAriaRole(element);
  if (!role || role === "generic" || role === "none" || role === "presentation")
    return undefined;
  const name = normalizeWhiteSpace(
    getElementAccessibleName(element, false).text
  );
  return name && name.length <= 900 ? `${role} ${JSON.stringify(name)}` : role;
}

/**
 * The reach of this document's elements. Each measurement takes an element
 * as shown: a caller that needs it visible checks that first.
 */
export function createReach() {
  const named = (measured: Measured, element: Element): ReachMeasurement => {
    const { present, available, blocker, hit } = measured;
    // The blocker stands alone; else the nearest that can be named.
    const inTheWay = blocker
      ? describe(blocker)
      : hit && firstDescribed(walkedUp(hit, element));
    return {
      present,
      available,
      ...(inTheWay !== undefined ? { inTheWay } : {}),
    };
  };

  return {
    /**
     * Measures `element` for offering it, see `ReachMeasurement`: the hit
     * test is at the point a click on it would use.
     */
    measure(element: Element): ReachMeasurement {
      return named(measureCurrent(element), element);
    },
    /**
     * The first part of measuring `element` for a call that clicks it: what
     * can be told before the call's own scroll, or `"scroll"` when the
     * click scrolls first and `measureAcrossScrolls` is to follow. The scroll
     * moves an element only partly shown, too, until its nearest edge shows,
     * and the click's point moves with it.
     */
    measureBeforeScroll(element: Element): ReachMeasurement | "scroll" {
      const shown = shownParts(element, "current");
      if (!isPresent(element, shown)) return named(absent, element);
      const blocker =
        blockingAncestor(element) ??
        (clickTarget(element, shown) ? undefined : hiddenBehindLayer(element));
      if (blocker)
        return named({ present: true, available: false, blocker }, element);
      return "scroll";
    },
    /**
     * The measurement of `element` once the call's own scroll has run: the
     * point is final, so it is tested wherever it lies, in a part the
     * clipping takes out as well.
     */
    measureAfterScroll(element: Element): ReachMeasurement {
      return named(inTheWay(element, hitTargetOf(element)), element);
    },
    /**
     * `measureAfterScroll`, and while something is in the way, the same after
     * each scroll Playwright's click would retry with. Leaves the page where
     * the last one put it, as that click does.
     */
    measureAcrossScrolls(element: Element): ReachMeasurement {
      let measurement = this.measureAfterScroll(element);
      for (const alignment of RETRY_ALIGNMENTS) {
        if (measurement.available) break;
        element.scrollIntoView({
          block: alignment,
          inline: alignment,
          behavior: "instant",
        });
        measurement = this.measureAfterScroll(element);
      }
      return measurement;
    },
  };
}

function measureCurrent(element: Element): Measured {
  const shown = shownParts(element, "current");
  if (!isPresent(element, shown)) return absent;
  const blocker = blockingAncestor(element);
  if (blocker) return { present: true, available: false, blocker };
  const target = clickTarget(element, shown);
  const layer = target ? undefined : hiddenBehindLayer(element);
  if (layer) return { present: true, available: false, blocker: layer };
  const measured = inTheWay(element, target);
  return measured.hit && waitsForScroll(element, target!.point, measured.hit)
    ? reached
    : measured;
}

/**
 * Where a click on `element` would land and what it would hit, when that
 * point is in a part of the element `shown` now; undefined when it is not,
 * so there is nothing to test yet: the click scrolls there first.
 */
function clickTarget(
  element: Element,
  shown: readonly Rect[]
): HitTarget | undefined {
  const target = hitTargetOf(element);
  return target &&
    shown.some(
      ({ left, right, top, bottom }) =>
        target.point.x >= left &&
        target.point.x < right &&
        target.point.y >= top &&
        target.point.y < bottom
    )
    ? target
    : undefined;
}

/**
 * The measurement `target`, the hit test on `element`, makes of a present
 * element: in the way is what the click would hit instead. A runtime action
 * goes through an excluded subtree, so a hit on one is what the same test
 * finds with that subtree out of hit testing.
 */
function inTheWay(element: Element, target: HitTarget | undefined): Measured {
  let hit = target?.hit;
  const host = hit && excludedSubtreeOf(hit);
  if (host) hit = withoutHitTesting(host, () => hitTargetOf(element))?.hit;
  return hit ? { present: true, available: false, hit } : reached;
}

/** The description of the first of `elements` that has one. */
function firstDescribed(elements: readonly Element[]): string | undefined {
  for (const element of elements) {
    const described = describe(element);
    if (described !== undefined) return described;
  }
  return undefined;
}

/**
 * `hit` and its ancestors up to the first that holds `element`, or `hit`
 * alone when it holds `element` itself, as `element`'s own ancestor does when
 * nothing else takes the click, or is an open native modal.
 */
function walkedUp(hit: Element, element: Element): Element[] {
  if (contains(hit, element) || isModal(hit)) return [hit];
  const elements: Element[] = [];
  for (
    let node: Element | null = hit;
    node && !contains(node, element);
    node = parentElement(node)
  )
    elements.push(node);
  return elements;
}

function isModal(element: Element): boolean {
  try {
    return element.matches(":modal");
  } catch {
    return false;
  }
}

function excludedSubtreeOf(element: Element): Element | undefined {
  for (let node: Element | null = element; node; node = parentElement(node))
    if (node.matches(EXCLUDED_SUBTREE_SELECTOR)) return node;
  return undefined;
}

/**
 * `measure()` while `host`, the root of an excluded subtree, carries the mark
 * on which its client's own stylesheet takes everything in it out of hit
 * testing, then as it was. The mark is an attribute because the host's styles
 * outrank the page's.
 */
function withoutHitTesting<R>(host: Element, measure: () => R): R {
  const marked = host.hasAttribute(HIT_TEST_THROUGH_ATTRIBUTE);
  host.setAttribute(HIT_TEST_THROUGH_ATTRIBUTE, "");
  try {
    return measure();
  } finally {
    if (!marked) host.removeAttribute(HIT_TEST_THROUGH_ATTRIBUTE);
  }
}

/**
 * Whether some part of `element` shows now (`shown`, its parts that do), or
 * would once its scroll containers and the viewport scrolled it to their
 * centre.
 */
function isPresent(element: Element, shown: readonly Rect[]): boolean {
  return shown.length > 0 || shownParts(element, "center").length > 0;
}

/**
 * The parts of `element`'s boxes the viewport shows with its scroll
 * containers at `alignment`, through their clipping. The boxes are its own,
 * or for an element that renders none (such as `display: contents`) its
 * rendered descendants', each clipped and scrolled by that descendant's own
 * ancestors, which a positioned one escapes.
 */
function shownParts(element: Element, alignment: ScrollAlignment): Rect[] {
  if (!element.isConnected || !element.ownerDocument.defaultView) return [];
  return renderedBoxes(element).flatMap(({ source, box }) => {
    const rect = scrolledIntoView(
      source,
      box,
      layoutAncestors(source),
      alignment
    );
    return rect ? [rect] : [];
  });
}

/**
 * The boxes a click on `element` could land in, each with the element whose
 * layout places it: its own, or for one that renders none (such as
 * `display: contents`) its visible descendants' and the text of those that
 * render none either, placed by the text's parent.
 */
function renderedBoxes(element: Element) {
  const own = [...element.getClientRects()];
  if (own.length) return own.map((box) => ({ source: element, box }));
  if (!isBoxless(styleOf(element))) return [];
  const boxes: { source: Element; box: DOMRect }[] = [];
  const walker = element.ownerDocument.createTreeWalker(
    element,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT
  );
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const source =
      node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element);
    if (!source) continue;
    const { visibility } = styleOf(source);
    if (visibility === "hidden" || visibility === "collapse") continue;
    if (node === source) {
      for (const box of source.getClientRects()) boxes.push({ source, box });
    } else if (!source.getClientRects().length) {
      // Text in an element that renders no box lies in no descendant's box.
      const range = element.ownerDocument.createRange();
      range.selectNodeContents(node);
      for (const box of range.getClientRects()) boxes.push({ source, box });
    }
  }
  return boxes;
}

/**
 * The part of `box`, a box of `element`, the viewport shows with its scroll
 * containers at `alignment`; undefined when it shows none of it.
 */
function scrolledIntoView(
  element: Element,
  box: DOMRect,
  { ancestors, fixedToViewport }: ReturnType<typeof layoutAncestors>,
  alignment: ScrollAlignment
): Rect | undefined {
  const document = element.ownerDocument;
  const html = styleOf(document.documentElement);
  let rect = clippedBy(element, {
    left: box.left,
    right: box.right,
    top: box.top,
    bottom: box.bottom,
  });
  for (const ancestor of ancestors) {
    if (!rect || ancestor === document.documentElement) break;
    // The body's overflow scrolls the viewport unless the root element's
    // own overflow takes that over.
    if (ancestor === document.body && overflowsVisibly(html)) continue;
    const style = styleOf(ancestor);
    const { port, scaleX, scaleY } = scrollport(ancestor);
    if (alignment === "center")
      scrollToCentre(
        rect,
        port,
        ancestor,
        style.overflowX,
        style.overflowY,
        scaleX,
        scaleY
      );
    rect = clip(
      rect,
      port,
      style.overflowX !== "visible",
      style.overflowY !== "visible"
    );
    rect = rect && clippedBy(ancestor, rect);
  }
  if (!rect) return undefined;
  const viewport = viewportOf(document);
  const scroller = document.scrollingElement;
  if (scroller && !fixedToViewport && alignment === "center") {
    scrollToCentre(
      rect,
      viewport,
      scroller,
      viewportOverflow(document, "x"),
      viewportOverflow(document, "y")
    );
  }
  return clip(rect, viewport, true, true);
}

/**
 * Moves `rect` as the scroll of `scroller` that centres it in `port` would,
 * within the scroll range on each axis the overflow lets scroll. The scroll
 * offsets are in the scroller's own units, which a transform scales by
 * `scaleX` and `scaleY` into the viewport's.
 */
function scrollToCentre(
  rect: Rect,
  port: Rect,
  scroller: Element,
  overflowX: string,
  overflowY: string,
  scaleX = 1,
  scaleY = 1
) {
  const style = styleOf(scroller);
  const reversed =
    style.direction === "rtl" || style.writingMode === "vertical-rl";
  const shift = (
    start: number,
    end: number,
    portStart: number,
    portEnd: number,
    current: number,
    maximum: number,
    scale: number,
    reverse: boolean
  ) => {
    if (maximum <= 0 || scale <= 0) return 0;
    const desired =
      current + ((start + end) / 2 - (portStart + portEnd) / 2) / scale;
    const next = Math.max(
      reverse ? -maximum : 0,
      Math.min(reverse ? 0 : maximum, desired)
    );
    return (current - next) * scale;
  };
  const x = scrollable(overflowX)
    ? shift(
        rect.left,
        rect.right,
        port.left,
        port.right,
        scroller.scrollLeft,
        scroller.scrollWidth - scroller.clientWidth,
        scaleX,
        reversed
      )
    : 0;
  const y = scrollable(overflowY)
    ? shift(
        rect.top,
        rect.bottom,
        port.top,
        port.bottom,
        scroller.scrollTop,
        scroller.scrollHeight - scroller.clientHeight,
        scaleY,
        false
      )
    : 0;
  rect.left += x;
  rect.right += x;
  rect.top += y;
  rect.bottom += y;
}

/**
 * The box `ancestor` scrolls its content within, in the viewport's
 * coordinates, and how much a transform scales it: the bounding box is
 * transformed, the client sizes and scroll offsets are not.
 */
function scrollport(ancestor: Element) {
  const box = ancestor.getBoundingClientRect();
  const width = (ancestor as HTMLElement).offsetWidth || box.width;
  const height = (ancestor as HTMLElement).offsetHeight || box.height;
  const scaleX = width ? box.width / width : 1;
  const scaleY = height ? box.height / height : 1;
  const port: Rect = {
    left: box.left + ancestor.clientLeft * scaleX,
    top: box.top + ancestor.clientTop * scaleY,
    right: box.left + (ancestor.clientLeft + ancestor.clientWidth) * scaleX,
    bottom: box.top + (ancestor.clientTop + ancestor.clientHeight) * scaleY,
  };
  return { port, scaleX, scaleY };
}

function overflowsVisibly(style: CSSStyleDeclaration) {
  return style.overflowX === "visible" && style.overflowY === "visible";
}

function clip(
  rect: Rect,
  port: Rect,
  x: boolean,
  y: boolean
): Rect | undefined {
  const result = {
    left: x ? Math.max(rect.left, port.left) : rect.left,
    right: x ? Math.min(rect.right, port.right) : rect.right,
    top: y ? Math.max(rect.top, port.top) : rect.top,
    bottom: y ? Math.min(rect.bottom, port.bottom) : rect.bottom,
  };
  return result.right > result.left && result.bottom > result.top
    ? result
    : undefined;
}

/**
 * `rect` cut to what `element`'s own clipping shows; undefined when it shows
 * none of it.
 */
function clippedBy(element: Element, rect: Rect): Rect | undefined {
  if (isBoxless(styleOf(element))) return rect;
  const bounds = clipBounds(element);
  if (bounds === null) return undefined;
  return bounds ? clip(rect, bounds, true, true) : rect;
}

// ponytail: rectangular px/% inset clips and collapsed basic shapes only;
// other clip geometry needs browser support rather than a CSS shape parser.
function clipBounds(element: Element): Rect | null | undefined {
  const style = styleOf(element);
  if (/^(?:circle|ellipse)\(0(?:px|%)?(?:\s|\))/.test(style.clipPath))
    return null;
  const inset = /^inset\(([^()]*)\)$/
    .exec(style.clipPath)?.[1]
    ?.split(" round ")[0];
  if (!inset) return;
  const values = inset.trim().split(/\s+/);
  if (!values.every((value) => /^-?[\d.]+(?:px|%)?$/.test(value))) return;
  const [top, right = top, bottom = top, left = right] = values;
  const box = element.getBoundingClientRect();
  const distance = (value: string, size: number, layoutSize: number) =>
    value.endsWith("%")
      ? (Number.parseFloat(value) * size) / 100
      : Number.parseFloat(value) * (layoutSize ? size / layoutSize : 1);
  const width = (element as HTMLElement).offsetWidth;
  const height = (element as HTMLElement).offsetHeight;
  return {
    left: box.left + distance(left!, box.width, width),
    right: box.right - distance(right!, box.width, width),
    top: box.top + distance(top!, box.height, height),
    bottom: box.bottom - distance(bottom!, box.height, height),
  };
}
