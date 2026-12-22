import type { EventEmitter } from "node:events";
import type { Page } from "@playwright/test";
import { beforeEach, describe, expect, it } from "vitest";

import { observePageObjects } from "../../internal";
import {
  agentCall,
  compiled,
  hostOn,
  pageShowing,
  testOrigin,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

/** How long the page waits at most for a Settled Page after an action. */
const SETTLED_PAGE_DEADLINE_MS = 2_000;

// The route below answers `/next` with a document, so a load of it commits.
const NEXT = `${testOrigin}/next`;
const SLOW = `${testOrigin}/slow`;
const OFFLINE = `${testOrigin}/offline`;
const HELD = `${testOrigin}/held`;
const FIRST = `${testOrigin}/first`;
const SECOND = `${testOrigin}/second`;

useChromium();

class Leaver {
  constructor(readonly page: Page) {}
  async leave() {
    await this.page.evaluate(() => location.assign("/next"));
  }
  /**
   * Returns once the browser has started the load but before Node hears of
   * it: Node reads nothing the browser sends while the loop runs.
   */
  async leaveForHeld() {
    void this.page
      .evaluate(() => location.assign("/held"))
      .catch(() => undefined);
    // Playwright sends the call in a later task of Node's.
    for (let task = 0; task < 5; task += 1)
      await new Promise((resolve) => setImmediate(resolve));
    const until = Date.now() + 200;
    while (Date.now() < until);
  }
}
compiled(Leaver, {
  className: "Leaver",
  members: [],
  tools: [
    {
      methodName: "leave",
      toolName: "Leaver.leave",
      description: "Leave the page.",
      parameters: [],
    },
    {
      methodName: "leaveForHeld",
      toolName: "Leaver.leaveForHeld",
      description: "Leave for a page that never comes.",
      parameters: [],
    },
  ],
  components: [],
});

/** A Page Object whose actions follow the fixture's links and submit its form. */
class Links {
  constructor(readonly page: Page) {}
  /** A member, so an answer that told the old document's changes would name it. */
  get toast() {
    return this.page.locator("#toast");
  }
  async away() {
    await this.page.locator("#away").click();
  }
  async signIn() {
    await this.page.getByRole("button", { name: "Sign in" }).click();
  }
  async section() {
    await this.page.locator("#section-link").click();
  }
  async save() {
    await this.page.getByRole("button", { name: "Save", exact: true }).click();
  }
  async saveOffline() {
    await this.page.getByRole("button", { name: "Save offline" }).click();
  }
  async saveHeld() {
    await this.page.getByRole("button", { name: "Save held" }).click();
  }
  /** Goes on after its click, so it returns while the load is under way. */
  async saveHeldThenWait() {
    await this.saveHeld();
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  async followHeld() {
    await this.page.locator("#held").click({ timeout: 500 });
  }
  async saveTwice() {
    await this.page.getByRole("button", { name: "Save twice" }).click();
  }
  async saveAgainLater() {
    await this.page.getByRole("button", { name: "Save again later" }).click();
  }
  async awayRefused() {
    await this.page.locator("#away").click();
    // A Page Object may throw a value that is not an Error.
    throw "The next page refused.";
  }
}
compiled(Links, {
  className: "Links",
  members: [{ memberName: "toast", kind: "locator", access: "getter" }],
  tools: [
    "away",
    "signIn",
    "section",
    "awayRefused",
    "save",
    "saveOffline",
    "saveHeld",
    "saveHeldThenWait",
    "followHeld",
    "saveTwice",
    "saveAgainLater",
  ].map((methodName) => ({
    methodName,
    toolName: `Links.${methodName}`,
    description: `Follow ${methodName}.`,
    parameters: [],
  })),
  components: [],
});

describe("a tool call that starts a full page load", () => {
  let page: Page;
  let ayme: NodeHost;
  let call: (name: string) => Promise<unknown>;
  let releaseHeld: () => void;

  beforeEach(async () => {
    page = await pageShowing(
      `
      <main>
        <p id="toast" role="status">Saved</p>
        <a id="away" href="/next">Away</a>
        <a id="held" href="/held">Held</a>
        <a id="section-link" href="#section">Section</a>
            <form method="post" action="/next">
          <button>Sign in</button>
        </form>
        <button id="save" data-href="/slow">Save</button>
        <button id="save-offline" data-href="/offline">Save offline</button>
        <button id="save-held" data-href="/held">Save held</button>
        <button id="save-twice">Save twice</button>
        <button id="save-again-later">Save again later</button>
        <iframe></iframe>
      </main>`,
      { url: "/start" }
    );
    // Following the link also removes the toast, a change of the old
    // document that the answer leaves out.
    await page.evaluate(() =>
      document
        .querySelector("#away")!
        .addEventListener("click", () =>
          document.querySelector("#toast")!.remove()
        )
    );
    await page.route(NEXT, (route) =>
      route.fulfill({ contentType: "text/html", body: "<h1>Next</h1>" })
    );
    // The Save buttons start their load after the click returned, as an app
    // does once a request it sent comes back, and the page goes quiet long
    // before it ends. Meanwhile a request of the page and a navigation of
    // its frame are cut off, which leave the page's own load under way.
    await page.evaluate(() => {
      for (const button of document.querySelectorAll<HTMLElement>(
        "[data-href]"
      ))
        button.addEventListener("click", () =>
          setTimeout(() => {
            location.assign(button.dataset.href!);
            void fetch("/beacon").catch(() => {});
            document.querySelector("iframe")!.src = "/frame";
          }, 50)
        );
    });
    // A second load that replaces the first, whose request Chromium aborts:
    // before the page goes quiet, or long after.
    await page.evaluate(() => {
      for (const [id, secondAt] of [
        ["#save-twice", 100],
        ["#save-again-later", 1_000],
      ] as const)
        document.querySelector(id)!.addEventListener("click", () => {
          setTimeout(() => location.assign("/first"), 50);
          setTimeout(() => location.assign("/second"), secondAt);
        });
    });
    const late = (ms: number) =>
      new Promise((resolve) => setTimeout(resolve, ms));
    await page.route(SLOW, async (route) => {
      await late(1_000);
      await route.fulfill({ contentType: "text/html", body: "<h1>Slow</h1>" });
    });
    // A load that fails shows the browser's error page: a new document.
    await page.route(OFFLINE, async (route) => {
      await late(600);
      await route.abort("internetdisconnected");
    });
    await page.route(FIRST, async (route) => {
      await late(3_000);
      await route
        .fulfill({ contentType: "text/html", body: "<h1>First</h1>" })
        .catch(() => {});
    });
    await page.route(SECOND, async (route) => {
      await late(700);
      await route.fulfill({
        contentType: "text/html",
        body: "<h1>Second</h1>",
      });
    });
    // A load still under way when the test ends.
    const held = new Promise<void>((resolve) => (releaseHeld = resolve));
    await page.route(HELD, async (route) => {
      await held;
      await route.fulfill({ contentType: "text/html", body: "<h1>Held</h1>" });
    });
    await page.route(`${testOrigin}/beacon`, (route) => route.abort("aborted"));
    ayme = await hostOn(page, [Leaver, Links]);
    await observePageObjects(ayme);
    call = (name) => agentCall(ayme, name, {});
  });

  it("answers a click on a link to another document with the URL it loads", async () => {
    await expect(call("Links.away")).resolves.toEqual({
      settled: false,
      url: NEXT,
    });
  });

  it("answers a form submit with the URL it loads", async () => {
    await expect(call("Links.signIn")).resolves.toEqual({
      settled: false,
      url: NEXT,
    });
  });

  it("answers a load the page starts after the click returned with the URL it loads, once it commits", async () => {
    const started = Date.now();

    await expect(call("Links.save")).resolves.toEqual({
      settled: false,
      url: SLOW,
    });
    // At the commit, not at the deadline after the page went quiet.
    expect(Date.now() - started).toBeLessThan(SETTLED_PAGE_DEADLINE_MS);
  });

  it("answers a load that fails after the click returned with the URL it was for", async () => {
    await expect(call("Links.saveOffline")).resolves.toEqual({
      settled: false,
      url: OFFLINE,
    });
  });

  it("answers a load still under way at the deadline with the URL it loads, without waiting for it to end", async () => {
    try {
      await expect(call("Links.saveHeld")).resolves.toEqual({
        settled: false,
        url: HELD,
      });
    } finally {
      releaseHeld();
    }
  });

  it("answers a load that never ends and was under way when the action returned with the URL it loads", async () => {
    try {
      await expect(call("Links.saveHeldThenWait")).resolves.toEqual({
        settled: false,
        url: HELD,
      });
    } finally {
      releaseHeld();
    }
  });

  it("answers a load that never ends and starts as the action returns with the URL it loads", async () => {
    try {
      await expect(call("Leaver.leaveForHeld")).resolves.toEqual({
        settled: false,
        url: HELD,
      });
    } finally {
      releaseHeld();
    }
  });

  it("fails with the click's own error when the load it waits for never ends", async () => {
    try {
      await expect(call("Links.followHeld")).rejects.toThrow(
        "Timeout 500ms exceeded"
      );
    } finally {
      releaseHeld();
    }
  });

  it.each([
    ["before the page went quiet", "Links.saveTwice"],
    ["after the page went quiet", "Links.saveAgainLater"],
  ])(
    "answers a load that replaces an earlier one from the same click %s as a load",
    async (_, tool) => {
      await expect(call(tool)).resolves.toEqual({
        settled: false,
        url: FIRST,
      });
      // Once the second load commits, not when the first is aborted.
      expect(page.url()).toBe(SECOND);
    }
  );

  it("stops listening for how the navigation ends once it answers", async () => {
    const listening = () =>
      ["request", "requestfailed", "domcontentloaded"].map((event) =>
        // A Page is an EventEmitter, though its type leaves this out.
        (page as unknown as EventEmitter).listenerCount(event)
      );
    const before = listening();

    await call("Links.save");

    expect(listening()).toEqual(before);
  });

  it("answers an action that starts the load from script the same way", async () => {
    await expect(ayme.tools.run("Leaver.leave", {})).resolves.toEqual({
      settled: false,
      url: NEXT,
    });
  });

  it("fails with the text alone when the action throws a value that is not an Error after the load, as it does with an Error", async () => {
    const failure: unknown = await call("Links.awayRefused").catch(
      (error: unknown) => error
    );

    expect(String(failure)).toContain("The next page refused.");
    expect(failure).not.toHaveProperty("changes");
  });

  it("settles as before on a fragment navigation", async () => {
    const result = await call("Links.section");
    expect(result).toEqual({ settled: true, url: page.url() });
    expect(new URL(page.url()).hash).toBe("#section");
  });
});

/** A Page Object whose actions click the router fixture's links. */
class RouterLinks {
  constructor(readonly page: Page) {}
  /** The view's heading, which the router renders. */
  get heading() {
    return this.page.locator("main h1");
  }
  async route() {
    await this.page.locator("#route").click();
    return "routed";
  }
  async broken() {
    await this.page.locator("#broken").click();
  }
  async guarded() {
    await this.page.locator("#guarded").click();
  }
  async onward() {
    await this.page.locator("#onward").click();
  }
  async away() {
    await this.page.locator("#away").click();
  }
  /**
   * Follows the link to another document with the page's timers stopped, as
   * when the destination commits before the page's next task: the in-page
   * read waits a task and never runs, and neither does the Settled Page wait.
   */
  async leaveWithTimersStopped() {
    await this.page.evaluate(() => {
      window.setTimeout = (() => 0) as unknown as typeof window.setTimeout;
    });
    await this.page.locator("#elsewhere").click();
    return "left";
  }
}
compiled(RouterLinks, {
  className: "RouterLinks",
  members: [{ memberName: "heading", kind: "locator", access: "getter" }],
  tools: [
    "route",
    "broken",
    "guarded",
    "onward",
    "away",
    "leaveWithTimersStopped",
  ].map((methodName) => ({
    methodName,
    toolName: `RouterLinks.${methodName}`,
    description: `Follow ${methodName}.`,
    parameters: [],
  })),
  components: [],
});

/**
 * Mounts the app's router, which renders a view after `renderMs`, fails to
 * render `/broken`, and refuses `/guarded` before it commits, as a guard that
 * cancels the navigation. It mounts after ayme's in-page module is installed,
 * so its `navigate` listener runs after the module's.
 */
async function mountRouter(page: Page, renderMs: number): Promise<void> {
  await page.evaluate((renderMs) => {
    navigation.addEventListener("navigate", (event) => {
      const { pathname } = new URL(event.destination.url);
      if (!["/route", "/broken", "/guarded", "/onward"].includes(pathname))
        return;
      const wait = () =>
        new Promise((resolve) => setTimeout(resolve, renderMs));
      if (pathname === "/guarded") {
        // A precommit handler is newer than the DOM types here.
        event.intercept({
          async precommitHandler() {
            if (renderMs) await wait();
            throw new Error("Not allowed");
          },
        } as NavigationInterceptOptions);
        return;
      }
      event.intercept({
        async handler() {
          if (renderMs) await wait();
          if (pathname === "/broken") throw new Error("No such view");
          document.querySelector("main h1")!.textContent = "Routed page";
        },
      });
    });
  }, renderMs);
}

// A real click is trusted, so microtasks run between the page's `navigate`
// listeners: an app's router that listens after ayme's in-page module
// intercepts only once ayme's own listener has returned.
describe("a Session's answer to a real click that starts a navigation", () => {
  let call: (name: string) => Promise<unknown>;

  /**
   * The router fixture on `/start`, with the router mounted. The router
   * intercepts `/route`, `/broken`, `/guarded` and `/onward`; the app's own
   * `navigatesuccess` listener, there since the page loaded, then loads
   * `/elsewhere` after `/onward`. The router leaves `/elsewhere` to the
   * browser, and the test origin answers it with a document, so that load
   * commits.
   */
  async function startOn(renderMs: number) {
    const page = await pageShowing(
      `<main>
        <h1>Start</h1>
        <a id="route" href="/route">Route</a>
        <a id="broken" href="/broken">Broken</a>
        <a id="guarded" href="/guarded">Guarded</a>
        <a id="onward" href="/onward">Onward</a>
        <a id="away" href="/elsewhere">Away</a>
        <a id="elsewhere" href="/elsewhere">Elsewhere</a>
      </main>
      <script>
        navigation.addEventListener("navigatesuccess", () => {
          if (location.pathname === "/onward") location.href = "/elsewhere";
        });
      </script>`,
      { url: "/start" }
    );
    await page.route(`${testOrigin}/elsewhere`, (route) =>
      route.fulfill({ contentType: "text/html", body: "<h1>Elsewhere</h1>" })
    );
    const ayme = await hostOn(page, [RouterLinks]);
    // Reading the Page Object Tree installs the in-page module in the document.
    await ayme.tools.run("page_objects", {});
    await mountRouter(page, renderMs);
    call = (name) => agentCall(ayme, name, {});
  }

  // A router that renders at once finishes its navigation within the click;
  // a slower one is still in transition a task later.
  it.each([0, 50])(
    "settles on a navigation a router intercepts and renders in %i ms",
    async (renderMs) => {
      await startOn(renderMs);

      await expect(call("RouterLinks.route")).resolves.toEqual({
        settled: true,
        result: "routed",
        changes: [
          "RouterLinks",
          "  heading:",
          '    - heading "Start" [level=1] (removed)',
          '    + - heading "Routed page" [level=1]',
        ].join("\n"),
        url: `${testOrigin}/route`,
      });
    }
  );

  it.each([0, 50])(
    "settles on a navigation a router intercepts and then fails to render in %i ms",
    async (renderMs) => {
      await startOn(renderMs);

      await expect(call("RouterLinks.broken")).resolves.toEqual({
        settled: true,
        url: `${testOrigin}/broken`,
      });
    }
  );

  it.each([0, 50])(
    "settles on a navigation a router's precommit handler refuses in %i ms",
    async (renderMs) => {
      await startOn(renderMs);

      await expect(call("RouterLinks.guarded")).resolves.toEqual({
        settled: true,
      });
    }
  );

  it("answers a load the app starts once the router's navigation succeeded with the URL it loads", async () => {
    await startOn(0);

    await expect(call("RouterLinks.onward")).resolves.toEqual({
      settled: false,
      url: `${testOrigin}/elsewhere`,
    });
  });

  it("answers a click on a link the router leaves to the browser with the URL it loads", async () => {
    await startOn(0);

    await expect(call("RouterLinks.away")).resolves.toEqual({
      settled: false,
      url: `${testOrigin}/elsewhere`,
    });
  });

  it("answers a load whose destination commits before the page's next task with the URL it loads, as the old document goes", async () => {
    await startOn(0);
    const started = Date.now();

    const answer = await call("RouterLinks.leaveWithTimersStopped");

    expect(answer).toEqual({
      settled: false,
      result: "left",
      url: `${testOrigin}/elsewhere`,
    });
    expect(Date.now() - started).toBeLessThan(SETTLED_PAGE_DEADLINE_MS);
  });
});

/** A Page Object whose actions follow links that load no new document. */
class Report {
  constructor(readonly page: Page) {}
  /** A member, so an answer from the page that stays names its change. */
  get toast() {
    return this.page.locator("#toast");
  }
  exportCsv() {
    return this.page.locator("#export").click();
  }
  ping() {
    return this.page.locator("#ping").click();
  }
  mail() {
    return this.page.locator("#mail").click();
  }
  exportLater() {
    return this.page.locator("#export-later").click();
  }
  /** Goes on after its click, so it returns while the download is under way. */
  async exportThenWait() {
    await this.exportLater();
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  pingLater() {
    return this.page.locator("#ping-later").click();
  }
}
compiled(Report, {
  className: "Report",
  members: [{ memberName: "toast", kind: "locator", access: "getter" }],
  tools: [
    "exportCsv",
    "ping",
    "mail",
    "exportLater",
    "exportThenWait",
    "pingLater",
  ].map((methodName) => ({
    methodName,
    toolName: `Report.${methodName}`,
    description: `Follow ${methodName}.`,
    parameters: [],
  })),
  components: [],
});

describe("a tool call whose navigation loads no new document", () => {
  let call: (name: string) => Promise<unknown>;

  beforeEach(async () => {
    // `/ping` answers 204 and `/export.csv` is a download, each after the
    // page has gone quiet. The buttons leave for them once the click
    // returned, as an app does once a request it sent comes back.
    const page = await pageShowing(
      `<main>
        <p id="toast" role="status" hidden>Export started</p>
        <a id="export" href="/export.csv">Export</a>
        <a id="ping" href="/ping">Ping</a>
        <a id="mail" href="mailto:a@b.test">Mail</a>
        <button id="export-later" data-href="/export.csv">Export later</button>
        <button id="ping-later" data-href="/ping">Ping later</button>
      </main>
      <script>
        for (const link of document.querySelectorAll("a, button"))
          link.addEventListener("click", () => {
            document.querySelector("#toast").hidden = false;
            if (link.dataset.href)
              setTimeout(() => location.assign(link.dataset.href), 50);
          });
      </script>`,
      { url: "/start" }
    );
    const late = () => new Promise((resolve) => setTimeout(resolve, 600));
    await page.route(`${testOrigin}/export.csv`, async (route) => {
      await late();
      await route.fulfill({
        headers: { "content-disposition": "attachment; filename=r.csv" },
        contentType: "text/csv",
        body: "a,b",
      });
    });
    await page.route(`${testOrigin}/ping`, async (route) => {
      await late();
      await route.fulfill({ status: 204 });
    });
    const ayme = await hostOn(page, [Report]);
    await observePageObjects(ayme);
    call = (name) => agentCall(ayme, name, {});
  });

  it.each([
    ["a download", "Report.exportCsv"],
    ["a 204", "Report.ping"],
    ["a mailto: link", "Report.mail"],
    ["a download that starts after the page went quiet", "Report.exportLater"],
    ["a download under way when the action returned", "Report.exportThenWait"],
    ["a 204 that comes after the page went quiet", "Report.pingLater"],
  ])(
    "answers %s as the page it stays on, with its changes",
    async (_, tool) => {
      const started = Date.now();

      await expect(call(tool)).resolves.toEqual({
        settled: true,
        changes: "Report\n  + toast: status: Export started",
      });
      // Once the navigation is dropped, not at the deadline.
      expect(Date.now() - started).toBeLessThan(SETTLED_PAGE_DEADLINE_MS);
    }
  );
});
