import type { Locator, Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { observePageObjects } from "../../internal";
import { ayme } from "../../page-objects/domain";
import { errorText } from "../../shared";
import { rootOf } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  idInTree,
} from "../../../testing/nodeHost.testSupport";

// A modal library such as Radix hides the rest of the page from assistive
// technology and turns off its pointer events; a root out of view there is
// refused where it is, before the call's own scroll.

useChromium();

/** Set by a test: what the next read of the page does first, once. */
let onNextRead: (() => Promise<void>) | undefined;
/** How many times `Row.open` ran. */
let opened = 0;

class Row {
  readonly root: Locator;
  constructor(page: Page) {
    this.root = page.locator("#row");
  }
  open() {
    opened += 1;
  }
}
ayme({
  root: rootOf,
  // Asked at every read of the page, so it can change the page inside one.
  present: async () => {
    const change = onNextRead;
    onNextRead = undefined;
    await change?.();
    return true;
  },
})(Row);
compiled(Row, {
  className: "Row",
  members: [
    { memberName: "root", kind: "locator", access: "field", collection: false },
  ],
  tools: [
    {
      methodName: "open",
      toolName: "Row.open",
      description: "Open the row.",
      parameters: [],
    },
  ],
  components: [],
});

describe("a call on a Page Object Root out of view behind a modal layer", () => {
  /** The modal layer: the app hidden from assistive technology, the page
   * taking no pointer events but the menu's. */
  const openLayer = (page: Page) =>
    page.evaluate(() => {
      document.querySelector("#app")!.setAttribute("aria-hidden", "true");
      document.body.style.pointerEvents = "none";
    });

  /** A page whose `row` is scrolled out of view, with the modal layer open
   * unless `layerOpen` is false, and a started host that has observed it. */
  async function rowOutOfView(row: string, shadow?: string, layerOpen = true) {
    opened = 0;
    onNextRead = undefined;
    const page = await pageShowing(`
      <div id="app">
        <div style="height: 3000px"></div>
        ${row}
      </div>
      <div role="menu" style="position: fixed; top: 0; pointer-events: auto">Menu</div>
      <script>
        const shadow = ${JSON.stringify(shadow ?? null)};
        if (shadow)
          document.querySelector("#row").attachShadow({ mode: "open" }).innerHTML = shadow;
      </script>`);
    if (layerOpen) await openLayer(page);
    const host = await hostOn(page, [Row]);
    await observePageObjects(host);
    const id = await idInTree(host, "Row");
    return { page, host, id };
  }

  /** The answer to application code's call of `Row.open`, and the scroll after it. */
  async function callOpen({
    page,
    host,
    id,
  }: Awaited<ReturnType<typeof rowOutOfView>>) {
    const answer = await host.tools
      .run("Row.open", { id } as never)
      .then(() => "no error", errorText);
    return { answer, scrollY: await page.evaluate(() => window.scrollY) };
  }

  /** The answer to a call on `row` behind the layer, which is open from the start. */
  async function callBehindLayer(row: string, shadow?: string) {
    return callOpen(await rowOutOfView(row, shadow));
  }

  it("refuses it at the call, naming its Page Object, without scrolling", async () => {
    const started = await rowOutOfView(
      '<section id="row">Row</section>',
      undefined,
      false
    );
    // Application code's call takes the tool as the last observation listed
    // it, available. The layer opens during the Run's own read of the page,
    // after that, so the Host's check at the call is what refuses it.
    expect(
      started.host.tools.list().find(({ name }) => name === "Row.open")
    ).toMatchObject({ available: true });
    onNextRead = () => openLayer(started.page);

    const { answer, scrollY } = await callOpen(started);

    expect(answer).toBe(
      `RuntimeStateError: Row "${started.id}" is unavailable: a click would not reach it.`
    );
    expect(scrollY).toBe(0);
    expect(opened).toBe(0);
    // The read opened the layer: it was not open when the tool was taken.
    expect(onNextRead).toBeUndefined();
  });

  it("leaves it to the hit test after the scroll when part of it takes pointer events again", async () => {
    const { answer, scrollY } = await callBehindLayer(
      '<section id="row"><button style="pointer-events: auto; width: 100%">Row</button></section>'
    );

    expect(answer).toBe("no error");
    expect(scrollY).toBeGreaterThan(0);
  });

  it("leaves it to the hit test after the scroll when its shadow content takes pointer events again", async () => {
    const { answer, scrollY } = await callBehindLayer(
      '<section id="row"></section>',
      '<button style="pointer-events: auto; width: 100%">Row</button>'
    );

    expect(answer).toBe("no error");
    expect(scrollY).toBeGreaterThan(0);
  });
});
