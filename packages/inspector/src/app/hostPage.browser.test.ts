import { afterEach, beforeAll, expect, it } from "vitest";
import type { Selectors } from "@playwright/test";
import { createPage, selectors } from "@ayme-dev/playwright-lite";

import { mountInspectorWithPort } from "./mountInspectorWithPort";
import type { Layout } from "../panel/domain";
import { emptyInspectorState } from "../shared/infrastructure";
import {
  Inspector,
  registerInspectorSelectors,
  type LayoutChoice,
} from "../../testing";

// Browser-lane tests at the integration seam: the whole panel mounted in a
// host page over a port, as the hosted playground mounts it, beside the
// page's own styles, controls and positioned UI. Its closed shadow root keeps
// the two apart both ways.

beforeAll(() => registerInspectorSelectors(selectors as unknown as Selectors));

const page = createPage();
const inspector = new Inspector(page as never);
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  localStorage.clear();
});

/** A port that answers as the contract does for an empty page. */
function emptyPort() {
  const state = { ...emptyInspectorState, revision: 1 };
  const answers: Record<string, unknown> = {
    getState: state,
    look: {
      projected: { roots: [] },
      refs: [],
      targets: [],
      targetsByRef: {},
      rootedInstances: {},
      interactionRefs: {},
    },
    pomDefinitionText: "",
  };
  return {
    request: async (method: string) =>
      method in answers ? answers[method] : { state },
    subscribe: () => () => {},
  };
}

/** Mounts the panel, in `layout` until the visitor chooses another, and
 * opens it. */
async function mountPanel(layout?: Layout) {
  const mounted = mountInspectorWithPort(emptyPort(), { layout });
  cleanups.push(mounted.dispose);
  await inspector.open();
}

/** Adds `element` to the page's body for the test. */
function addToPage<T extends HTMLElement>(element: T): T {
  document.body.append(element);
  cleanups.push(() => element.remove());
  return element;
}

/** What the pointer meets at `point`. */
const elementAt = ({ x, y }: { x: number; y: number }) =>
  document.elementFromPoint(x, y);

/** The centre of a box. */
const centreOf = (box: {
  x: number;
  y: number;
  width: number;
  height: number;
}) => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2,
});

/** The styles a host page's CSS would change if it reached `element`. */
function lookOf(element: Element) {
  const style = getComputedStyle(element);
  return {
    color: style.color,
    backgroundColor: style.backgroundColor,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    letterSpacing: style.letterSpacing,
    lineHeight: style.lineHeight,
    textTransform: style.textTransform,
    borderStyle: style.borderStyle,
    padding: style.padding,
    margin: style.margin,
  };
}

/** How the panel looks: its own, its title's and its collapse button's. */
async function panelLook() {
  return {
    panel: await inspector.panel.evaluate(lookOf),
    title: await inspector.header.title.evaluate(lookOf),
    button: await inspector.header.collapseButton.evaluate(lookOf),
    box: await inspector.panel.boundingBox(),
  };
}

it("keeps its look and place when the host page has aggressive global CSS", async () => {
  await mountPanel();
  const unstyled = await panelLook();

  const style = addToPage(document.createElement("style"));
  style.textContent = `
    * {
      color: rgb(255, 0, 0) !important;
      font-family: "Courier New", monospace !important;
      font-weight: 900 !important;
      letter-spacing: 4px !important;
      line-height: 2 !important;
      text-transform: uppercase !important;
    }
    button {
      background: rgb(255, 255, 0) !important;
      border: 6px dashed rgb(0, 128, 0) !important;
      border-radius: 0 !important;
      padding: 20px !important;
    }
    aside, header, section {
      background: rgb(0, 0, 255) !important;
      margin: 30px !important;
    }
    /* Ordinary rules that would pull an overlay into the page's flow. */
    div { position: relative; display: flex; z-index: 0; }
  `;

  expect(await panelLook()).toEqual(unstyled);
  expect(
    elementAt(centreOf((await inspector.panel.boundingBox())!))?.localName
  ).toBe("ayme-inspector");
});

