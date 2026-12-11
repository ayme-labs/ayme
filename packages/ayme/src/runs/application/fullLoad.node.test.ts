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
}
compiled(Links, {
  className: "Links",
  members: [{ memberName: "toast", kind: "locator", access: "getter" }],
  tools: ["away", "signIn", "section"].map((methodName) => ({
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

  it("settles as before on a fragment navigation", async () => {
    const result = await call("Links.section");
    expect(result).toEqual({ settled: true, url: page.url() });
    expect(new URL(page.url()).hash).toBe("#section");
  });
});
