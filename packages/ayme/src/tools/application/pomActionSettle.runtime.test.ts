import type { EventEmitter } from "node:events";

import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { observePageObjects } from "../../internal";
import { rooted } from "../../../testing/pomRoot.testSupport";
import {
  action,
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

  describe("while the page moves", () => {
    const items = ["Rename", "Share", "Delete"]
      .map((name) => `<li><span>${name}</span></li>`)
      .join("");

    /** Opens a menu whose items a "Menu" button's click brings, and answers as an agent gets it. */
    async function openMenu(html: string): Promise<unknown> {
      const page = await pageShowing(`<style>
        @keyframes grow { from { height: 0 } }
        @keyframes turn { to { transform: rotate(360deg) } }
        ul { margin: 0; padding: 0; height: 0; overflow: hidden }
        ul.open { height: 120px }
        li { height: 40px }
      </style><button>Menu</button>${html}`);
      class MenuPage {
        constructor(readonly page: Page) {}
        get items() {
          return [0, 1, 2].map((index) => {
            const root = this.page.locator("li").nth(index);
            return rooted(root, { name: root.locator("span") });
          });
        }
        async open() {
          await this.page.locator("button").click();
        }
      }
      const locator = { kind: "locator", access: "field" } as const;
      compiled(MenuPage, {
        className: "MenuPage",
        tools: [action("MenuPage.open")],
        members: [
          {
            memberName: "items",
            kind: "component",
            access: "getter",
            componentClassName: "Item",
            collection: true,
          },
        ],
        components: [
          {
            className: "Item",
            tools: [],
            members: [
              { memberName: "root", ...locator },
              { memberName: "name", ...locator },
            ],
          },
        ],
      });
      const ayme = await hostOn(page, [MenuPage]);
      await observePageObjects(ayme);
      return agentCall(ayme, "MenuPage.open", {});
    }

    const opens = `<script>
      document.querySelector("button").onclick = () =>
        document.querySelector("ul").classList.add("open");
    </script>`;
    const allItems = {
      settled: true,
      changes: expect.stringMatching(/Rename[^]*Share[^]*Delete/) as string,
    };

    it.each([
      [
        "a menu that grows open over 1 s",
        `<ul style="transition: height 1s linear">${items}</ul>${opens}`,
      ],
      [
        "a menu that an animation opens over 1 s",
        `<style>.open { animation: grow 1s linear }</style><ul>${items}</ul>${opens}`,
      ],
      [
        "a menu that a script animates open over 1 s",
        `<ul>${items}</ul>${opens}<script>
          document.querySelector("button").addEventListener("click", () =>
            document.querySelector("ul").animate({ height: ["0", "120px"] }, 1000));
        </script>`,
      ],
      [
        "a menu that gets its items once it is open, 400 ms later",
        `<ul style="transition: height 400ms linear"></ul>${opens}<script>
          document.querySelector("ul").ontransitionend = ({ target }) =>
            (target.innerHTML = "${items}");
        </script>`,
      ],
    ])("shows every item of %s", async (_what, html) => {
      expect(await openMenu(html)).toEqual(allItems);
    });

    it.each([
      ["a spinner that turns once per second", "turn 1s linear infinite"],
      ["a spinner that turns once per 200 ms", "turn 200ms linear infinite"],
      ["a countdown longer than the wait's limit", "grow 5s linear"],
    ])("does not wait for %s", async (_what, animation) => {
      const answer = await openMenu(
        `<div style="animation: ${animation}">…</div><ul>${items}</ul>${opens}`
      );

      expect(answer).toEqual(allItems);
    });
  });

  it("listens for the page's requests no longer than the action", async () => {
    const page = await pageShowing(`<button id="button">Press</button>`);
    const listening = () =>
      ["request", "response", "requestfailed"].map((event) =>
        (page as unknown as EventEmitter).listenerCount(event)
      );
    const before = listening();

    await pressButton(page);

    expect(listening()).toEqual(before);
  });

  describe("while a request the action started is unanswered", () => {
    /**
     * Clicks a button of a page that runs `click` then, and answers as an
     * agent gets it. The page's `/late` is answered after 500 ms, its
     * `/never` never, and its `/late.js` after 500 ms, with a script that
     * lists an order.
     */
    async function pressing(click: string, atStart = "") {
      const page = await pageShowing(
        `<button id="button">Order</button><p id="state">none</p><script>
          const list = () => (document.querySelector("#state").textContent = "Order 1");
          ${atStart};
          document.querySelector("#button").onclick = () => { ${click} };
        </script>`,
        { url: "/orders" }
      );
      await page.route(/\/late/, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 500));
        await route
          .fulfill({ contentType: "text/javascript", body: "list()" })
          .catch(() => {});
      });
      await page.route(/\/never/, () => {});
      class OrdersPage {
        state;
        constructor(readonly page: Page) {
          this.state = page.locator("#state");
        }
        async order() {
          await this.page.locator("#button").click();
        }
      }
      compiled(OrdersPage, {
        className: "OrdersPage",
        tools: [action("OrdersPage.order")],
        members: [{ memberName: "state", kind: "locator", access: "field" }],
        components: [],
      });
      const ayme = await hostOn(page, [OrdersPage]);
      await observePageObjects(ayme);
      return agentCall(ayme, "OrdersPage.order", {});
    }
    const ordered = {
      settled: true,
      changes: expect.stringContaining("Order 1") as string,
    };

    it.each([
      ["a fetch", `fetch("/late").then(list)`],
      [
        "an XMLHttpRequest",
        `const xhr = new XMLHttpRequest(); xhr.onload = list; xhr.open("POST", "/late"); xhr.send()`,
      ],
      [
        "a script",
        `document.head.append(Object.assign(document.createElement("script"), { src: "/late.js" }))`,
      ],
      [
        "one fetch after another",
        `fetch("/late").then(() => fetch("/late")).then(list)`,
      ],
    ])("shows what %s brought", async (_what, click) => {
      expect(await pressing(click)).toEqual(ordered);
    });

    it("answers not settled, with the changes so far, when no answer comes in time", async () => {
      expect(await pressing(`list(); fetch("/never")`)).toEqual({
        ...ordered,
        settled: false,
      });
    });

    it("answers the full load that a request's answer starts", async () => {
      expect(
        await pressing(`fetch("/late").then(() => (location.href = "/next"))`)
      ).toMatchObject({ settled: false });
    });

    it.each([
      ["a request from before the action", "list()", `fetch("/never")`],
      ["a request that failed", `list(); fetch("http://127.0.0.1:1/")`, ""],
      [
        "a frame's request",
        `list(); document.body.append(Object.assign(document.createElement("iframe"), { srcdoc: "<script>fetch('/never')<\\/script>" }))`,
        "",
      ],
      ["an image", `list(); new Image().src = "/never"`, ""],
    ])("does not wait for %s", async (_what, click, atStart) => {
      expect(await pressing(click, atStart)).toEqual(ordered);
    });
  });
});
