import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { observePageObjects } from "../../internal";
import {
  agentCall,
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

  it("waits for changes inside an open shadow root, and answers with the last", async () => {
    const page = await pageShowing(`<button id="button">Press</button>
      <section id="widget"></section><script>
      const root = document.querySelector("#widget").attachShadow({ mode: "open" });
      root.innerHTML = '<p id="status">Idle</p>';
      document.querySelector("#button").addEventListener("click", () => {
        const status = root.querySelector("#status");
        setTimeout(() => (status.textContent = "Loading"), 150);
        setTimeout(() => (status.textContent = "Saving"), 300);
        setTimeout(() => (status.textContent = "Saved"), 450);
      });
    </script>`);
    const StatusPage = compiled(
      class StatusPage {
        status;
        constructor(readonly page: Page) {
          this.status = page.locator("#status");
        }
        async press() {
          await this.page.locator("#button").click();
        }
      },
      {
        className: "StatusPage",
        members: [
          {
            memberName: "status",
            kind: "locator",
            access: "field",
            collection: false,
          },
        ],
        components: [],
        tools: [
          {
            methodName: "press",
            toolName: "StatusPage.press",
            description: "Press the button.",
            parameters: [],
            returnPoms: [],
          },
        ],
      }
    );
    const ayme = await hostOn(page, [StatusPage]);
    await observePageObjects(ayme);

    expect(await agentCall(ayme, "StatusPage.press", {})).toEqual({
      settled: true,
      changes: "StatusPage\n  status: paragraph: Idle → Saved",
    });
  });
});
