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

// The test origin answers `/__no-content` with 204, and the route below
// answers `/__redirect` with a 303 to it, so a load starts and is then
// dropped: the test document stays, and what the tool answered can be read.
const NO_CONTENT = `${testOrigin}/__no-content`;
const REDIRECT = `${testOrigin}/__redirect`;

useChromium();

class Leaver {
  constructor(readonly page: Page) {}
  async leave() {
    await this.page.evaluate(() => location.assign("/__no-content"));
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
  async awayRefused() {
    await this.page.locator("#away").click();
    // A Page Object may throw a value that is not an Error.
    throw "The next page refused.";
  }
}
compiled(Links, {
  className: "Links",
  members: [
    {
      memberName: "toast",
      kind: "locator",
      access: "getter",
      collection: false,
    },
  ],
  tools: ["away", "signIn", "section", "awayRefused"].map((methodName) => ({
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

  beforeEach(async () => {
    page = await pageShowing(
      `
      <main>
        <p id="toast" role="status">Saved</p>
        <a id="away" href="/__no-content">Away</a>
        <a id="section-link" href="#section">Section</a>
            <form method="post" action="/__redirect">
          <button>Sign in</button>
        </form>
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
    await page.route(REDIRECT, (route) =>
      route.fulfill({ status: 303, headers: { Location: NO_CONTENT } })
    );
    ayme = await hostOn(page, [Leaver, Links]);
    await observePageObjects(ayme);
    call = (name) => agentCall(ayme, name, {});
  });

  it("answers a click on a link to another document with the URL it loads", async () => {
    await expect(call("Links.away")).resolves.toEqual({
      settled: false,
      url: NO_CONTENT,
    });
  });

  it("answers a redirecting form submit with the URL it loads", async () => {
    await expect(call("Links.signIn")).resolves.toEqual({
      settled: false,
      url: REDIRECT,
    });
  });

  it("answers an action that starts the load from script the same way", async () => {
    await expect(ayme.tools.run("Leaver.leave", {})).resolves.toEqual({
      settled: false,
      url: NO_CONTENT,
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
  members: [
    {
      memberName: "heading",
      kind: "locator",
      access: "getter",
      collection: false,
    },
  ],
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
   * `/__no-content` after `/onward`. The router leaves `/__no-content` and
   * `/elsewhere` to the browser: the test origin drops the first load with
   * 204 and answers the second with a document, so that load commits.
   */
  async function startOn(renderMs: number) {
    const page = await pageShowing(
      `<main>
        <h1>Start</h1>
        <a id="route" href="/route">Route</a>
        <a id="broken" href="/broken">Broken</a>
        <a id="guarded" href="/guarded">Guarded</a>
        <a id="onward" href="/onward">Onward</a>
        <a id="away" href="/__no-content">Away</a>
        <a id="elsewhere" href="/elsewhere">Elsewhere</a>
      </main>
      <script>
        navigation.addEventListener("navigatesuccess", () => {
          if (location.pathname === "/onward") location.href = "/__no-content";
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
      url: NO_CONTENT,
    });
  });

  it("answers a click on a link the router leaves to the browser with the URL it loads", async () => {
    await startOn(0);

    await expect(call("RouterLinks.away")).resolves.toEqual({
      settled: false,
      url: NO_CONTENT,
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
