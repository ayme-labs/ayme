import type { Locator, Page } from "@playwright/test";
import { afterEach, describe, expect, it, vi } from "vitest";

import { observePageObjects } from "../../internal";
import { ayme } from "../domain/decorators";
import { rootOf } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// Root placement on a Node Host: a Page Object rooted at the fixture's
// element, observed on a real page, and what its listed tool says of the
// root. The fixtures label each element that may be in the way by its id.

useChromium();

/** A Page Object `className` rooted at `selector`, with one action, `${className}.act`. */
function rootedAt(className: string, selector: string) {
  class Model {
    readonly root: Locator;
    constructor(page: Page) {
      this.root = page.locator(selector);
    }
    act() {}
  }
  ayme({ root: rootOf })(Model);
  return compiled(Model, {
    className,
    members: [],
    tools: [
      {
        methodName: "act",
        toolName: `${className}.act`,
        description: "act",
        parameters: [],
      },
    ],
    components: [],
  });
}

const unreachable = /^a click would not reach it(?:; (.+) is in the way)?$/;

/**
 * What `host`'s last observation found of `className`'s root, in the browser
 * probe's terms: a root that is absent withdraws the tool; one a click would
 * not reach lists it unavailable, naming what is in the way. Any other reason
 * is returned as is, so an assertion shows it.
 */
function rootFound(host: NodeHost, className: string) {
  const tool = host.tools
    .list()
    .find(({ name }) => name === `${className}.act`);
  if (!tool) return { present: false, available: false };
  if (tool.available) return { present: true, available: true };
  const found = unreachable.exec(tool.reason ?? "");
  if (!found) return { present: true, available: false, reason: tool.reason };
  return found[1] === undefined
    ? { present: true, available: false }
    : { present: true, available: false, inTheWay: found[1] };
}

/**
 * A page showing `body` and a Node Host over it with a Page Object rooted at
 * each of `roots`' selectors, by class name; `observePomRoot` observes the
 * page again and reads what it found of one root.
 */
async function rootsOn(
  body: string,
  roots: Record<string, string> = { Root: "#root" }
) {
  const page = await pageShowing(body);
  const host = await hostOn(
    page,
    Object.entries(roots).map(([className, selector]) =>
      rootedAt(className, selector)
    )
  );
  const observePomRoot = async (className = "Root") => {
    await observePageObjects(host);
    return rootFound(host, className);
  };
  // Preserve the original availability matrix while testing presence separately.
  const probePomReachability = async (className = "Root") =>
    (await observePomRoot(className)).available;
  return { page, host, observePomRoot, probePomReachability };
}