it("leaves the host page's own elements as the page styles them", async () => {
  const heading = addToPage(document.createElement("h1"));
  heading.textContent = "Groceries";
  const button = addToPage(document.createElement("button"));
  button.textContent = "Add item";
  const before = { heading: lookOf(heading), button: lookOf(button) };

  await mountPanel();

  expect({ heading: lookOf(heading), button: lookOf(button) }).toEqual(before);
});

it("leaves a page's control named like one of its own the one match of the page's locators, and the one a press of it reaches", async () => {
  const main = addToPage(document.createElement("main"));
  main.innerHTML = `<button type="button">Clear</button>`;
  let cleared = 0;
  main.querySelector("button")!.addEventListener("click", () => {
    cleared += 1;
  });

  await mountPanel();

  // The panel shows its own Clear, in Runs.
  await expect.poll(() => inspector.runs.clearButton.count()).toBe(1);
  const pageClear = page.getByRole("button", { name: "Clear", exact: true });
  expect(await pageClear.count()).toBe(1);
  await pageClear.click();
  expect(cleared).toBe(1);
});

const layouts: LayoutChoice[] = [
  "Dock left",
  "Dock right",
  "Dock to bottom",
  "Floating",
];

/** Covers the page with a fixed widget at `zIndex`, counting the clicks
 * that reach it. */
function coverPage(zIndex: number) {
  const widget = addToPage(document.createElement("div"));
  Object.assign(widget.style, {
    background: "rgb(255, 0, 255)",
    inset: "0",
    position: "fixed",
    zIndex: String(zIndex),
  });
  const clicks = { count: 0 };
  widget.addEventListener("click", () => {
    clicks.count += 1;
  });
  return { widget, clicks };
}

type Box = { x: number; y: number; width: number; height: number };

/** A corner of the viewport `box` leaves free. */
function cornerOutside(box: Box) {
  const right = window.innerWidth - 2;
  const bottom = window.innerHeight - 2;
  const corner = (
    [
      [1, 1],
      [right, 1],
      [1, bottom],
      [right, bottom],
    ] as const
  ).find(
    ([x, y]) =>
      x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height
  );
  if (!corner) throw new Error("The box covers every corner.");
  return { x: corner[0], y: corner[1] };
}

// 50 is a common modal's, 101 is above the panel's own stacking order
// within the page's.
it.each([50, 101])(
  "stays above a page widget at z-index %i in every layout, collapsed too, and leaves the page the clicks outside it",
  async (zIndex) => {
    const { widget, clicks } = coverPage(zIndex);
    await mountPanel();
    /** Clicks a corner outside `box`, where the page's widget gets it, and
     * not only looks like the target: a listener of the panel could
     * swallow the click there. */
    const clickOutside = async (box: Box, what: string) => {
      const corner = cornerOutside(box);
      expect(elementAt(corner), what).toBe(widget);
      const before = clicks.count;
      await page.mouse.click(corner.x, corner.y);
      expect(clicks.count, what).toBe(before + 1);
    };

    for (const layout of layouts) {
      await inspector.header.layoutMenu.choose(layout);
      await expect
        .poll(() => inspector.header.layoutMenu.current())
        .toBe(layout);
      // A choice closes the menu, so the next press outside is the page's.
      await expect
        .poll(() => inspector.header.layoutMenu.menu.isVisible())
        .toBe(false);
      const title = (await inspector.header.title.boundingBox())!;
      expect(elementAt(centreOf(title))?.localName, layout).toBe(
        "ayme-inspector"
      );
      await clickOutside((await inspector.panel.boundingBox())!, layout);
    }

    await inspector.collapse();
    const logo = (await inspector.logo.root.boundingBox())!;
    expect(elementAt(centreOf(logo))?.localName).toBe("ayme-inspector");
    await clickOutside(logo, "collapsed");
    await inspector.logo.open();
    await expect.poll(() => inspector.panel.isVisible()).toBe(true);
  }
);
