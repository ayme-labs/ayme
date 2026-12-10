import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createPage } from "../../page-objects/infrastructure";
import { registerCompiledPom } from "../../page-objects/application";
import { agentTools } from "../../../testing/publication.testSupport";
import { createAyme, type Ayme } from "../../runtime";

// The test server answers `/__no-content` with 204 and `/__redirect` with a
// 303 to it (vitest.browser.config.ts), so a load starts and is then dropped:
// the test document stays, and what the tool answered can be read.
const NO_CONTENT = new URL("/__no-content", location.href).href;
const REDIRECT = new URL("/__redirect", location.href).href;
const loadingNote = (url: string) =>
  `The page is loading ${url}. Call snapshot next to read the new page.`;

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
      customTools: [
        {
          name: "follow",
          description: "Follow a link.",
          async execute({ locator }) {
            await locator.click();
          },
        },
      ],
    });
    stop = ayme.start();
    ayme.pom.register(Leaver);
    ({ call } = agentTools());
    await call("snapshot", {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    ayme.pom.unregister(Leaver);
    stop();
    history.replaceState(null, "", start);
    document.body.innerHTML = "";
  });

  it("answers a click on a link to another document with the changes so far and the loading URL", async () => {
    await expect(call("click", { target: "#away" })).resolves.toEqual({
      page_changed: true,
      settled: false,
      changes: expect.stringMatching(/<removed> status: Saved/),
      loading: NO_CONTENT,
      next: loadingNote(NO_CONTENT),
    });
  });

  it("answers a redirecting form submit the same way", async () => {
    await expect(
      call("click", { target: "role=button[name='Sign in']" })
    ).resolves.toMatchObject({
      settled: false,
      loading: REDIRECT,
      next: loadingNote(REDIRECT),
    });
  });

  it("answers a Custom Tool and a Page Object Tool the same way", async () => {
    const away = (await ayme.tools.run("snapshot", {})).structure.match(
      /(e\d+) link "Away"/
    )![1]!;
    await expect(call("follow", { ref: away })).resolves.toMatchObject({
      loading: NO_CONTENT,
      next: loadingNote(NO_CONTENT),
    });
    await expect(ayme.tools.run("Leaver.leave", {})).resolves.toMatchObject({
      settled: false,
      loading: NO_CONTENT,
      next: loadingNote(NO_CONTENT),
    });
  });

  it("answers at the load's start, before its action returns, as the browser runtime ends with its document", async () => {
    const started = Date.now();

    const result = await ayme.tools.run("Leaver.leaveAndLinger", {});

    expect(result).toMatchObject({ settled: false, loading: NO_CONTENT });
    expect(result).not.toHaveProperty("result");
    expect(Date.now() - started).toBeLessThan(LINGER_MS);
  });

  it("answers before a Run queued behind it takes its turn", async () => {
    const answered: string[] = [];
    await Promise.all([
      ayme.tools.run("Leaver.leave", {}).then((result) => {
        answered.push("leave");
        expect(result).toMatchObject({ loading: NO_CONTENT });
      }),
      ayme.tools.run("snapshot", {}).then(() => answered.push("snapshot")),
    ]);
    expect(answered).toEqual(["leave", "snapshot"]);
  });

  it("settles as before on a fragment navigation", async () => {
    const result = await call("click", { target: "#section-link" });
    expect(result).toMatchObject({ settled: true });
    expect(result).not.toHaveProperty("loading");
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
        const result = await call("click", { target: "#route" });
        expect(result).toEqual({
          page_changed: true,
          settled: true,
          changes: expect.stringContaining("Routed page"),
        });
        expect(location.pathname).toBe("/route");
      } finally {
        navigation.removeEventListener("navigate", router);
      }
    }
  );
});