describe("POM root reachability", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("recognizes visible informational and disabled roots without clicking", async () => {
    const { probePomReachability } = await rootsOn(
      '<section id="root">Information</section><button disabled>Disabled</button>',
      { Root: "#root", Button: "button" }
    );
    await expect(probePomReachability("Root")).resolves.toBe(true);
    await expect(probePomReachability("Button")).resolves.toBe(true);
  });

  it.each([
    "display:none",
    "visibility:hidden",
    "width:0;height:0;overflow:hidden",
  ])("rejects a root with %s", async (style) => {
    const { probePomReachability } = await rootsOn(
      `<div id="root" style="${style}">Hidden</div>`
    );
    await expect(probePomReachability()).resolves.toBe(false);
  });

  it("rejects missing and ambiguous roots", async () => {
    // The ambiguous root's diagnostic is logged in Node, where the host observes.
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { probePomReachability } = await rootsOn(
      '<div class="root">One</div><div class="root">Two</div>',
      { Missing: "#missing", Ambiguous: ".root" }
    );
    await expect(probePomReachability("Missing")).resolves.toBe(false);
    await expect(probePomReachability("Ambiguous")).resolves.toBe(false);
  });

  it.each(["translateX(-100%)", "translateX(4000px)"])(
    "rejects an off-canvas fixed root with %s even on a scrollable document",
    async (transform) => {
      const { page, probePomReachability } = await rootsOn(
        `<body style="width:8000px;height:8000px"><aside id="root" style="position:fixed;left:0;top:0;width:240px;height:200px;transform:${transform}">Sidebar</aside></body>`
      );
      expect(await page.locator("#root").isVisible()).toBe(true);
      await expect(probePomReachability()).resolves.toBe(false);
    }
  );

  it("accepts below-fold content without scrolling or focus changes", async () => {
    const { page, probePomReachability } = await rootsOn(
      '<input id="focus" /><div style="height:2500px"></div><section id="root" style="height:100px">Below fold</section>'
    );
    const where = () =>
      page.evaluate(() => ({
        x: window.scrollX,
        y: window.scrollY,
        focus: document.activeElement?.id,
      }));
    await page.evaluate(() => {
      document.querySelector<HTMLInputElement>("#focus")!.focus();
      const events: string[] = [];
      (window as unknown as { events: string[] }).events = events;
      for (const type of ["scroll", "click", "pointerdown", "focusin"])
        window.addEventListener(type, (event) => events.push(event.type), true);
    });
    const before = await where();
    expect(before.focus).toBe("focus");

    await expect(probePomReachability()).resolves.toBe(true);
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(resolve))
    );
    expect(await where()).toEqual(before);
    expect(
      await page.evaluate(
        () => (window as unknown as { events: string[] }).events
      )
    ).toEqual([]);
  });

  it("accepts a display-contents root through its rendered descendants", async () => {
    const { page, observePomRoot } = await rootsOn(
      '<section id="root" style="display:contents"><button style="position:fixed;left:20px;top:20px;width:120px;height:80px">Save</button></section>'
    );
    expect(await page.locator("#root").isVisible()).toBe(true);

    await expect(observePomRoot()).resolves.toEqual({
      present: true,
      available: true,
    });
  });

  // The root renders no box; its fixed child escapes the clipping of the
  // root's own ancestors, so it is measured through its own.
  it("accepts a display-contents root whose fixed descendant escapes a clipping ancestor", async () => {
    const { page, observePomRoot } = await rootsOn(
      '<div style="overflow:hidden;height:50px"><section id="root" style="display:contents"><button style="position:fixed;left:20px;top:200px;width:120px;height:40px">Save</button></section></div>'
    );
    expect(await page.locator("#root").isVisible()).toBe(true);

    await expect(observePomRoot()).resolves.toEqual({
      present: true,
      available: true,
    });
  });

  // The root renders no box of its own and has no element descendants; its
  // text is what shows, so the root is measured through that text.
  it("accepts a display-contents root whose only rendered content is text", async () => {
    const { page, observePomRoot } = await rootsOn(
      '<section id="root" style="display:contents">Ready</section>'
    );
    expect(await page.locator("#root").isVisible()).toBe(true);

    await expect(observePomRoot()).resolves.toEqual({
      present: true,
      available: true,
    });
  });

  // Playwright reads a box-less element's visibility from its light children
  // alone, so a root whose content is only in its shadow tree is not visible
  // to the click; ayme agrees rather than offering what cannot be acted on.
  it("reads a display-contents root with only shadow content as absent, as the click does", async () => {
    const { page, observePomRoot } = await rootsOn(
      '<section id="root" style="display:contents"></section>'
    );
    await page.locator("#root").evaluate((root) => {
      root.attachShadow({ mode: "open" }).innerHTML =
        '<button style="position:fixed;left:20px;top:20px;width:120px;height:80px">Save</button>';
    });
    expect(await page.locator("#root").isVisible()).toBe(false);

    await expect(observePomRoot()).resolves.toEqual({
      present: false,
      available: false,
    });
  });

  // Positioning on a box-less element has no effect: its text stays in the
  // flow of the clipping ancestor, which clips it.
  it("reads a positioned display-contents root whose text is clipped away as absent", async () => {
    const { observePomRoot } = await rootsOn(
      '<div style="overflow:hidden;height:10px"><div style="height:40px"></div><section id="root" style="display:contents;position:fixed">Ready</section></div>'
    );

    await expect(observePomRoot()).resolves.toEqual({
      present: false,
      available: false,
    });
  });
});
