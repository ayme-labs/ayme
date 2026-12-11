import type { Page } from "@playwright/test";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { createPage } from "../../page-objects/infrastructure";
import { assertReachable, refsOfLocator } from "./elementReach";
import { errorText } from "../../shared";
import { geometryReach } from "./reachMeasurement";
import { registerRefSelectorEngine } from "./refSelectorEngine";

// A modal library such as Radix hides the rest of the page from assistive
// technology and turns off its pointer events; a root out of view there is
// refused where it is, before the call's own scroll.
describe("a call on a Page Object Root out of view behind a modal layer, in Chromium", () => {
  // The call's own scroll reaches the root through `ayme-ref`, as a started
  // runtime's does.
  beforeAll(registerRefSelectorEngine);

  afterEach(() => {
    document.body.innerHTML = "";
    document.body.removeAttribute("style");
    window.scrollTo(0, 0);
  });

  function openLayerOver(root: string) {
    document.body.innerHTML = `
      <div id="app">
        <div style="height: 3000px"></div>
        ${root}
      </div>
      <div role="menu" style="position: fixed; top: 0; pointer-events: auto">Menu</div>
    `;
    document.body.style.pointerEvents = "none";
    document.querySelector("#app")!.setAttribute("aria-hidden", "true");
  }

  /** The ref of the row the page names, which no capture has named yet. */
  async function rowRef(page: Page) {
    return (await refsOfLocator(page, page.locator("#row")))[0]!;
  }

  it("refuses it under the tool's name without scrolling", async () => {
    openLayerOver('<section id="row">Row</section>');
    const page = createPage();
    const error = await assertReachable(
      geometryReach,
      page,
      "Row.open",
      await rowRef(page)
    ).then(() => "no error", errorText);

    expect(error).toBe(
      "RuntimeStateError: Row.open is unavailable: a click would not reach it."
    );
    expect(window.scrollY).toBe(0);
  });

  it("leaves it to the hit test after the scroll when part of it takes pointer events again", async () => {
    openLayerOver(
      '<section id="row"><button style="pointer-events: auto; width: 100%">Row</button></section>'
    );
    const page = createPage();
    await assertReachable(geometryReach, page, "Row.open", await rowRef(page));
    expect(window.scrollY).toBeGreaterThan(0);
  });

  it("leaves it to the hit test after the scroll when its shadow content takes pointer events again", async () => {
    openLayerOver('<section id="row"></section>');
    document.querySelector("#row")!.attachShadow({ mode: "open" }).innerHTML =
      '<button style="pointer-events: auto; width: 100%">Row</button>';
    const page = createPage();
    await assertReachable(geometryReach, page, "Row.open", await rowRef(page));
    expect(window.scrollY).toBeGreaterThan(0);
  });
});
