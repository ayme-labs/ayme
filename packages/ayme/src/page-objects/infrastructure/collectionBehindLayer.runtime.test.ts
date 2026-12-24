import type { Page } from "@playwright/test";
import { describe, expect, it, vi } from "vitest";

import { observePageObjects } from "../../internal";
import type { PomManifest } from "../../shared";
import { errorText } from "../../shared";
import { ayme as model } from "../domain";
import { rooted } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  idInTree,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// A collection whose items a modal layer hides, as a Node Host lists its
// tool and runs it.

useChromium();

// A modal menu as Radix opens one: the rest of the page is hidden from
// assistive technology and takes no pointer events, while the menu, a
// sibling of the page's content, still does. Rows 1 and 2 are scrolled out
// of the list's view.
const ROWS_UNDER_A_MODAL_MENU = `
  <style>body { margin: 0 }</style>
  <div id="app">
    <ul id="list" style="margin: 0; height: 200px; overflow: auto">
      <li id="row-0" style="height: 60px">Row 0</li>
      <li style="height: 3000px"></li>
      <li id="row-1" style="height: 60px">Row 1</li>
      <li id="row-2" style="height: 60px">Row 2</li>
    </ul>
  </div>
  <div id="menu" role="menu" style="position: fixed; top: 0; right: 0; pointer-events: auto">
    <div role="menuitem">Duplicate</div>
  </div>
`;

const openModalMenu = (page: Page) =>
  page.evaluate(() => {
    document.body.style.pointerEvents = "none";
    document.querySelector("#app")!.setAttribute("aria-hidden", "true");
  });

const manifest: PomManifest = {
  className: "ListPage",
  tools: [],
  members: [
    {
      memberName: "rows",
      kind: "component",
      access: "field",
      componentClassName: "Row",
      collection: true,
    },
  ],
  components: [
    {
      className: "Row",
      members: [
        {
          memberName: "root",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
      tools: [
        {
          methodName: "open",
          toolName: "Row.open",
          description: "Open this row.",
          parameters: [],
          returnPoms: [],
        },
      ],
    },
  ],
};

const scrolled = (page: Page) =>
  page.evaluate(() => ({
    page: window.scrollY,
    list: document.querySelector("#list")!.scrollTop,
  }));

describe("a collection whose items are all behind a modal layer", () => {
  /** The list registered and observed, with the menu not yet open. */
  async function setUp() {
    const page = await pageShowing(ROWS_UNDER_A_MODAL_MENU);
    const opened = [vi.fn(), vi.fn(), vi.fn()];
    // Armed, the next read of the page opens the menu while it reads.
    let menuOnNextRead = false;
    class ListPage {
      readonly rows;
      constructor(page: Page) {
        this.rows = [0, 1, 2].map((i) =>
          rooted(page.locator(`#row-${i}`), { open: opened[i]! })
        );
      }
    }
    model({
      present: async () => {
        if (menuOnNextRead) {
          menuOnNextRead = false;
          await openModalMenu(page);
        }
        return true;
      },
    })(ListPage);
    compiled(ListPage, manifest);
    const host = await hostOn(page, [ListPage]);
    await observePageObjects(host);
    const ids = await Promise.all(
      [0, 1, 2].map((i) => idInTree(host, "Row", i))
    );
    const openMenuOnNextRead = () => {
      menuOnNextRead = true;
    };
    return { page, host, opened, ids, openMenuOnNextRead };
  }

  /** The collection's tool as the last observation listed it. */
  function listedOpen(host: NodeHost) {
    const listed = host.tools.list().find(({ name }) => name === "Row.open");
    if (!listed) throw new Error("Expected Row.open.");
    return listed;
  }

  async function observedOpen(host: NodeHost) {
    await observePageObjects(host);
    return listedOpen(host);
  }

  it("lists the collection's tool unavailable, with items out of view, at every observation", async () => {
    const { page, host } = await setUp();
    await openModalMenu(page);
    for (let observation = 0; observation < 3; observation++) {
      const { available, reason } = await observedOpen(host);
      expect({ available, reason }).toEqual({
        available: false,
        reason: "a click would not reach it",
      });
    }
    expect(await scrolled(page)).toEqual({ page: 0, list: 0 });
  });

  // The menu opens after the observation that listed the tool. A Node Host's
  // Run reads the page before the call, so that read or the call finds it.
  it("refuses a call on an item out of view without scrolling, naming the tool called", async () => {
    const { page, host, opened, ids, openMenuOnNextRead } = await setUp();
    expect(listedOpen(host).available).toBe(true);
    // Application code's call takes its tool as the last observation listed
    // it, available; the menu opens during the Run's first read, after that,
    // so the call-time check is what refuses it.
    openMenuOnNextRead();
    const error = await host.tools
      .run("Row.open", { id: ids[2] })
      .then(() => "no error", errorText);

    // In the way is the page's content the layer hid, as for an inert
    // one: a div hidden from the accessibility tree, with no role to name.
    expect(error).toMatch(
      /^RuntimeStateError: Row "po\d+" is unavailable: a click would not reach it\.$/
    );
    expect(await scrolled(page)).toEqual({ page: 0, list: 0 });
    expect(opened[2]).not.toHaveBeenCalled();
    // The read opened the menu: it was not open when the tool was taken.
    expect(await page.evaluate(() => document.body.style.pointerEvents)).toBe(
      "none"
    );
  });

  it("refuses a call on an item in view, naming the tool called", async () => {
    const { page, host, opened, ids } = await setUp();
    await openModalMenu(page);
    const error = await host.tools
      .run("Row.open", { id: ids[0] })
      .then(() => "no error", errorText);

    expect(error).toMatch(
      /^RuntimeStateError: Row "po\d+" is unavailable: a click would not reach it\.$/
    );
    expect(opened[0]).not.toHaveBeenCalled();
  });

  // Without a layer an item out of view is listed available and tested once
  // the call has scrolled to it (ADR-0062); a cover over the list's view then
  // refuses it there.
  it("refuses a call on an item covered where its scroll lands, naming the tool called", async () => {
    const { page, host, opened, ids } = await setUp();
    await page.evaluate(() =>
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div style="position: fixed; inset: 0 0 auto 0; height: 200px"></div>'
      )
    );
    expect((await observedOpen(host)).available).toBe(true);
    const error = await host.tools
      .run("Row.open", { id: ids[2] })
      .then(() => "no error", errorText);

    expect(error).toBe(
      `RuntimeStateError: Row "${ids[2]}" is unavailable: a click would not reach it.`
    );
    expect((await scrolled(page)).list).toBeGreaterThan(0);
    expect(opened[2]).not.toHaveBeenCalled();
  });

  it("keeps an item out of view available when part of it takes pointer events again", async () => {
    const { page, host } = await setUp();
    await page
      .locator("#row-2")
      .evaluate(
        (row) =>
          (row.innerHTML = '<span style="pointer-events: auto">Row 2</span>')
      );
    await openModalMenu(page);
    expect((await observedOpen(host)).available).toBe(true);
  });

  it("keeps an item out of view available when no layer is open", async () => {
    const { page, host } = await setUp();
    await page.locator("#row-0").evaluate((row) => row.remove());
    expect((await observedOpen(host)).available).toBe(true);
  });
});
