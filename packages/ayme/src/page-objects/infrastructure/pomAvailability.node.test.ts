import { renderCompactStructuralNodeForest } from "@ayme-dev/core/structural-observation";
import { selectors, type Page } from "@playwright/test";
import { describe, expect, it, onTestFinished } from "vitest";

import {
  createNodeHost,
  inspectorPortOf,
  observePageObjects,
} from "../../internal";
import type {
  InspectorLook,
  InspectorState,
  PomComponentMemberManifest,
  PomManifest,
  ToolManifest,
} from "../../shared";
import { ayme as model } from "../domain";
import { rootOf, rooted } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  type NodeHost,
  pageObjectToolNames,
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";

// Which Page Objects a Node Host finds on a real page as its layout changes,
// and what its tool list and the page state an agent reads say about them.

useChromium();

const action = (methodName: string, toolName = methodName): ToolManifest => ({
  methodName: methodName.split(".").at(-1)!,
  toolName,
  description: methodName,
  parameters: [],
});
const child = (
  memberName: string,
  collection = false
): PomComponentMemberManifest => ({
  memberName,
  collection,
  kind: "component",
  access: "field",
  componentClassName: "Panel",
});
const root = () =>
  ({ memberName: "root", kind: "locator", access: "field" }) as const;
const manifest = (
  className: string,
  members: PomManifest["members"],
  tools: ToolManifest[] = []
): PomManifest => ({
  className,
  members,
  tools,
  components: [
    {
      className: "Panel",
      members: [{ memberName: "root", kind: "locator", access: "field" }],
      tools: [action("Panel.close")],
    },
  ],
});
/** The Page Object Tools the host lists available. */
/** The page state an agent reads, as the host's Inspector looks at it. */
async function lookAtPage(host: NodeHost) {
  const look = (await inspectorPortOf(host).request(
    "look",
    undefined
  )) as InspectorLook;
  return { look, text: renderCompactStructuralNodeForest(look.projected) };
}
/** The Page Object Root Marks the page state shows, in page order. */
const marks = async (host: NodeHost) =>
  [...(await lookAtPage(host)).text.matchAll(/\b(?:e\d+|s_\w+) ([A-Z]\w*)\b/g)]
    .map((match) => match[1])
    .filter((name) => name !== undefined);

