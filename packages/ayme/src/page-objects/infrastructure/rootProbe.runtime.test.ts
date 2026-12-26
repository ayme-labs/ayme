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
  // The original's reachability verdict: a reason that is no reach verdict
  // is a fault of the host, not an unreachable root.
  const probePomReachability = async (className = "Root") => {
    const found = await observePomRoot(className);
    if ("reason" in found)
      throw new Error(
        `${className}'s root got no reach verdict: ${found.reason}`
      );
    return found.available;
  };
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

  it("accepts nested scrolling without moving either scroll container", async () => {
    const { page, probePomReachability } = await rootsOn(
      '<div id="outer" style="overflow:auto;width:300px;height:200px"><div style="height:600px"></div><div id="inner" style="overflow:auto;width:250px;height:150px"><div style="width:1200px;height:80px;display:flex;justify-content:flex-end"><section id="root" style="width:100px">Nested</section></div></div></div>'
    );
    await expect(probePomReachability()).resolves.toBe(true);
    for (const id of ["outer", "inner"]) {
      const element = page.locator(`#${id}`);
      expect(
        await element.evaluate((element) => [
          element.scrollLeft,
          element.scrollTop,
        ])
      ).toEqual([0, 0]);
    }
  });

  it.each(["hidden", "clip"])(
    "rejects content clipped by overflow:%s",
    async (overflow) => {
      const { probePomReachability } = await rootsOn(
        `<div style="overflow:${overflow};height:100px;width:200px"><div style="height:300px"></div><div id="root">Clipped</div></div>`
      );
      await expect(probePomReachability()).resolves.toBe(false);
    }
  );

  it("rejects content outside a scroll container's reachable range", async () => {
    const { probePomReachability } = await rootsOn(
      '<div style="position:relative;overflow:auto;width:200px;height:100px"><div id="root" style="position:absolute;left:-300px;top:0;width:100px;height:50px">Unreachable</div><div style="width:1000px;height:1000px"></div></div>'
    );
    await expect(probePomReachability()).resolves.toBe(false);
  });

  it("handles fixed roots inside transformed containing blocks", async () => {
    const { probePomReachability } = await rootsOn(
      '<div style="height:2000px"></div><div style="transform:translateX(0);height:200px"><div id="root" style="position:fixed;top:0;left:0;width:100px;height:100px">Local fixed</div></div>'
    );
    await expect(probePomReachability()).resolves.toBe(true);
  });

  it("rejects covered roots and restores them after the overlay disappears", async () => {
    const { page, probePomReachability } = await rootsOn(
      '<section id="root" style="width:240px;height:200px">Sidebar</section><div id="overlay" style="position:fixed;inset:0;z-index:10"></div>'
    );
    await expect(probePomReachability()).resolves.toBe(false);
    await page.locator("#overlay").evaluate((overlay) => overlay.remove());
    await expect(probePomReachability()).resolves.toBe(true);
  });

  // A click lands at the centre of the part the viewport shows: a root bare
  // elsewhere is still out of reach there (ayme-labs/ayme#828).
  it("rejects a root covered only where a click would land, naming the cover", async () => {
    const { observePomRoot } = await rootsOn(
      '<section id="root" style="position:fixed;left:0;top:0;width:200px;height:200px">Sidebar</section><div id="badge" role="region" aria-label="badge" style="position:fixed;left:80px;top:80px;width:40px;height:40px;z-index:10"></div>'
    );
    await expect(observePomRoot()).resolves.toEqual({
      present: true,
      available: false,
      inTheWay: 'region "badge"',
    });
  });

  // Nothing shows of a below-fold root now, so there is no point to
  // hit-test: a call scrolls to it and tests it there (ADR-0062).
  it("accepts a below-fold root under a fullscreen overlay, which a call finds", async () => {
    const { probePomReachability } = await rootsOn(
      '<div style="height:2000px"></div><section id="root" style="height:100px">Below fold</section><div style="position:fixed;inset:0;z-index:10"></div>'
    );
    await expect(probePomReachability()).resolves.toBe(true);
  });

  it("accepts an offscreen root covered by a sibling that scrolls with it, which a call finds", async () => {
    const { probePomReachability } = await rootsOn(
      '<div style="overflow:auto;height:200px;position:relative"><div style="height:500px"></div><div style="position:relative;height:100px"><section id="root" style="position:absolute;inset:0">Panel</section><div style="position:absolute;inset:0;z-index:10"></div></div></div>'
    );
    await expect(probePomReachability()).resolves.toBe(true);
  });

  it("respects inert roots and modal blocking", async () => {
    const { page, probePomReachability } = await rootsOn(
      '<section id="root">Outside</section><dialog><section id="inside">Inside</section></dialog>',
      { Root: "#root", Inside: "#inside" }
    );
    await page
      .locator("#root")
      .evaluate((root) => root.setAttribute("inert", ""));
    await expect(probePomReachability("Root")).resolves.toBe(false);
    await page
      .locator("#root")
      .evaluate((root) => root.removeAttribute("inert"));
    await page.evaluate(() => document.querySelector("dialog")!.showModal());
    await expect(probePomReachability("Root")).resolves.toBe(false);
    await expect(probePomReachability("Inside")).resolves.toBe(true);
  });

  // The probe runs in the page's main world, so the patched prototype is the
  // one it calls.
  it("treats an unsupported :modal selector as no modal", async () => {
    const { page, probePomReachability } = await rootsOn(
      '<section id="root">Visible</section>'
    );
    await page.evaluate(() => {
      const original = Document.prototype.querySelectorAll;
      Document.prototype.querySelectorAll = function (
        this: Document,
        selectors: string
      ) {
        if (selectors === ":modal")
          throw new DOMException("Unsupported selector", "SyntaxError");
        return original.call(this, selectors);
      } as typeof Document.prototype.querySelectorAll;
    });

    await expect(probePomReachability()).resolves.toBe(true);
  });

  it("observes roots and obstruction inside open shadow DOM", async () => {
    const { page, probePomReachability } = await rootsOn(
      '<div id="host"></div>'
    );
    await page.locator("#host").evaluate((host) => {
      host.attachShadow({ mode: "open" }).innerHTML =
        '<section id="root" style="height:100px">Shadow root</section><div id="overlay" style="position:fixed;inset:0;z-index:10"></div>';
    });
    await expect(probePomReachability()).resolves.toBe(false);
    await page.locator("#overlay").evaluate((overlay) => overlay.remove());
    await expect(probePomReachability()).resolves.toBe(true);
  });

  it("keeps an obstructed root structurally present", async () => {
    const { observePomRoot } = await rootsOn(
      '<section id="root" style="width:200px;height:100px">Panel</section><div id="overlay" role="region" aria-label="overlay" style="position:fixed;inset:0;z-index:10"></div>'
    );
    await expect(observePomRoot()).resolves.toEqual({
      present: true,
      available: false,
      inTheWay: 'region "overlay"',
    });
  });

  it("uses modal opening order rather than DOM order", async () => {
    const { page, observePomRoot } = await rootsOn(
      '<dialog id="first"><button id="active">Confirm</button></dialog><dialog id="second"><button id="blocked">Earlier dialog</button></dialog>',
      { Active: "#active", Blocked: "#blocked" }
    );
    await page.evaluate(() => {
      document.querySelector<HTMLDialogElement>("#second")!.showModal();
      document.querySelector<HTMLDialogElement>("#first")!.showModal();
    });
    await expect(observePomRoot("Active")).resolves.toEqual({
      present: true,
      available: true,
    });
    await expect(observePomRoot("Blocked")).resolves.toEqual({
      present: true,
      available: false,
      inTheWay: 'button "Confirm"',
    });
    await page.evaluate(() =>
      document.querySelector<HTMLDialogElement>("#first")!.close()
    );
    await expect(observePomRoot("Blocked")).resolves.toEqual({
      present: true,
      available: true,
    });
  });

  it("lets a modal escape inherited inertness but respects inert inside it", async () => {
    const { page, observePomRoot } = await rootsOn(
      '<div inert><dialog id="modal"><section id="panel" aria-label="panel"><button id="root">Confirm</button></section></dialog></div>'
    );
    const modal = page.locator("#modal");
    await modal.evaluate((modal: HTMLDialogElement) => modal.showModal());
    await expect(observePomRoot()).resolves.toEqual({
      present: true,
      available: true,
    });
    await modal.evaluate((modal: HTMLDialogElement) => (modal.inert = true));
    await expect(observePomRoot()).resolves.toEqual({
      present: true,
      available: false,
      inTheWay: "dialog",
    });
    await modal.evaluate((modal: HTMLDialogElement) => (modal.inert = false));
    await page
      .locator("#panel")
      .evaluate((panel: HTMLElement) => (panel.inert = true));
    await expect(observePomRoot()).resolves.toEqual({
      present: true,
      available: false,
      inTheWay: 'region "panel"',
    });
  });

  it("rejects a fully clipped root even when HTML is hit", async () => {
    const { page, observePomRoot } = await rootsOn(
      '<button id="root" style="position:fixed;left:20px;top:20px;width:120px;height:80px;clip-path:inset(100%)">Clipped</button>'
    );
    expect(await page.locator("#root").isVisible()).toBe(true);
    expect(
      await page.evaluate(() => document.elementFromPoint(40, 40)?.id)
    ).not.toBe("root");
    await expect(observePomRoot()).resolves.toEqual({
      present: false,
      available: false,
    });
  });

  it("rejects a root clipped by circle(0)", async () => {
    const { observePomRoot } = await rootsOn(
      '<button id="root" style="position:fixed;left:20px;top:20px;width:120px;height:80px;clip-path:circle(0)">Clipped</button>'
    );
    await expect(observePomRoot()).resolves.toEqual({
      present: false,
      available: false,
    });
  });
});

