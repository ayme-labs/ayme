import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { observePageObjects } from "../../internal";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";

// The Settled Page wait a Page Object Action's answer reports: the page's
// changes after the action are waited for, up to a limit.

useChromium();

const ButtonPage = compiled(
  class ButtonPage {
    constructor(readonly page: Page) {}
    async press() {
      await this.page.locator("#button").click();
    }
  },
  {
    className: "ButtonPage",
    members: [],
    components: [],
    tools: [
      {
        methodName: "press",
        toolName: "ButtonPage.press",
        description: "Press the button.",
        parameters: [],
        returnPoms: [],
      },
    ],
  }
);

/** Runs `ButtonPage.press`, which clicks `#button`, as an agent's call. */
async function pressButton(page: Page): Promise<unknown> {
  const ayme = await hostOn(page, [ButtonPage]);
  await observePageObjects(ayme);
  return ayme.tools.run("ButtonPage.press", {});
}

describe("A Page Object Action's Settled Page wait", () => {
  it("waits for a delayed change to an attribute alone before it answers settled", async () => {
    const page = await pageShowing(`<button id="button">Press</button><script>
      const button = document.querySelector("#button");
      button.addEventListener("click", () => {
        setTimeout(() => button.setAttribute("aria-label", "One"), 150);
        setTimeout(() => button.setAttribute("aria-label", "Two"), 300);
      });
    </script>`);

    const answer = await pressButton(page);

    expect(answer).toEqual({ settled: true });
    expect(await page.locator("#button").getAttribute("aria-label")).toBe(
      "Two"
    );
  });

  it("answers not settled when the page never stops changing", async () => {
    const page = await pageShowing(`<button id="button">Press</button><script>
      document.querySelector("#button").addEventListener("click", () => {
        setInterval(() => {
          const marker = document.createElement("span");
          marker.textContent = "x";
          document.body.append(marker);
        }, 50);
      });
    </script>`);

    expect(await pressButton(page)).toEqual({ settled: false });
  });
});