describe("live Page Object availability", () => {
  it("distinguishes absent roots from present but obstructed roots", async () => {
    const page = await pageShowing(
      '<aside id="sidebar" style="display:none;width:240px;height:120px">Sidebar</aside>' +
        '<script>window.clicks = 0; document.getElementById("sidebar").addEventListener("click", () => window.clicks++)</script>'
    );
    class Shell {
      sidebar;
      constructor(page: Page) {
        this.sidebar = rooted(page.locator("#sidebar"), { close() {} });
      }
      open() {}
    }
    compiled(
      Shell,
      manifest("Shell", [child("sidebar")], [action("open", "Shell.open")])
    );
    const host = await hostOn(page, [Shell]);
    const sidebar = (style: string) =>
      page
        .locator("#sidebar")
        .evaluate(
          (element, style) => element.setAttribute("style", style),
          style
        );

    await observePageObjects(host);
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "Shell.open",
    ]);
    expect((await lookAtPage(host)).text).not.toContain("Panel");

    await sidebar("width:240px;height:120px");
    await observePageObjects(host);
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "Shell.open",
      "Panel.close",
    ]);
    expect((await lookAtPage(host)).text).toContain("Panel");

    await page.evaluate(() =>
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div id="overlay" style="position:fixed;inset:0;z-index:10"></div>'
      )
    );
    await observePageObjects(host);
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "Shell.open",
    ]);
    expect((await lookAtPage(host)).text).toContain("Panel");

    await page.evaluate(() => document.getElementById("overlay")!.remove());
    await sidebar(
      "position:fixed;left:0;top:0;width:240px;height:120px;transform:translateX(-100%)"
    );
    await observePageObjects(host);
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "Shell.open",
    ]);
    expect((await lookAtPage(host)).text).not.toContain("Panel");

    await sidebar("width:240px;height:120px");
    await observePageObjects(host);
    expect(pageObjectToolNames(host, { available: true })).toContain(
      "Panel.close"
    );
    expect((await lookAtPage(host)).text).toContain("Panel");
    await page.locator("#sidebar").evaluate((element) => element.remove());
    await observePageObjects(host);
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "Shell.open",
    ]);
    expect((await lookAtPage(host)).text).not.toContain("Panel");
    const state = (await inspectorPortOf(host).request(
      "getState",
      undefined
    )) as InspectorState;
    expect(state.pageObjects[0]?.manifest.components[0]?.tools).toHaveLength(1);
    expect(
      await page.evaluate(() => (window as { clicks?: number }).clicks)
    ).toBe(0);
  });

  it("refreshes direct page-state capture without publication", async () => {
    const page = await pageShowing('<aside id="sidebar">Sidebar</aside>');
    class Shell {
      sidebar;
      constructor(page: Page) {
        this.sidebar = rooted(page.locator("#sidebar"), { close() {} });
      }
    }
    compiled(Shell, manifest("Shell", [child("sidebar")]));
    const host = await hostOn(page, [Shell]);
    expect((await lookAtPage(host)).text).toContain("Panel");
    await page
      .locator("#sidebar")
      .evaluate((element) => (element.style.visibility = "hidden"));
    expect((await lookAtPage(host)).text).not.toContain("Panel");
    expect(pageObjectToolNames(host, { available: true })).toEqual([]);
  });

  it("omits a zero-width sidebar shell with an off-canvas panel", async () => {
    const page = await pageShowing(`
      <style>body { display:flex; min-height:100vh; width:100%; position:relative }</style>
      <div id="sidebar" data-state="collapsed" data-collapsible="offcanvas">
        <div style="position:relative;width:0"></div>
        <div style="position:absolute;inset-block:0;left:-256px;width:256px;display:flex">
          <button>Hidden profile</button>
        </div>
      </div>
      <main style="flex:1">Main content</main>
    `);
    class Sidebar {
      constructor(readonly page: Page) {}
      get root() {
        return this.page.locator("#sidebar");
      }
      open() {}
    }
    model({ root: rootOf })(Sidebar);
    compiled(
      Sidebar,
      manifest("Sidebar", [root()], [action("open", "Sidebar.open")])
    );
    const host = await hostOn(page, [Sidebar]);

    const state = await lookAtPage(host);
    expect(state.text).not.toContain("Hidden profile");
    expect(state.text).not.toContain("Sidebar");
    expect(state.text).toContain("Main content");
    expect(pageObjectToolNames(host, { available: true })).toEqual([]);
  });

  it("gates rooted page actions and preserves rootless actions", async () => {
    const page = await pageShowing('<section id="root">Page</section>');
    class Rooted {
      constructor(readonly page: Page) {}
      get root() {
        return this.page.locator("#root");
      }
      close() {}
    }
    model({ root: rootOf })(Rooted);
    class Rootless {
      open() {}
    }
    compiled(
      Rooted,
      manifest("Rooted", [root()], [action("close", "Rooted.close")])
    );
    compiled(
      Rootless,
      manifest("Rootless", [], [action("open", "Rootless.open")])
    );
    const host = createNodeHost(
      { page, pageObjects: [Rooted, Rootless] },
      selectors
    );
    onTestFinished(await host.start());
    // Started, but no observation has run yet.
    expect(pageObjectToolNames(host, { available: true })).toEqual([]);
    await observePageObjects(host);
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "Rooted.close",
      "Rootless.open",
    ]);
    expect(await marks(host)).toEqual(["Rooted"]);
    await page
      .locator("#root")
      .evaluate((element) => (element.style.display = "none"));
    await observePageObjects(host);
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "Rootless.open",
    ]);
  });

  it("keeps collection indices and publishes a shared tool only for available instances", async () => {
    const page = await pageShowing(
      '<section id="first" hidden>First</section><section id="second">Second</section>'
    );
    class Shell {
      panels;
      constructor(page: Page) {
        this.panels = ["first", "second"].map((id) =>
          rooted(page.locator(`#${id}`), { close() {} })
        );
      }
    }
    compiled(Shell, manifest("Shell", [child("panels", true)]));
    const host = await hostOn(page, [Shell]);
    await observePageObjects(host);
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "Panel.close",
    ]);
    expect(await marks(host)).toEqual(["Panel"]);
    await page
      .locator("#second")
      .evaluate((element) => element.setAttribute("hidden", ""));
    await observePageObjects(host);
    expect(pageObjectToolNames(host, { available: true })).toEqual([]);
    expect(await marks(host)).toEqual([]);
  });

  it("updates availability after layout events without a DOM mutation", async () => {
    const page = await pageShowing(
      '<style id="availability-style">#sidebar { visibility: visible; }</style><aside id="sidebar">Sidebar</aside>'
    );
    class Shell {
      sidebar;
      constructor(page: Page) {
        this.sidebar = rooted(page.locator("#sidebar"), { close() {} });
      }
    }
    compiled(Shell, manifest("Shell", [child("sidebar")]));
    const host = await hostOn(page, [Shell]);
    await expect
      .poll(() => pageObjectToolNames(host, { available: true }))
      .toEqual(["Panel.close"]);
    const restyle = (visibility: string, event: string) =>
      page.evaluate(
        ([visibility, event]) => {
          const rule = document.querySelector<HTMLStyleElement>(
            "#availability-style"
          )!.sheet!.cssRules[0] as CSSStyleRule;
          rule.style.visibility = visibility;
          const computed = getComputedStyle(
            document.getElementById("sidebar")!
          ).visibility;
          window.dispatchEvent(new Event(event));
          return computed;
        },
        [visibility, event] as const
      );
    expect(await restyle("hidden", "resize")).toBe("hidden");
    await expect
      .poll(() => pageObjectToolNames(host, { available: true }))
      .toEqual([]);
    await restyle("visible", "transitionend");
    await expect
      .poll(() => pageObjectToolNames(host, { available: true }))
      .toEqual(["Panel.close"]);
  });

  it("does not publish a disposed registration after its async observation completes", async () => {
    const page = await pageShowing('<section id="root">Panel</section>');
    let release!: () => void;
    let started!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The observation is inside the member when the registration goes.
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    class Shell {
      constructor(readonly page: Page) {}
      async panels() {
        started();
        await pending;
        return [rooted(this.page.locator("#root"), { close() {} })];
      }
    }
    compiled(
      Shell,
      manifest("Shell", [{ ...child("panels", true), access: "method" }])
    );
    const host = await hostOn(page, []);
    host.pom.register(Shell);
    const probe = observePageObjects(host);
    await entered;
    host.pom.unregister(Shell);
    release();
    await probe;
    expect(pageObjectToolNames(host, { available: true })).toEqual([]);
    expect(await marks(host)).toEqual([]);
  });

  it("lets a new runtime observe while a disposed runtime still has a pending member", async () => {
    const page = await pageShowing('<section id="root">Panel</section>');
    let release!: () => void;
    let started!: () => void;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const entered = new Promise<void>((resolve) => {
      started = resolve;
    });
    class SlowShell {
      constructor(readonly page: Page) {}
      async panels() {
        started();
        await pending;
        return [rooted(this.page.locator("#root"), { close() {} })];
      }
    }
    compiled(
      SlowShell,
      manifest("SlowShell", [{ ...child("panels", true), access: "method" }])
    );
    const previous = createNodeHost(
      { page, pageObjects: [SlowShell] },
      selectors
    );
    const stopPrevious = await previous.start();
    onTestFinished(stopPrevious);
    const previousProbe = observePageObjects(previous);
    await entered;
    stopPrevious();
    class FreshShell {
      constructor(readonly page: Page) {}
      get root() {
        return this.page.locator("#root");
      }
      close() {}
    }
    model({ root: rootOf })(FreshShell);
    compiled(
      FreshShell,
      manifest("FreshShell", [root()], [action("close", "FreshShell.close")])
    );
    const host = await hostOn(page, [FreshShell]);
    try {
      await expect
        .poll(() => pageObjectToolNames(host, { available: true }))
        .toEqual(["FreshShell.close"]);
    } finally {
      release();
      await previousProbe;
    }
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "FreshShell.close",
    ]);
    expect(await marks(host)).toEqual(["FreshShell"]);
  });

  it("omits an off-canvas subtree and its refs, then restores it when opened", async () => {
    const page = await pageShowing(
      '<aside id="sidebar" style="width:240px;height:120px">SIDEBAR CONTENT <button>Sidebar action</button></aside><main>MAIN CONTENT</main>'
    );
    class Shell {
      sidebar;
      constructor(page: Page) {
        this.sidebar = rooted(page.locator("#sidebar"), { close() {} });
      }
    }
    compiled(Shell, manifest("Shell", [child("sidebar")]));
    const host = await hostOn(page, [Shell]);
    const before = await lookAtPage(host);
    const ref = before.text.match(/(e\d+|s_\w+) Panel/)?.[1];
    expect(ref).toBeDefined();
    await page.locator("#sidebar").evaluate((sidebar) => {
      sidebar.style.cssText =
        "position:fixed;left:0;top:0;width:240px;height:120px;transform:translateX(-100%)";
    });
    const hidden = await lookAtPage(host);
    expect(hidden.text).not.toContain("SIDEBAR CONTENT");
    expect(hidden.text).not.toContain("Sidebar action");
    expect(hidden.text).not.toContain("Panel");
    expect(hidden.text).toContain("MAIN CONTENT");
    expect(hidden.look.refs).not.toContain(ref);
    expect(pageObjectToolNames(host, { available: true })).toEqual([]);
    await page
      .locator("#sidebar")
      .evaluate((sidebar) => (sidebar.style.transform = "none"));
    const restored = await lookAtPage(host);
    expect(restored.text).toContain("SIDEBAR CONTENT");
    expect(restored.text).toContain("Panel");
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "Panel.close",
    ]);
  });

  it("keeps modal-blocked content and Page Object Root Marks while removing only its tools", async () => {
    const page = await pageShowing(
      '<section id="background">BACKGROUND CONTENT <button>Background action</button></section><dialog id="first"><button>Active confirmation</button></dialog><dialog id="second"><button>Earlier dialog</button></dialog>'
    );
    class Shell {
      background;
      first;
      second;
      constructor(page: Page) {
        this.background = rooted(page.locator("#background"), { close() {} });
        this.first = rooted(page.locator("#first"), { close() {} });
        this.second = rooted(page.locator("#second"), { close() {} });
      }
    }
    compiled(
      Shell,
      manifest("Shell", [child("background"), child("first"), child("second")])
    );
    const host = await hostOn(page, [Shell]);
    const dialog = (id: string, change: "showModal" | "close") =>
      page
        .locator(`#${id}`)
        .evaluate(
          (element, change) => (element as HTMLDialogElement)[change](),
          change
        );
    await dialog("second", "showModal");
    await dialog("first", "showModal");
    const state = await lookAtPage(host);
    for (const content of ["BACKGROUND CONTENT", "Background action", "Panel"])
      expect(state.text).toContain(content);
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "Panel.close",
    ]);
    await dialog("first", "close");
    await observePageObjects(host);
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "Panel.close",
    ]);
    await dialog("second", "close");
    await observePageObjects(host);
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "Panel.close",
    ]);
  });

  it("excludes fully clipped POM content from the structural tree", async () => {
    const page = await pageShowing(
      '<section id="root" style="position:fixed;left:0;top:0;width:200px;height:100px;clip-path:inset(100%)">CLIPPED CONTENT <button>Clipped action</button></section><main>MAIN CONTENT</main>'
    );
    class Clipped {
      constructor(readonly page: Page) {}
      get root() {
        return this.page.locator("#root");
      }
      close() {}
    }
    model({ root: rootOf })(Clipped);
    compiled(
      Clipped,
      manifest("Clipped", [root()], [action("close", "Clipped.close")])
    );
    const host = await hostOn(page, [Clipped]);
    const state = await lookAtPage(host);
    expect(state.text).not.toContain("CLIPPED CONTENT");
    expect(state.text).not.toContain("Clipped action");
    expect(state.text).toContain("MAIN CONTENT");
    expect(pageObjectToolNames(host, { available: true })).toEqual([]);
  });

  it("excludes circle-clipped POM content and tools", async () => {
    const page = await pageShowing(
      '<section id="root" style="clip-path:circle(0)">CLIPPED CONTENT</section><main>MAIN CONTENT</main>'
    );
    class Clipped {
      constructor(readonly page: Page) {}
      get root() {
        return this.page.locator("#root");
      }
      close() {}
    }
    model({ root: rootOf })(Clipped);
    compiled(
      Clipped,
      manifest("Clipped", [root()], [action("close", "Clipped.close")])
    );
    const host = await hostOn(page, [Clipped]);
    const state = await lookAtPage(host);
    expect(state.text).not.toContain("CLIPPED CONTENT");
    expect(state.text).toContain("MAIN CONTENT");
    expect(pageObjectToolNames(host, { available: true })).toEqual([]);
  });

  it("captures and publishes while unrelated content keeps changing", async () => {
    const page = await pageShowing(
      '<section id="root">Panel</section><span id="ticker"></span>'
    );
    class SlowShell {
      constructor(readonly page: Page) {}
      async panels() {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return [rooted(this.page.locator("#root"), { close() {} })];
      }
    }
    compiled(
      SlowShell,
      manifest("SlowShell", [{ ...child("panels", true), access: "method" }])
    );
    const host = await hostOn(page, [SlowShell]);
    await page.evaluate(() => {
      const ticker = document.getElementById("ticker")!;
      let ticks = 0;
      (window as { ticker?: number }).ticker = window.setInterval(() => {
        ticker.textContent = String(++ticks);
      }, 5);
    });
    let completed = false;
    const result = Promise.all([
      observePageObjects(host),
      lookAtPage(host),
    ]).then((value) => {
      completed = true;
      return value;
    });
    try {
      await expect.poll(() => completed).toBe(true);
      const [, state] = await result;
      expect(
        Number(await page.locator("#ticker").textContent())
      ).toBeGreaterThan(0);
      expect(state.text).toContain("Panel");
      expect(pageObjectToolNames(host, { available: true })).toEqual([
        "Panel.close",
      ]);
    } finally {
      await page.evaluate(() =>
        clearInterval((window as { ticker?: number }).ticker)
      );
    }
  });

  it("retains scroll-reachable content, marks and tools without scrolling", async () => {
    const page = await pageShowing(
      '<div style="height:2000px"></div><section id="root">BELOW FOLD CONTENT</section>'
    );
    class BelowFold {
      constructor(readonly page: Page) {}
      get root() {
        return this.page.locator("#root");
      }
      close() {}
    }
    model({ root: rootOf })(BelowFold);
    compiled(
      BelowFold,
      manifest("BelowFold", [root()], [action("close", "BelowFold.close")])
    );
    const host = await hostOn(page, [BelowFold]);
    const scroll = () => page.evaluate(() => [window.scrollX, window.scrollY]);
    const before = await scroll();
    const state = await lookAtPage(host);
    expect(state.text).toContain("BELOW FOLD CONTENT");
    expect(state.text).toContain("BelowFold");
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "BelowFold.close",
    ]);
    expect(await scroll()).toEqual(before);
  });

  it("retains a present modal inside a non-present POM wrapper", async () => {
    const page = await pageShowing(
      '<div id="wrapper" inert><dialog id="modal"><button>Confirm</button></dialog></div>'
    );
    class Shell {
      dialog;
      constructor(readonly page: Page) {
        this.dialog = rooted(page.locator("#modal"), { close() {} });
      }
      get root() {
        return this.page.locator("#wrapper");
      }
    }
    model({ root: rootOf })(Shell);
    compiled(Shell, manifest("Shell", [child("dialog")]));
    const host = await hostOn(page, [Shell]);
    await page
      .locator("#modal")
      .evaluate((modal) => (modal as HTMLDialogElement).showModal());
    const state = await lookAtPage(host);
    expect(state.text).toContain("Panel");
    expect(state.text).toContain("Confirm");
    expect(pageObjectToolNames(host, { available: true })).toEqual([
      "Panel.close",
    ]);
  });
});
