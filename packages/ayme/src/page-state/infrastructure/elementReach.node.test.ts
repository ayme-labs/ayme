import type { Locator, Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { observePageObjects } from "../../internal";
import { ayme } from "../../page-objects/domain";
import { errorText } from "../../shared";
import { rootOf } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageObjectTree,
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";

// A modal library such as Radix hides the rest of the page from assistive
// technology and turns off its pointer events; a root out of view there is
// refused where it is, before the call's own scroll.

useChromium();

class Row {
  readonly root: Locator;
  constructor(page: Page) {
    this.root = page.locator("#row");
  }
  open() {}
}
ayme({ root: rootOf })(Row);
compiled(Row, {
  className: "Row",
  members: [{ memberName: "root", kind: "locator", access: "field" }],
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
  /** A page whose modal layer covers `row`, scrolled out of view, and the
   * answer to an agent's call of `Row.open` on it. */
  async function callBehindLayer(row: string, shadow?: string) {
    const page = await pageShowing(`
      <div id="app" aria-hidden="true">
        <div style="height: 3000px"></div>
        ${row}
      </div>
      <div role="menu" style="position: fixed; top: 0; pointer-events: auto">Menu</div>
      <style>body { pointer-events: none }</style>
      <script>
        const shadow = ${JSON.stringify(shadow ?? null)};
        if (shadow)
          document.querySelector("#row").attachShadow({ mode: "open" }).innerHTML = shadow;
      </script>`);
    const host = await hostOn(page, [Row]);
    await observePageObjects(host);
    const id = /Row (po\d+)/.exec(await pageObjectTree(host))?.[1];
    const answer = await host.tools
      .run("Row.open", { id } as never)
      .then(() => "no error", errorText);
    return { answer, scrollY: await page.evaluate(() => window.scrollY), id };
  }

  it("refuses it under the tool's name without scrolling", async () => {
    const { answer, scrollY, id } = await callBehindLayer(
      '<section id="row">Row</section>'
    );

    expect(answer).toBe(
      `RuntimeStateError: Row "${id}" is unavailable: a click would not reach it.`
    );
    expect(scrollY).toBe(0);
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