describe("what is in the way of a present root a click would not reach", () => {
  it("names the last opened native modal the root is not in, over whatever covers it", async () => {
    const { page, observePomRoot: observeRoot } = await rootsOn(
      '<section id="root" style="width:200px;height:100px">Content</section><dialog id="first" aria-label="first"><button>First</button></dialog><dialog id="second" aria-label="second"><button>Second</button></dialog>'
    );
    await page.evaluate(() => {
      document.querySelector<HTMLDialogElement>("#first")!.showModal();
      document.querySelector<HTMLDialogElement>("#second")!.showModal();
    });

    expect(await observeRoot()).toEqual({
      present: true,
      available: false,
      inTheWay: 'dialog "second"',
    });
  });

  it("names a modal it hits over a root in an earlier modal by itself, not what holds it", async () => {
    const { page, observePomRoot: observeRoot } = await rootsOn(
      '<dialog id="lower"><section id="root" style="width:200px;height:100px">Content</section></dialog><div id="region" role="region" aria-label="region"><dialog id="upper" aria-label="upper" style="width:100vw;height:100vh;max-width:none;max-height:none;padding:0;border:0"></dialog></div>'
    );
    await page.evaluate(() => {
      document.querySelector<HTMLDialogElement>("#lower")!.showModal();
      document.querySelector<HTMLDialogElement>("#upper")!.showModal();
    });

    expect(await observeRoot()).toEqual({
      present: true,
      available: false,
      inTheWay: 'dialog "upper"',
    });
  });

  it("names nothing for a root inside the open modal", async () => {
    const { page, observePomRoot: observeRoot } = await rootsOn(
      '<dialog id="modal"><section id="root" style="width:200px;height:100px">Content</section></dialog>'
    );
    await page.evaluate(() =>
      document.querySelector<HTMLDialogElement>("#modal")!.showModal()
    );

    expect(await observeRoot()).toEqual({
      present: true,
      available: true,
    });
  });

  it("names what covers a root inside the open modal, not the modal", async () => {
    const { page, observePomRoot: observeRoot } = await rootsOn(
      '<dialog id="modal" aria-label="modal" style="width:300px;height:200px"><section id="root" style="width:200px;height:100px">Content</section><div id="cover" role="region" aria-label="cover" style="position:absolute;inset:0"></div></dialog>'
    );
    await page.evaluate(() =>
      document.querySelector<HTMLDialogElement>("#modal")!.showModal()
    );

    expect((await observeRoot()).inTheWay).toBe('region "cover"');
  });

  it("names the inert ancestor", async () => {
    const { observePomRoot: observeRoot } = await rootsOn(
      '<div id="wrapper" role="region" aria-label="wrapper" inert><section id="root" style="width:200px;height:100px">Content</section></div>'
    );

    expect(await observeRoot()).toEqual({
      present: true,
      available: false,
      inTheWay: 'region "wrapper"',
    });
  });

  it("names nothing when only the root's own ancestor with no role takes the click", async () => {
    const { observePomRoot: observeRoot } = await rootsOn(
      '<body style="pointer-events:none"><section id="root" style="width:200px;height:100px">Content</section></body>'
    );

    expect(await observeRoot()).toEqual({ present: true, available: false });
  });

  it("names the covering element inside an open shadow root", async () => {
    const { page, observePomRoot: observeRoot } = await rootsOn(
      '<section id="root" style="width:200px;height:100px">Content</section><div id="host" role="region" aria-label="host"></div>'
    );
    await page.locator("#host").evaluate((host) => {
      host.attachShadow({ mode: "open" }).innerHTML =
        '<div id="cover" style="position:fixed;inset:0;background:white"></div>';
    });

    // Walked up from the cover, which has no role, through the shadow root
    // to the host, which does not hold the root.
    expect((await observeRoot()).inTheWay).toBe('region "host"');
  });

  it("names what covers the part of a root the viewport shows when its centre is out of view", async () => {
    const { page, observePomRoot: observeRoot } = await rootsOn("");
    await page.evaluate(() => {
      document.documentElement.style.overflow = "hidden";
      const height = document.documentElement.clientHeight;
      document.body.insertAdjacentHTML(
        "beforeend",
        `<section id="root" style="position:absolute;left:0;top:${height - 50}px;width:200px;height:200px">Content</section><div id="footer" role="region" aria-label="footer" style="position:fixed;left:0;right:0;bottom:0;height:60px"></div>`
      );
    });

    expect(await observeRoot()).toEqual({
      present: true,
      available: false,
      inTheWay: 'region "footer"',
    });
  });

  it("keeps the root available when it is covered away from where a click would land", async () => {
    const { observePomRoot: observeRoot } = await rootsOn(
      '<section id="root" style="position:fixed;left:0;top:0;width:200px;height:200px">Content</section><div style="position:fixed;left:0;top:0;width:200px;height:80px;z-index:10"></div>'
    );

    expect(await observeRoot()).toEqual({
      present: true,
      available: true,
    });
  });

  it("names what covers where a click would land though most of the root is bare", async () => {
    const { observePomRoot: observeRoot } = await rootsOn(
      '<section id="root" style="position:fixed;left:0;top:0;width:200px;height:200px">Content</section><div id="cover" role="region" aria-label="cover" style="position:fixed;left:0;top:0;width:200px;height:120px;z-index:10"></div>'
    );

    expect(await observeRoot()).toEqual({
      present: true,
      available: false,
      inTheWay: 'region "cover"',
    });
  });

  const rows = '<div style="height:3000px"></div>';
  const target =
    '<section id="root" style="position:absolute;left:0;top:200px;width:200px;height:40px">Content</section>';
  const cover = (style: string) =>
    `<div role="region" aria-label="cover" style="background:white;${style}"></div>`;

  const scrolled = (selector: string, top: number) =>
    `<script>document.querySelector("${selector}").scrollTop = ${top}</script>`;

  // A scroll the user can make may bring the root out from under each, as
  // Playwright's click tries: only the call can tell.
  it.each([
    [
      "a fixed bar",
      `${rows}${target}${cover("position:fixed;left:0;right:0;top:180px;height:80px")}`,
    ],
    [
      "a fixed bar in an open shadow root",
      `${rows}${target}<div><template shadowrootmode="open">${cover("position:fixed;left:0;right:0;top:180px;height:80px")}</template></div>`,
    ],
    [
      "a stuck sticky header",
      `<div id="panel" style="height:300px;overflow:auto"><div style="position:sticky;top:0;height:0;z-index:1">${cover("height:240px")}</div>${rows}${target.replace("position:absolute;left:0;top:200px", "position:relative;margin-top:-3000px;top:300px")}</div>${scrolled("#panel", 100)}`,
    ],
    [
      "a bar outside the panel the root scrolls in",
      `<div style="position:relative"><div style="height:300px;overflow:auto"><div style="height:200px"></div><section id="root" style="width:200px;height:40px">Content</section>${rows}</div>${cover("position:absolute;left:0;right:0;top:180px;height:80px")}</div>`,
    ],
    [
      "a bar that is sticky itself, stuck in a panel",
      `<div id="panel" style="height:300px;overflow:auto">${cover("position:sticky;top:0;height:240px;z-index:1")}${rows}${target.replace("position:absolute;left:0;top:200px", "position:relative;margin-top:-3240px;top:300px")}</div>${scrolled("#panel", 100)}`,
    ],
    [
      "a fixed sidebar as tall as the viewport, on a page that scrolls sideways",
      `<div style="width:5000px;height:10px"></div>${target.replace("left:0", "left:1000px")}${cover("position:fixed;right:0;top:0;bottom:0;width:300px")}`,
    ],
    [
      "a fixed bar with ayme's own Inspector over both",
      `${rows}${target}${cover("position:fixed;left:0;right:0;top:180px;height:80px")}<div data-ayme-exclude style="position:fixed;inset:0"><style>[data-ayme-hit-test-through] { pointer-events: none !important }</style></div>`,
    ],
    [
      "a fixed bar in an excluded subtree that does not step aside",
      `${rows}${target}<div data-ayme-exclude>${cover("position:fixed;left:0;right:0;top:180px;height:80px")}</div>`,
    ],
    [
      "a stuck sticky footer on a page whose body hides what overflows sideways",
      `<style>body { overflow-x: hidden }</style>${target.replace("top:200px", "top:600px")}${rows}${cover("position:sticky;bottom:0;height:240px")}`,
    ],
    [
      "a fixed bar, sticky itself and not stuck yet",
      `<div style="height:200px"></div><section id="root" style="position:sticky;top:0;width:200px;height:40px">Content</section>${rows}${cover("position:fixed;left:0;right:0;top:180px;height:80px")}`,
    ],
    [
      "a fixed bar, in a sticky sidebar that is not stuck yet",
      `<div style="height:200px"></div><div style="position:sticky;top:0;width:200px"><section id="root" style="height:40px">Content</section></div>${rows}${cover("position:fixed;left:0;right:0;top:180px;height:80px")}`,
    ],
    [
      "a small fixed dialog, in a panel shorter than the root",
      `<div style="margin-top:300px;height:300px;overflow:auto"><section id="root" style="height:400px">Content</section>${rows}</div>${cover("position:fixed;left:0;right:0;top:420px;height:100px")}`,
    ],
    [
      "a small fixed dialog when it is as tall as the viewport, on a page with scroll padding",
      `<style>html { scroll-padding-top: 160px }</style><div style="height:1000px"></div><section id="root" style="height:3000px">Content</section>${cover("position:fixed;left:0;right:0;top:40%;height:20%")}${scrolled("html", 1500)}`,
    ],
  ])("offers a root under %s", async (_cover, body) => {
    const { observePomRoot: observeRoot } = await rootsOn(body);

    expect(await observeRoot()).toEqual({ present: true, available: true });
  });

  // No scroll brings the root out from under any of these.
  it.each([
    [
      "a fixed bar on a page that does not scroll",
      `${target}${cover("position:fixed;left:0;right:0;top:180px;height:80px")}`,
    ],
    [
      "a fixed sidebar as tall as the viewport, on a page that scrolls down only",
      `${rows}${target}${cover("position:fixed;left:0;top:0;bottom:0;width:300px")}`,
    ],
    [
      "a small fixed layer over a backdrop",
      `${rows}${target}<div style="position:fixed;inset:0"></div>${cover("position:fixed;left:0;top:180px;width:300px;height:80px")}`,
    ],
    [
      "a fixed bar over a cover that scrolls with the root",
      `${rows}${target}<div style="position:absolute;left:0;top:180px;width:300px;height:80px"></div>${cover("position:fixed;left:0;right:0;top:180px;height:80px")}`,
    ],
    [
      "a cover that scrolls with the root",
      `${rows}${target}${cover("position:absolute;left:0;top:180px;width:300px;height:80px")}`,
    ],
    [
      "a fixed bar when the root takes no pointer events",
      `${rows}<div style="pointer-events:none">${target}</div>${cover("position:fixed;left:0;right:0;top:180px;height:80px")}`,
    ],
    [
      "a fixed bar on a page whose body hides its overflow",
      `<style>body { overflow: hidden }</style>${rows}${target}${cover("position:fixed;left:0;right:0;top:180px;height:80px")}`,
    ],
    [
      "a stuck bar in a panel that does not scroll, on a page that does",
      `<div style="height:300px;overflow:auto">${cover("position:sticky;top:0;height:240px;z-index:1")}<section id="root" style="margin-top:-100px;height:40px">Content</section></div>${rows}`,
    ],
    [
      "a full-screen dialog half a pixel short",
      `${rows}${target}${cover("position:fixed;inset:0 0 0.5px")}`,
    ],
    [
      "a bar that sticks to the top only, in a panel that scrolls sideways only",
      `<div style="height:300px;overflow:auto">${cover("position:sticky;top:0;width:300px;height:240px;z-index:1")}<section id="root" style="margin-top:-100px;width:200px;height:40px">Content</section><div style="width:5000px;height:10px"></div></div>`,
    ],
    [
      "a cover in the sticky sidebar the root is in",
      `<div style="position:sticky;top:0;width:200px"><section id="root" style="height:40px">Content</section>${cover("position:absolute;inset:0")}</div>${rows}`,
    ],
    [
      "a small dialog when the root is as tall as the viewport",
      `<section id="root" style="height:3000px">Content</section>${cover("position:fixed;left:0;right:0;top:40%;height:20%")}`,
    ],
    [
      "a small dialog when the root is an inline element around a block as tall as the viewport",
      `<my-app id="root"><div style="height:3000px">Content</div></my-app>${cover("position:fixed;left:0;right:0;top:40%;height:20%")}`,
    ],
    [
      "a small dialog when the root is as wide as the viewport, on a page that scrolls sideways",
      `<section id="root" style="width:5000px;height:40px">Content</section>${cover("position:fixed;left:40%;width:20%;top:0;height:80px")}`,
    ],
    [
      "a fixed bar that a translated ancestor scrolls with the root",
      `${rows}${target}<div style="position:absolute;top:0;width:300px;translate:0 1px">${cover("position:fixed;left:0;right:0;top:180px;height:80px")}</div>`,
    ],
    [
      "a fixed bar that an ancestor with a backdrop filter scrolls with the root",
      `${rows}${target}<div style="position:absolute;top:0;width:300px;backdrop-filter:blur(1px)">${cover("position:fixed;left:0;right:0;top:180px;height:80px")}</div>`,
    ],
    [
      "a sheet over the lower half when the root is as tall as the viewport",
      `<section id="root" style="height:3000px">Content</section>${cover("position:fixed;left:0;right:0;top:50%;bottom:0")}`,
    ],
    [
      "a fixed bar when the root has no box of its own",
      `${rows}<div id="root" style="display:contents">${target.replace(' id="root"', "")}</div>${cover("position:fixed;left:0;right:0;top:180px;height:80px")}`,
    ],
    [
      "a cover as tall as the viewport, in a panel taller than it",
      `<div style="height:2000px;overflow:auto"><div style="height:200px"></div><section id="root" style="height:40px">Content</section>${rows}</div>${cover("position:fixed;inset:0")}`,
    ],
  ])("does not offer a root under %s", async (_cover, body) => {
    const { observePomRoot: observeRoot } = await rootsOn(body);

    expect(await observeRoot()).toEqual({
      present: true,
      available: false,
      inTheWay: 'region "cover"',
    });
  });

  // Without a doctype the root element is as tall as the page.
  it("does not offer a root under a full-screen dialog on a page in quirks mode", async () => {
    const page = await pageShowing("");
    await page.setContent(`${rows}${target}${cover("position:fixed;inset:0")}`);
    expect(await page.evaluate(() => document.compatMode)).toBe("BackCompat");
    const host = await hostOn(page, [rootedAt("Root", "#root")]);
    await observePageObjects(host);

    expect(rootFound(host, "Root")).toEqual({
      present: true,
      available: false,
      inTheWay: 'region "cover"',
    });
  });

  // No snapshot shows an excluded subtree, so the reason names nothing.
  it.each([
    ["a page that does not scroll", ""],
    ["a page that scrolls", rows],
  ])(
    "does not offer a root under an excluded subtree that does not step aside, on %s",
    async (_page, content) => {
      const { observePomRoot: observeRoot } = await rootsOn(
        `${content}${target}<div data-ayme-exclude style="position:fixed;inset:0"></div>`
      );

      expect(await observeRoot()).toEqual({ present: true, available: false });
    }
  );

  it("does not offer a root painted behind the panel it scrolls in", async () => {
    const { observePomRoot: observeRoot } = await rootsOn(
      `<div style="height:300px;overflow:auto;background:white">${target.replace("position:absolute", "position:relative;z-index:-1")}${rows}</div>`
    );

    expect(await observeRoot()).toEqual({ present: true, available: false });
  });
});
