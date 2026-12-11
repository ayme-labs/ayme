import type { Page } from "@playwright/test";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createPage } from "../../page-objects/infrastructure";
import { registerCompiledPom } from "../../page-objects/application";
import { agentTools } from "../../../testing/publication.testSupport";
import { createAyme, type Ayme } from "../../runtime";

// The test server answers `/__no-content` with 204 and `/__redirect` with a
// 303 to it (vitest.browser.config.ts), so a load starts and is then dropped:
// the test document stays, and what the tool answered can be read.
const NO_CONTENT = new URL("/__no-content", location.href).href;
const REDIRECT = new URL("/__redirect", location.href).href;

/** How long `Leaver.leaveAndLinger` goes on after it starts the load. */
const LINGER_MS = 1200;

class Leaver {
  leave() {
    location.assign("/__no-content");
  }
  async leaveAndLinger() {
    location.assign("/__no-content");
    await new Promise((resolve) => setTimeout(resolve, LINGER_MS));
    return "left";
  }
}
registerCompiledPom(Leaver, {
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
      methodName: "leaveAndLinger",
      toolName: "Leaver.leaveAndLinger",
      description: "Leave the page and go on a while.",
      parameters: [],
    },
  ],
  components: [],
});

/** A Page Object whose actions follow the fixture's links and submit its form. */
class Links {
  constructor(readonly page: Page) {}
  async away() {
    await this.page.locator("#away").click();
  }
  async signIn() {
    await this.page.getByRole("button", { name: "Sign in" }).click();
  }
  async section() {
    await this.page.locator("#section-link").click();
  }
  async route() {
    await this.page.locator("#route").click();
  }
}
registerCompiledPom(Links, {
  className: "Links",
  members: [],
  tools: ["away", "signIn", "section", "route"].map((methodName) => ({
    methodName,
    toolName: `Links.${methodName}`,
    description: `Follow ${methodName}.`,
    parameters: [],
  })),
  components: [],
});

describe("a tool call that starts a full page load, in Chromium", () => {
  let ayme: Ayme;
  let call: (name: string, input: unknown) => Promise<unknown>;
  let stop: () => void;
  const start = location.href;

  beforeEach(async () => {
    document.body.innerHTML = `
      <main>
        <p id="toast" role="status">Saved</p>
        <a id="away" href="/__no-content">Away</a>
        <a id="section-link" href="#section">Section</a>
        <a id="route" href="/route">Route</a>
        <form method="post" action="/__redirect">
          <button>Sign in</button>
        </form>
      </main>
    `;
    document
      .querySelector("#away")!
      .addEventListener("click", () =>
        document.querySelector("#toast")!.remove()
      );
    ayme = createAyme({
      pageFactory: () => createPage({ actionTimeout: 500 }),
    });
    stop = ayme.start();
    ayme.pom.register(Leaver);
    ayme.pom.register(Links);
    ({ call } = agentTools());
    await expect.poll(() => agentTools().names()).toContain("Links.route");
  });

  afterEach(() => {
    ayme.pom.unregister(Links);
    ayme.pom.unregister(Leaver);
    stop();
    history.replaceState(null, "", start);
    document.body.innerHTML = "";
  });

  it("answers a click on a link to another document with the URL it loads", async () => {
    await expect(call("Links.away", {})).resolves.toEqual({
      settled: false,
      url: NO_CONTENT,
    });
  });

  it("answers a redirecting form submit the same way", async () => {
    await expect(call("Links.signIn", {})).resolves.toEqual({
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

  it("answers at the load's start, before its action returns, as the browser runtime ends with its document", async () => {
    const started = Date.now();

    const result = await ayme.tools.run("Leaver.leaveAndLinger", {});

    expect(result).toMatchObject({ settled: false, url: NO_CONTENT });
    expect(result).not.toHaveProperty("result");
    expect(Date.now() - started).toBeLessThan(LINGER_MS);
  });

  it("answers before a Run queued behind it takes its turn", async () => {
    const answered: string[] = [];
    await Promise.all([
      ayme.tools.run("Leaver.leave", {}).then((result) => {
        answered.push("leave");
        expect(result).toMatchObject({ url: NO_CONTENT });
      }),
      ayme.tools
        .run("page_objects", {})
        .then(() => answered.push("page_objects")),
    ]);
    expect(answered).toEqual(["leave", "page_objects"]);
  });

  it("settles as before on a fragment navigation", async () => {
    const result = await call("Links.section", {});
    expect(result).toEqual({ settled: true, url: location.href });
    expect(location.hash).toBe("#section");
  });

  // A router that renders at once finishes its navigation within the click;
  // a slower one is still in transition a task later.
  it.each([0, 50])(
    "settles as before on a navigation a router intercepts and renders in %i ms",
    async (renderMs) => {
      const router = (event: NavigateEvent) => {
        if (new URL(event.destination.url).pathname !== "/route") return;
        event.intercept({
          async handler() {
            if (renderMs)
              await new Promise((resolve) => setTimeout(resolve, renderMs));
            document.querySelector("main")!.append("Routed page");
          },
        });
      };
      navigation.addEventListener("navigate", router);
      try {
        const result = await call("Links.route", {});
        expect(result).toEqual({
          settled: true,
          url: new URL("/route", location.href).href,
        });
        expect(document.querySelector("main")!.textContent).toContain(
          "Routed page"
        );
        expect(location.pathname).toBe("/route");
      } finally {
        navigation.removeEventListener("navigate", router);
      }
    }
  );
});
