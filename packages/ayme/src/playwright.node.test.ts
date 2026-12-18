// The `./playwright` entry in Node, over real Playwright Chromium and against
// the built package: ayme over a Page a Node host was handed (ADR-0049).
import { AsyncLocalStorage } from "node:async_hooks";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { renderCompactStructuralNodeForest } from "@ayme-dev/core/structural-observation";
import { chromium, selectors, type Browser, type Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { InspectorLook } from "./inspector";
import type {
  AymeModelOptions,
  PageObjectCodeKind,
} from "./page-objects/domain";
import type { PomManifest } from "./shared";
import type * as Internal from "./internal";
import type * as Playwright from "./playwright";

const dist = join(dirname(fileURLToPath(import.meta.url)), "../dist");

let built: typeof Playwright;
let internal: typeof Internal;
let browser: Browser;
const stops: (() => void)[] = [];

// A test here drives a real Chromium beside the CI job's other suites, which can hold it past the default 5 s.
vi.setConfig({ testTimeout: 15_000 });

beforeAll(async () => {
  const entry = pathToFileURL(join(dist, "playwright.mjs")).href;
  // The Node lane loads what ships, by path, as builtEntries.test.ts reads it.
  // eslint-disable-next-line no-restricted-syntax
  built = (await import(entry)) as typeof Playwright;
  // eslint-disable-next-line no-restricted-syntax
  internal = (await import(
    pathToFileURL(join(dist, "internal.mjs")).href
  )) as typeof Internal;
  browser = await chromium.launch();
}, 120_000);

afterAll(async () => {
  for (const stop of stops.splice(0)) stop();
  await browser?.close();
});

/** A page of its own context showing `body`. */
async function pageShowing(body: string): Promise<Page> {
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><title>ayme</title>${body}`);
  return page;
}

/** A Page Object rooted at `selector`, with one action that clicks its button. */
function pageObjectRootedAt(className: string, selector: string) {
  class Model {
    constructor(private readonly page: Page) {}
    get root(): ReturnType<Page["locator"]> {
      return this.page.locator(selector);
    }
    get button(): ReturnType<Page["locator"]> {
      return this.root.getByRole("button");
    }
    async press() {
      await this.button.click();
    }
  }
  Object.defineProperty(Model, "name", { value: className });
  built.ayme({ root: (self: Model) => self.root })(Model);
  built.registerCompiledPom(Model, {
    className,
    members: [
      { memberName: "root", kind: "locator", access: "getter" },
      { memberName: "button", kind: "locator", access: "getter" },
    ],
    tools: [
      {
        methodName: "press",
        toolName: `${className}.press`,
        description: "Press the button",
        parameters: [],
      },
    ],
    components: [],
  });
  return Model;
}

async function startedOn(
  page: Page,
  options: Omit<Playwright.PlaywrightAymeOptions, "page"> = {}
) {
  const ayme = built.createAyme({ page, ...options });
  stops.push(await ayme.start());
  return ayme;
}

/** The page state of the session's page, as its Inspector's look reads it. */
async function structure(ayme: Playwright.PlaywrightAyme): Promise<string> {
  const look = (await internal
    .inspectorPortOf(ayme)
    .request("look", undefined)) as InspectorLook;
  return renderCompactStructuralNodeForest(look.projected);
}

/** The Page Object Tree of the session's page, as `page_objects` answers it. */
async function pageObjects(ayme: Playwright.PlaywrightAyme): Promise<string> {
  return String(await ayme.tools.run("page_objects", {}));
}

describe("ayme over a Playwright Page", () => {
  it("runs a live Page Object Tool on the page", async () => {
    const page = await pageShowing(
      '<section id="counter"><output>0</output><button>Add</button></section>' +
        "<script>document.querySelector('button').onclick = () => document.querySelector('output').textContent = '1'</script>"
    );
    const Counter = pageObjectRootedAt("Counter", "#counter");
    const ayme = await startedOn(page, { pageObjects: [Counter] });
    const tree = await pageObjects(ayme);
    const id = /Counter (po\d+)/.exec(tree)?.[1];
    expect(id, tree).toBeDefined();

    const result = await ayme.tools.run("Counter.press", { id } as never);

    // The answer an agent gets: the click focused the button.
    expect(result).toEqual({
      settled: true,
      changes: `Counter ${id}\n  button: button "Add" → button "Add" [active]`,
    });
    expect(await page.locator("output").textContent()).toBe("1");
  });

  it("shows a field the page marks invalid in the Page Object Tree and in the Run's changes", async () => {
    const page = await pageShowing(
      "<form id=\"signup\" onsubmit=\"event.preventDefault(); this.querySelector('input').setAttribute('aria-invalid', 'true')\">" +
        "<label>Email <input></label><button>Sign up</button></form>"
    );
    class SignUp {
      constructor(private readonly page: Page) {}
      get root(): ReturnType<Page["locator"]> {
        return this.page.locator("#signup");
      }
      get button(): ReturnType<Page["locator"]> {
        return this.root.getByRole("button");
      }
      get email(): ReturnType<Page["locator"]> {
        return this.root.getByRole("textbox", { name: "Email" });
      }
      async press() {
        await this.button.click();
      }
    }
    built.ayme({ root: (self: SignUp) => self.root })(SignUp);
    built.registerCompiledPom(SignUp, {
      className: "SignUp",
      members: [
        { memberName: "root", kind: "locator", access: "getter" },
        { memberName: "button", kind: "locator", access: "getter" },
        { memberName: "email", kind: "locator", access: "getter" },
      ],
      tools: [
        {
          methodName: "press",
          toolName: "SignUp.press",
          description: "Press the button",
          parameters: [],
        },
      ],
      components: [],
    });
    const ayme = await startedOn(page, { pageObjects: [SignUp] });
    const before = await pageObjects(ayme);
    const id = /SignUp (po\d+)/.exec(before)?.[1];
    expect(id, before).toBeDefined();

    const result = await ayme.tools.run("SignUp.press", { id } as never);

    expect(await page.locator("#signup").ariaSnapshot()).toContain(
      'textbox "Email" [invalid]'
    );
    expect(await pageObjects(ayme)).toContain(
      'email: textbox "Email" [invalid]'
    );
    expect(result).toEqual({
      settled: true,
      changes: [
        `SignUp ${id}`,
        '  button: button "Sign up" → button "Sign up" [active]',
        '  email: textbox "Email" → textbox "Email" [invalid]',
      ].join("\n"),
    });
  });

  it("refuses to start with a filter the page cannot run", async () => {
    const page = await pageShowing("<button>Save</button>");

    await expect(
      built.createAyme({ page, ignore: "[" }).start()
    ).rejects.toThrow("`ignore` is not a valid CSS selector");
  });

  describe("a Locator filter", () => {
    const panels =
      '<main><button>Save</button></main><aside aria-label="Assistant"><button>Get help</button></aside><aside aria-label="Notes"><button>Read notes</button></aside>';

    it("leaves out what its Locator matches by role and a name it reads from the code around it", async () => {
      const page = await pageShowing(panels);
      const assistant = "Assistant";
      const ayme = await startedOn(page, {
        ignore: (session) =>
          session.getByRole("complementary", { name: assistant }),
      });

      const text = await structure(ayme);

      expect(text).toContain("Save");
      expect(text).toContain("Read notes");
      expect(text).not.toContain("Get help");
    });

    it("leaves out an element added after the session started, once its Locator matches it at the next capture", async () => {
      const page = await pageShowing("<main><button>Save</button></main>");
      const ayme = await startedOn(page, {
        ignore: (session) =>
          session.getByRole("complementary", { name: "Assistant" }),
      });
      expect(await structure(ayme)).toContain("Save");

      await page.evaluate(
        `document.body.insertAdjacentHTML("beforeend", '<aside aria-label="Assistant"><button>Get help</button></aside>')`
      );

      const text = await structure(ayme);
      expect(text).toContain("Save");
      expect(text).not.toContain("Get help");
    });

    // The page state covers the top-level document only: each document numbers its own refs, and no rule yet composes one document's refs with another's.
    it("matches nothing inside a frame, whose document no capture reads, and the page is still read", async () => {
      const page = await pageShowing(
        '<main><button>Save</button></main><iframe srcdoc="<button>Inside the frame</button><div class=private>Secret</div>"></iframe>'
      );
      await page.frameLocator("iframe").getByRole("button").waitFor();
      const ayme = await startedOn(page, {
        ignore: (session) => session.frameLocator("iframe").locator(".private"),
      });

      const text = await structure(ayme);

      expect(text).toContain("Save");
      expect(text).toContain("iframe");
      expect(text).not.toContain("Inside the frame");
    });

    it("works on a page whose Content Security Policy forbids evaluating code", async () => {
      const page = await browser.newPage();
      await page.route("http://ayme.test/", (route) =>
        route.fulfill({
          contentType: "text/html",
          headers: { "content-security-policy": "script-src 'unsafe-inline'" },
          body:
            "<!doctype html><title>ayme</title>" +
            panels +
            '<script>try { new Function("return 1"); window.evaluates = true } catch { window.evaluates = false }</script>',
        })
      );
      await page.goto("http://ayme.test/");
      expect(await page.evaluate("window.evaluates")).toBe(false);

      const ayme = await startedOn(page, {
        ignore: (session) =>
          session.getByRole("complementary", { name: "Assistant" }),
      });

      const text = await structure(ayme);
      expect(text).toContain("Read notes");
      expect(text).not.toContain("Get help");
    });

    it("refuses to start when its function throws or returns no Locator, naming the filter", async () => {
      const page = await pageShowing(panels);

      const threw = built
        .createAyme({
          page,
          ignore: () => {
            throw new Error("no panel yet");
          },
        })
        .start();
      const gaveNone = built
        .createAyme({ page, ignore: (() => "aside") as never })
        .start();

      // The built package has its own class: the error is told by its name.
      await expect(threw).rejects.toMatchObject({
        name: "ToolInputError",
        message:
          "The `ignore` function threw when the session started: no panel yet",
      });
      await expect(gaveNone).rejects.toMatchObject({
        name: "ToolInputError",
        message: expect.stringContaining(
          "The `ignore` function did not return a Locator."
        ),
      });
    });
  });

  it("keeps the Page Objects and sessions of two pages in one process apart", async () => {
    const first = await pageShowing(
      '<section id="counter"><button>First</button></section>'
    );
    const second = await pageShowing(
      '<section id="counter"><button>Second</button></section>'
    );
    const FirstModel = pageObjectRootedAt("FirstModel", "#counter");
    const firstAyme = await startedOn(first, { pageObjects: [FirstModel] });
    const secondAyme = await startedOn(second);

    const firstSees = await structure(firstAyme);
    const secondSees = await structure(secondAyme);

    expect(firstSees).toContain('button "First"');
    expect(firstSees).not.toContain("Second");
    expect(secondSees).toContain('button "Second"');
    expect(secondSees).not.toContain("First");
    await expect
      .poll(() => firstAyme.tools.list().map((tool) => tool.name))
      .toContain("FirstModel.press");
    expect(secondAyme.tools.list().map((tool) => tool.name)).not.toContain(
      "FirstModel.press"
    );
    await firstAyme.tools.run("page_objects", {});
    expect(firstAyme.runs.list().length).toBeGreaterThan(0);
    expect(secondAyme.runs.list().map((run) => run.tool)).not.toContain(
      "FirstModel.press"
    );
  });

  describe("Page Object ids", () => {
    /** The id of the Page Object of `className` that `ayme`'s Page Object Tree shows. */
    async function idOf(ayme: Playwright.PlaywrightAyme, className: string) {
      let id: string | undefined;
      await expect
        .poll(async () => {
          id = new RegExp(`${className} (po\\d+)`).exec(
            await pageObjects(ayme)
          )?.[1];
          return id;
        })
        .toBeDefined();
      return id!;
    }

    const counter =
      '<section id="counter"><output>0</output><button>Add</button></section>';

    it("are numbered per page when the Host gives no source", async () => {
      const Counter = pageObjectRootedAt("OwnCounter", "#counter");
      const first = await startedOn(await pageShowing(counter), {
        pageObjects: [Counter],
      });
      const second = await startedOn(await pageShowing(counter), {
        pageObjects: [Counter],
      });

      expect(await idOf(first, "OwnCounter")).toBe("po1");
      expect(await idOf(second, "OwnCounter")).toBe("po1");
    });

    it("come from the source the Host gives, so two pages that share it never give one id twice", async () => {
      const Counter = pageObjectRootedAt("SharedCounter", "#counter");
      const pageObjectIds = built.createPageObjectIdSource();
      const first = await startedOn(await pageShowing(counter), {
        pageObjects: [Counter],
        pageObjectIds,
      });
      const second = await startedOn(await pageShowing(counter), {
        pageObjects: [Counter],
        pageObjectIds,
      });

      expect(await idOf(first, "SharedCounter")).toBe("po1");
      expect(await idOf(second, "SharedCounter")).toBe("po2");
      await second.tools.run("SharedCounter.press", { id: "po2" } as never);
      await expect(
        second.tools.run("SharedCounter.press", { id: "po1" } as never)
      ).rejects.toThrow(/po1/);
    });
  });

  /** A page at `http://app.test/` whose documents are what `serve` answers per URL. */
  async function pageServing(
    serve: (url: URL) => string,
    first = "http://app.test/"
  ): Promise<Page> {
    const page = await browser.newPage();
    await page.route("http://app.test/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>ayme</title>${serve(new URL(route.request().url()))}`,
      })
    );
    await page.goto(first);
    return page;
  }

  it("answers an action that loads another document with that load alone", async () => {
    const page = await pageServing((url) =>
      url.pathname === "/two"
        ? "<p>Second document</p>"
        : `<section id="next"><button onclick="location.href = '/two'">Next</button></section><p>First document</p>`
    );
    const Next = pageObjectRootedAt("Next", "#next");
    const ayme = await startedOn(page, { pageObjects: [Next] });
    const tree = await pageObjects(ayme);
    const id = /Next (po\d+)/.exec(tree)?.[1];
    expect(id, tree).toBeDefined();

    const result = (await ayme.tools.run("Next.press", { id } as never)) as {
      url?: string;
    };

    expect(result.url).toBe("http://app.test/two");
    expect(JSON.stringify(result)).not.toContain("Second document");
  });

  it("answers once its action returned and the page settled, without asking the presence of the Page Object it returned", async () => {
    const page = await pageShowing("<h1>Sign in</h1>");
    let asked = 0;
    class Home {}
    built.ayme({
      present: () => {
        asked += 1;
        return false;
      },
    })(Home);
    class SignIn {
      logIn() {
        return new Home();
      }
    }
    built.registerCompiledPom(SignIn, {
      className: "SignIn",
      members: [],
      tools: [
        {
          methodName: "logIn",
          toolName: "SignIn.logIn",
          description: "Log in",
          parameters: [],
        },
      ],
      components: [],
    });
    const ayme = await startedOn(page, { pageObjects: [SignIn] });
    await pageObjects(ayme);

    expect(await ayme.tools.run("SignIn.logIn", {})).toMatchObject({
      settled: true,
    });
    expect(asked).toBe(0);
  });

  describe("a Run whose action goes on after it started a full load", () => {
    /**
     * A sign-in form whose submit loads `/next`, whose button says it was
     * pressed; with a session over it whose `SignIn.logIn` submits, waits
     * three seconds, past the Settled Page deadline, and then does `after`.
     */
    async function signingIn(after: (page: Page) => Promise<unknown>) {
      const page = await browser.newPage();
      await page.route("http://app.test/**", (route) =>
        route.fulfill({
          contentType: "text/html",
          body:
            new URL(route.request().url()).pathname === "/next"
              ? "<title>Next</title><button onclick=\"document.title = 'pressed'\">Go</button>"
              : '<title>Sign in</title><form method="post" action="/next"><button>Log in</button></form>',
        })
      );
      await page.goto("http://app.test/");
      class SignIn {
        constructor(readonly page: Page) {}
        async logIn() {
          await this.page.getByRole("button").click();
          await new Promise((resolve) => setTimeout(resolve, 3000));
          return after(this.page);
        }
      }
      built.registerCompiledPom(SignIn, {
        className: "SignIn",
        members: [],
        tools: [
          {
            methodName: "logIn",
            toolName: "SignIn.logIn",
            description: "Log in",
            parameters: [],
          },
        ],
        components: [],
      });
      const ayme = await startedOn(page, { pageObjects: [SignIn] });
      await pageObjects(ayme);
      return { page, ayme };
    }

    it("lasts until the action returns: the next Run starts after the action's last click", async () => {
      const { page, ayme } = await signingIn((next) =>
        next.getByRole("button").click()
      );

      const run = ayme.tools.run("SignIn.logIn", {});
      // Queued behind the first Run, it reads the title once its turn
      // comes.
      const next = ayme.tools.run("page_objects", {}).then(() => page.title());

      await run;
      expect(await next).toBe("pressed");
    });

    it("keeps what the action returns after the load", async () => {
      const { ayme } = await signingIn(async () => "signed in");

      expect(await ayme.tools.run("SignIn.logIn", {})).toMatchObject({
        url: "http://app.test/next",
        result: "signed in",
      });
    });

    it("fails with the error the action throws after the load", async () => {
      const { ayme } = await signingIn(async () => {
        throw new Error("The next page refused the sign-in.");
      });

      await expect(ayme.tools.run("SignIn.logIn", {})).rejects.toThrow(
        "The next page refused the sign-in."
      );
    });
  });
});

describe("a Session's Node Host, through the internal entry", () => {
  /** A Node Host over `page` on the Playwright `selectors` it is handed,
   * started. */
  async function hostOn(
    page: Page,
    pageObjects: Playwright.PlaywrightAymeOptions["pageObjects"],
    projectDir?: string
  ) {
    const ayme = internal.createNodeHost(
      { page, pageObjects, projectDir },
      selectors
    );
    stops.push(await ayme.start());
    return ayme;
  }

  it("answers a Run of a Page Object Tool with the short answer an agent reads, as the Caller it names, before anything read the page", async () => {
    const page = await pageShowing(
      '<section id="counter"><output>0</output><button>Add</button></section>' +
        "<script>document.querySelector('button').onclick = () => document.querySelector('output').textContent = '1'</script>"
    );
    const Counter = pageObjectRootedAt("Counter", "#counter");
    const ayme = await hostOn(page, [Counter]);

    const answer = await internal
      .pageObjectCallerOf(ayme, "ayme-command")
      .run("Counter.press", { id: "po1" });

    expect(answer).toEqual({
      settled: true,
      changes: 'Counter po1\n  button: button "Add" → button "Add" [active]',
    });
    expect(await page.locator("output").textContent()).toBe("1");
    expect(ayme.runs.list().at(-1)).toMatchObject({
      tool: "Counter.press",
      by: "ayme-command",
      status: "succeeded",
    });
  });

  it("names the tools of a class the Run brought onto the page, which had none of it before, in its answer alone", async () => {
    const page = await pageShowing(
      '<section id="counter"><button>Open</button></section>' +
        "<script>document.querySelector('button').onclick = () => document.body.insertAdjacentHTML('beforeend', '<section id=\"dialog\"><button>OK</button></section>')</script>"
    );
    const Counter = pageObjectRootedAt("Opener", "#counter");
    const Dialog = pageObjectRootedAt("Dialog", "#dialog");
    const ayme = await hostOn(page, [Counter, Dialog]);
    const caller = internal.pageObjectCallerOf(ayme, "ayme-command");

    expect(await caller.run("Opener.press", { id: "po1" })).toMatchObject({
      newTools: ["Dialog.press"],
    });
    expect(ayme.runs.list().at(-1)!.result).not.toHaveProperty("newTools");
    expect(await caller.run("Opener.press", { id: "po1" })).not.toHaveProperty(
      "newTools"
    );
  });

  it("lists the Page Object Tree, the tools, the URL and the title in one turn, once the Run under way has ended", async () => {
    const page = await pageShowing("<h1>Before</h1>");
    class Gate {
      constructor(readonly page: Page) {}
      async pass() {
        await this.page.waitForFunction(() => "open" in window, null, {
          timeout: 0,
        });
        await this.page.evaluate(() => {
          document.title = "After";
          document.querySelector("h1")!.textContent = "After";
        });
      }
      get heading(): ReturnType<Page["locator"]> {
        return this.page.getByRole("heading");
      }
    }
    built.ayme(Gate);
    built.registerCompiledPom(Gate, {
      className: "Gate",
      members: [{ memberName: "heading", kind: "locator", access: "getter" }],
      tools: [
        {
          methodName: "pass",
          toolName: "Gate.pass",
          description: "Wait until the gate opens",
          parameters: [],
        },
      ],
      components: [],
    });
    const ayme = await hostOn(page, [Gate]);
    const caller = internal.pageObjectCallerOf(ayme, "ayme-command");

    const run = caller.run("Gate.pass", {});
    let listed = false;
    const listing = caller.listing().finally(() => (listed = true));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(listed).toBe(false);
    await page.evaluate(() => Object.assign(window, { open: true }));

    await run;
    expect(await listing).toEqual({
      pageObjectTree: 'Gate\n  heading: heading "After" [level=1]',
      pageObjectCodeThrew: undefined,
      pageObjectCodeFailures: [],
      tools: expect.arrayContaining([
        expect.objectContaining({ name: "Gate.pass", available: true }),
      ]),
      url: "about:blank",
      title: "After",
    });
    expect(ayme.runs.list().at(-1)).toMatchObject({
      tool: "page_objects",
      by: "ayme-command",
    });
  });

  it("takes no Host's say over an action's calls on the public options: only the internal Node Host does", () => {
    const options: Playwright.PlaywrightAymeOptions = {
      page: undefined as unknown as Page,
      // @ts-expect-error The public options have no actionCalls.
      actionCalls: undefined,
    };
    expect(options).not.toHaveProperty("actionCalls", expect.anything());
  });

  // What a Host decides about each call is the page wrapper's, on a
  // scripted page in pageInstrumentation.test.ts; here, a Run the Host
  // stopped.
  describe("the Playwright calls of a Page Object Action's own code", () => {
    const counter =
      '<section id="counter"><output>0</output><button>Add</button></section>' +
      "<script>document.querySelector('button').onclick = () => document.querySelector('output').textContent = '1'</script>";

    /** A Node Host whose `before` hears each call of an action's own code,
     * told apart from ayme's reads as a Session tells them. */
    async function hostDeciding(
      page: Page,
      before: (answersAtOnce: boolean) => Promise<void> | undefined,
      stopped?: Promise<never>
    ) {
      const own = new AsyncLocalStorage<true>();
      const ayme = internal.createNodeHost(
        {
          page,
          pageObjects: [pageObjectRootedAt("Counter", "#counter")],
          actionCalls: {
            run: (action) => own.run(true, action),
            before: (answersAtOnce) =>
              own.getStore() ? before(answersAtOnce) : undefined,
            bind: (listener) => listener,
            stopped: () => (own.getStore() ? undefined : stopped),
          },
        },
        selectors
      );
      stops.push(await ayme.start());
      return Object.assign(internal.pageObjectCallerOf(ayme, "ayme-command"), {
        runs: () => ayme.runs.list(),
        window: internal.inspectorPortOf(ayme),
      });
    }

    it("a Run its Host stopped is logged failed with why at once, and what its action does afterwards is not: the Run still lasts until the action ends", async () => {
      const page = await pageShowing(counter);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      let stop: (why: Error) => void = () => {};
      const stopped = new Promise<never>((_, reject) => (stop = reject));
      stopped.catch(() => {});
      const caller = await hostDeciding(
        page,
        (answersAtOnce) => (answersAtOnce ? undefined : held),
        stopped
      );
      let ended = false;
      const run = caller.run("Counter.press", { id: "po1" });
      void run.then(
        () => (ended = true),
        () => (ended = true)
      );
      const log = () => caller.runs();
      await expect.poll(() => log().at(-1)?.status).toBe("running");
      stop(new Error("A confirm dialog is open on the tab."));
      await expect.poll(() => log().at(-1)?.status).toBe("failed");
      expect(ended).toBe(false);

      release();
      await run;

      expect(await page.locator("output").textContent()).toBe("1");
      expect(log().at(-1)).toMatchObject({
        tool: "Counter.press",
        status: "failed",
        error: "A confirm dialog is open on the tab.",
      });
    });

    it("a window's Run its Host stopped is told to the listening window as failed with why at once", async () => {
      const page = await pageShowing(counter);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      let stop: (why: Error) => void = () => {};
      const stopped = new Promise<never>((_, reject) => (stop = reject));
      stopped.catch(() => {});
      const { window } = await hostDeciding(
        page,
        (answersAtOnce) => (answersAtOnce ? undefined : held),
        stopped
      );
      const heard: {
        state?: { runs: readonly { status: string; error?: string }[] };
      }[] = [];
      const stopListening = window.subscribe((event) =>
        heard.push(event as (typeof heard)[number])
      );
      const lastRun = () => heard.at(-1)?.state?.runs.at(-1);

      const run = window.request("runTool", {
        name: "Counter.press",
        input: { id: "po1" },
        by: "inspector",
      });
      await expect.poll(() => lastRun()?.status).toBe("running");
      stop(new Error("A confirm dialog is open on the tab."));

      await expect.poll(lastRun).toMatchObject({
        status: "failed",
        error: "A confirm dialog is open on the tab.",
      });
      release();
      await run;
      stopListening();
    });
  });

  it("refuses a tool that is not a Page Object Tool as one there is not, in a Run the log records", async () => {
    const page = await pageShowing("<button>Save</button>");
    const ayme = await hostOn(page, []);

    await expect(
      internal.pageObjectCallerOf(ayme, "ayme-command").run("page_objects", {})
    ).rejects.toThrow('There is no tool "page_objects".');
    expect(ayme.runs.list().at(-1)).toMatchObject({
      tool: "page_objects",
      by: "ayme-command",
      status: "failed",
      error: 'RuntimeStateError: There is no tool "page_objects".',
    });
  });

  it("names a page of another in-page version before it refuses a tool that is not a Page Object Tool, as for one", async () => {
    const page = await pageShowing("<button>Save</button>");
    await built.createInPageHost("0.0.0-other").inPage(page).bound();
    const ayme = await hostOn(page, []);
    const caller = internal.pageObjectCallerOf(ayme, "ayme-command");

    for (const name of ["page_objects", "Nothing.here"])
      await expect(caller.run(name, {})).rejects.toThrow(
        "This document runs ayme's in-page module 0.0.0-other"
      );
  });

  it("keeps a Run whose action started a full load until the action returns, answers with the URL it loads and no Page Object Tree, and starts the next Run after it", async () => {
    const page = await browser.newPage();
    await page.route("http://app.test/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body:
          new URL(route.request().url()).pathname === "/home"
            ? "<title>Home</title><button onclick=\"document.title = 'pressed'\">Go</button>"
            : '<title>Sign in</title><form method="post" action="/home"><button>Log in</button></form>',
      })
    );
    await page.goto("http://app.test/");
    class SignIn {
      constructor(readonly page: Page) {}
      async logIn() {
        await this.page.getByRole("button").click();
        // Past the Settled Page deadline, on the page the load brought.
        await new Promise((resolve) => setTimeout(resolve, 3000));
        await this.page.getByRole("button").click();
        return "signed in";
      }
      title() {
        return this.page.title();
      }
    }
    built.registerCompiledPom(SignIn, {
      className: "SignIn",
      members: [],
      tools: [
        {
          methodName: "logIn",
          toolName: "SignIn.logIn",
          description: "Log in",
          parameters: [],
        },
        {
          methodName: "title",
          toolName: "SignIn.title",
          description: "The page's title",
          parameters: [],
        },
      ],
      components: [],
    });
    const ayme = await hostOn(page, [SignIn]);
    const caller = internal.pageObjectCallerOf(ayme, "ayme-command");

    const settled: string[] = [];
    const run = caller
      .run("SignIn.logIn", {})
      .finally(() => settled.push("logIn"));
    // Queued behind the first Run, it reads the title once its turn comes.
    const next = caller
      .run("SignIn.title", {})
      .finally(() => settled.push("title"));
    const [ran, read] = await Promise.all([run, next]);

    expect(ran).toEqual({
      settled: false,
      result: "signed in",
      url: "http://app.test/home",
    });
    expect(read).toMatchObject({ result: "pressed" });
    expect(settled).toEqual(["logIn", "title"]);
  });

  it("lists a member the document renders once it is parsed, to a read started while it was still loading", async () => {
    // The response holds back the tail that renders the member, so the
    // document is still parsing when the read starts.
    const server = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/html" });
      response.write(
        '<!doctype html><title>Slow</title><section id="counter">'
      );
      setTimeout(() => {
        response.end(
          "</section><script>document.querySelector('#counter').innerHTML = '<button>Add</button>'</script>"
        );
      }, 1_000);
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve)
    );
    stops.push(() => server.close());
    const { port } = server.address() as AddressInfo;
    const page = await browser.newPage();
    const ayme = await hostOn(page, [
      pageObjectRootedAt("Counter", "#counter"),
    ]);

    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "commit" });
    const listing = await internal
      .pageObjectCallerOf(ayme, "ayme-command")
      .listing();

    expect(listing.pageObjectTree).toContain('button: button "Add"');
  });

  // Page Object Code (GLOSSARY.md) that throws or rejects leaves out what
  // it would have read, and every output names it: the page_objects answer,
  // the listing `ayme tools` shows, and the console.
  describe("Page Object Code that throws or rejects", () => {
    const BLOCK =
      "Page Object Code threw on this Tab, so ayme leaves out what it reads:";
    const URL_PATTERN = new ReferenceError("URLPattern is not defined");
    const failing = {
      throws: () => {
        throw URL_PATTERN;
      },
      rejects: () => Promise.reject(URL_PATTERN),
    };

    function modelWith(
      className: string,
      options: AymeModelOptions<never>,
      parts: {
        members?: PomManifest["members"];
        tools?: PomManifest["tools"];
        components?: PomManifest["components"];
        define?: (Model: Playwright.PageObjectConstructor) => void;
      } = {}
    ) {
      class Model {
        constructor(readonly page: Page) {}
      }
      Object.defineProperty(Model, "name", { value: className });
      built.ayme(options)(Model);
      parts.define?.(Model);
      built.registerCompiledPom(Model, {
        className,
        members: parts.members ?? [],
        tools: parts.tools ?? [],
        components: parts.components ?? [],
      });
      return Model;
    }

    /** The names of the Page Object Tools among `tools`, which also list
     * ayme's own. */
    const pageObjectToolNames = (tools: readonly { name: string }[]) =>
      tools.map(({ name }) => name).filter((name) => name !== "page_objects");

    function constructorThrowing(className: string, fail: () => unknown) {
      class Model {
        constructor() {
          fail();
        }
      }
      Object.defineProperty(Model, "name", { value: className });
      built.ayme({})(Model);
      built.registerCompiledPom(Model, {
        className,
        members: [],
        tools: [
          { methodName: "a", toolName: `${className}.a`, parameters: [] },
        ],
        components: [],
      });
      return Model;
    }

    const defineOn =
      (name: string, descriptor: PropertyDescriptor) =>
      (Model: Playwright.PageObjectConstructor) =>
        Object.defineProperty(Model.prototype, name, descriptor);

    type Case = {
      /** The class whose code fails, with `fail` as that code. */
      model(fail: () => unknown): Playwright.PageObjectConstructor;
      /** The sentence each output names the failure with. */
      sentence: string;
      /** The failure as the listing's data field carries it. */
      failure: { where: string; what: PageObjectCodeKind; error: string };
      tree: string;
      /** The call it refuses, with `input`, and what it is refused with;
       * `listed` while the tool is still listed, as an unavailable one is. */
      refused?: {
        tool: string;
        input?: object;
        message: string;
        listed?: true;
      };
      /** How the code can fail, when it cannot do both. */
      fails?: readonly (keyof typeof failing)[];
    };
    const ERROR = "ReferenceError: URLPattern is not defined";
    // One case for each kind of Page Object Code: a kind without one fails
    // the type check, so no kind is left unreported.
    const cases = {
      constructor: {
        // `new` takes what a constructor returns and never awaits it, so a
        // constructor cannot reject: it only throws.
        fails: ["throws"],
        model: (fail) => constructorThrowing("ConstructorThrows", fail),
        sentence:
          "ConstructorThrows: its constructor threw ReferenceError: URLPattern is not defined.",
        failure: {
          where: "ConstructorThrows",
          what: "constructor",
          error: ERROR,
        },
        tree: "No Page Object is on the page.",
        // The class was left out of the session, so its tool is not listed.
        refused: {
          tool: "ConstructorThrows.a",
          message: `ConstructorThrows.a is unavailable: ConstructorThrows: its constructor threw ${ERROR}.`,
        },
      },
      present: {
        model: (fail) =>
          modelWith(
            "PresentThrows",
            { present: fail as never },
            {
              tools: [
                {
                  methodName: "a",
                  toolName: "PresentThrows.a",
                  parameters: [],
                },
              ],
              define: defineOn("a", { value: () => {} }),
            }
          ),
        sentence: `PresentThrows: its present predicate threw ${ERROR}.`,
        failure: { where: "PresentThrows", what: "present", error: ERROR },
        tree: "No Page Object is on the page.",
        refused: {
          tool: "PresentThrows.a",
          message: `PresentThrows.a is unavailable: PresentThrows: its present predicate threw ${ERROR}.`,
        },
      },
      root: {
        model: (fail) =>
          modelWith(
            "RootThrows",
            { root: fail as never },
            {
              tools: [
                { methodName: "a", toolName: "RootThrows.a", parameters: [] },
              ],
              define: defineOn("a", { value: () => {} }),
            }
          ),
        sentence: `RootThrows: its root predicate threw ${ERROR}.`,
        failure: { where: "RootThrows", what: "root", error: ERROR },
        tree: "No Page Object is on the page.",
        // A tool of a rooted Page Object is called by the id it had.
        refused: {
          tool: "RootThrows.a",
          input: { id: "po1" },
          message: `Cannot call RootThrows.a on Page Object "po1": RootThrows: its root predicate threw ${ERROR}.`,
        },
      },
      getter: {
        model: (fail) =>
          modelWith(
            "GetterThrows",
            {},
            {
              members: [
                {
                  memberName: "panel",
                  kind: "component",
                  access: "getter",
                  componentClassName: "Panel",
                  collection: false,
                },
              ],
              components: [
                {
                  className: "Panel",
                  members: [],
                  tools: [
                    { methodName: "c", toolName: "Panel.c", parameters: [] },
                  ],
                },
              ],
              define: defineOn("panel", { get: () => fail() }),
            }
          ),
        sentence: `GetterThrows.panel: its getter threw ${ERROR}.`,
        failure: { where: "GetterThrows.panel", what: "getter", error: ERROR },
        tree: "GetterThrows\n  panel: (threw, see above)",
        refused: {
          tool: "Panel.c",
          message: `Panel.c is unavailable: GetterThrows.panel: its getter threw ${ERROR}.`,
        },
      },
      method: {
        model: (fail) =>
          modelWith(
            "ChildThrows",
            {},
            {
              members: [
                {
                  memberName: "panels",
                  kind: "component",
                  access: "method",
                  componentClassName: "Panel",
                  collection: true,
                },
              ],
              components: [
                {
                  className: "Panel",
                  members: [],
                  tools: [
                    { methodName: "b", toolName: "Panel.b", parameters: [] },
                  ],
                },
              ],
              define: defineOn("panels", { value: () => fail() }),
            }
          ),
        sentence: `ChildThrows.panels: its method threw ${ERROR}.`,
        failure: { where: "ChildThrows.panels", what: "method", error: ERROR },
        tree: "ChildThrows\n  panels: (threw, see above)",
        // The tool of a child the method never gave.
        refused: {
          tool: "Panel.b",
          message: `Panel.b is unavailable: ChildThrows.panels: its method threw ${ERROR}.`,
        },
      },
      available: {
        model: (fail) =>
          modelWith(
            "AvailableThrows",
            {},
            {
              tools: [
                {
                  methodName: "save",
                  toolName: "AvailableThrows.save",
                  description: "Save",
                  parameters: [],
                },
              ],
              define: (Model) => {
                defineOn("save", { value: () => {} })(Model);
                built.ayme.action({ available: fail as never })(
                  Model.prototype,
                  "save",
                  Object.getOwnPropertyDescriptor(Model.prototype, "save")!
                );
              },
            }
          ),
        sentence: `AvailableThrows.save: its available predicate threw ${ERROR}.`,
        failure: {
          where: "AvailableThrows.save",
          what: "available",
          error: ERROR,
        },
        tree: "AvailableThrows",
        // The refusal names the tool once, so its reason leaves the name out.
        refused: {
          tool: "AvailableThrows.save",
          message: `AvailableThrows.save is unavailable: its available predicate threw ${ERROR}.`,
          listed: true,
        },
      },
    } satisfies Record<PageObjectCodeKind, Case>;

    describe.each(Object.entries(cases) as [string, Case][])(
      "its %s",
      (_kind, { model, sentence, failure, tree, refused, fails }) => {
        it.each(
          Object.entries(failing).filter(
            ([how]) => !fails || fails.includes(how as keyof typeof failing)
          )
        )(
          "%s: the page_objects answer and the listing name it after the Tab line, a call of the tool it affects says it, and the console logs it once",
          async (_how, fail) => {
            const logged = vi
              .spyOn(console, "error")
              .mockImplementation(() => {});
            try {
              const page = await pageShowing("<h1>Probe</h1>");
              const ayme = await hostOn(page, [model(fail)]);

              const listing = await internal
                .pageObjectCallerOf(ayme, "ayme-command")
                .listing();

              const block = `${BLOCK}\n- ${sentence}`;
              expect(listing.pageObjectCodeThrew).toBe(block);
              // The listing hands the tree and the block apart; the app's
              // page_objects answer starts with the block.
              expect(listing.pageObjectTree).toBe(tree);
              expect(listing.pageObjectCodeFailures).toEqual([failure]);
              expect(await pageObjects(ayme)).toBe(`${block}\n${tree}`);
              if (refused) {
                if (refused.listed)
                  expect(listing.tools).toContainEqual(
                    expect.objectContaining({
                      name: refused.tool,
                      available: false,
                      reason: sentence,
                    })
                  );
                const call = internal
                  .pageObjectCallerOf(ayme, "ayme-command")
                  .run(refused.tool, refused.input ?? {});
                // The refusal carries the failures, as a refused call's
                // JSON answer lists them.
                await expect(call).rejects.toMatchObject({
                  message: refused.message,
                  pageObjectCodeFailures: [failure],
                });
              }
              expect(
                logged.mock.calls.filter(([text]) => text === sentence)
              ).toHaveLength(1);
            } finally {
              logged.mockRestore();
            }
          }
        );
      }
    );

    const toolA = [
      { methodName: "a", toolName: "Absent.a", parameters: [] },
    ] as const;

    it("answers a call of a tool whose Page Object is simply absent that its Page Object is not on the page, and lists no failure", async () => {
      const Absent = modelWith(
        "Absent",
        { present: () => false },
        { tools: toolA, define: defineOn("a", { value: () => {} }) }
      );
      const page = await pageShowing("<h1>Probe</h1>");
      const ayme = await hostOn(page, [Absent]);
      const caller = internal.pageObjectCallerOf(ayme, "ayme-command");

      const refusal = (await caller
        .run("Absent.a", {})
        .catch((error: unknown) => error)) as Error;
      expect(refusal.message).toBe(
        "Absent.a is unavailable: its Page Object is not on the page."
      );
      expect(refusal).not.toHaveProperty("pageObjectCodeFailures");
      expect((await caller.listing()).pageObjectCodeFailures).toEqual([]);
    });

    it("names the ancestor whose present predicate threw to a call of a tool of the Page Object it holds", async () => {
      const Outer = modelWith(
        "Outer",
        { present: failing.throws as never },
        {
          members: [
            {
              memberName: "inner",
              kind: "component",
              access: "getter",
              componentClassName: "Inner",
              collection: false,
            },
          ],
          components: [
            {
              className: "Inner",
              members: [],
              tools: [{ methodName: "c", toolName: "Inner.c", parameters: [] }],
            },
          ],
          define: defineOn("inner", { get: () => ({}) }),
        }
      );
      const page = await pageShowing("<h1>Probe</h1>");
      const ayme = await hostOn(page, [Outer]);

      await expect(
        internal.pageObjectCallerOf(ayme, "ayme-command").run("Inner.c", {})
      ).rejects.toMatchObject({
        message: `Inner.c is unavailable: Outer: its present predicate threw ${ERROR}.`,
      });
    });

    it("keeps the path of a nested Page Object's available predicate that threw, and names the tool once", async () => {
      class Cart {
        constructor(readonly page: Page) {}
        save() {}
      }
      built.ayme(Cart);
      built.ayme.action({ available: failing.throws as never })(
        Cart.prototype,
        "save",
        Object.getOwnPropertyDescriptor(Cart.prototype, "save")!
      );
      const Shop = modelWith(
        "Shop",
        {},
        {
          members: [
            {
              memberName: "cart",
              kind: "component",
              access: "getter",
              componentClassName: "Cart",
              collection: false,
            },
          ],
          components: [
            {
              className: "Cart",
              members: [],
              tools: [
                { methodName: "save", toolName: "Cart.save", parameters: [] },
              ],
            },
          ],
          define: defineOn("cart", { get: () => new Cart(undefined as never) }),
        }
      );
      const page = await pageShowing("<h1>Probe</h1>");
      const ayme = await hostOn(page, [Shop]);

      await expect(
        internal.pageObjectCallerOf(ayme, "ayme-command").run("Cart.save", {})
      ).rejects.toMatchObject({
        message: `Cart.save is unavailable: Shop.cart.save: its available predicate threw ${ERROR}.`,
      });
    });

    it("answers a call by id of a rooted Page Object that is not on the page that so, though an ancestor that could hold it threw", async () => {
      const Cart = pageObjectRootedAt("Cart", "#nope");
      const Shop = modelWith(
        "Shop",
        { present: failing.throws as never },
        {
          members: [
            {
              memberName: "cart",
              kind: "component",
              access: "getter",
              componentClassName: "Cart",
              collection: false,
            },
          ],
          components: [
            {
              className: "Cart",
              members: [
                { memberName: "root", kind: "locator", access: "getter" },
                { memberName: "button", kind: "locator", access: "getter" },
              ],
              tools: [
                {
                  methodName: "press",
                  toolName: "Cart.press",
                  description: "Press the button",
                  parameters: [],
                },
              ],
            },
          ],
          define: defineOn("cart", {
            get(this: { page: Page }) {
              return new Cart(this.page);
            },
          }),
        }
      );
      const page = await pageShowing("<h1>Probe</h1>");
      const ayme = await hostOn(page, [Shop, Cart]);

      await expect(
        internal
          .pageObjectCallerOf(ayme, "ayme-command")
          .run("Cart.press", { id: "po1" })
      ).rejects.toMatchObject({
        message:
          'Cannot call Cart.press on Page Object "po1": it is not on the page.',
      });
    });

    it("lists no failures on what a call's action threw, which is no refusal", async () => {
      class Boom {
        constructor(readonly page: Page) {}
        go() {
          throw new Error("the action threw");
        }
      }
      built.ayme(Boom);
      built.registerCompiledPom(Boom, {
        className: "Boom",
        members: [],
        tools: [{ methodName: "go", toolName: "Boom.go", parameters: [] }],
        components: [],
      });
      const Broken = modelWith("Broken", { present: failing.throws as never });
      const page = await pageShowing("<h1>Probe</h1>");
      const ayme = await hostOn(page, [Boom, Broken]);

      const error = (await internal
        .pageObjectCallerOf(ayme, "ayme-command")
        .run("Boom.go", {})
        .catch((thrown: unknown) => thrown)) as Error;

      expect(error.message).toBe("the action threw");
      expect(error).not.toHaveProperty("pageObjectCodeFailures");
    });

    it("names the failure of the Page Object the tool belongs to, not that of a Page Object beside it", async () => {
      const Broken = modelWith(
        "Broken",
        { present: failing.throws as never },
        { tools: toolA.map((tool) => ({ ...tool, toolName: "Broken.a" })) }
      );
      const Absent = modelWith(
        "Absent",
        { present: () => false },
        { tools: toolA, define: defineOn("a", { value: () => {} }) }
      );
      const page = await pageShowing("<h1>Probe</h1>");
      const ayme = await hostOn(page, [Broken, Absent]);

      await expect(
        internal.pageObjectCallerOf(ayme, "ayme-command").run("Absent.a", {})
      ).rejects.toMatchObject({
        message: "Absent.a is unavailable: its Page Object is not on the page.",
      });
    });

    it("lists one line for a present predicate that throws in a base class shared by 15 classes, naming three and counting the rest", async () => {
      const Base = modelWith("Base", { present: failing.throws as never });
      const subclasses = Array.from({ length: 15 }, (_, index) => {
        class Sub extends Base {}
        Object.defineProperty(Sub, "name", { value: `Sub${index}` });
        built.ayme(Sub);
        built.registerCompiledPom(Sub, {
          className: `Sub${index}`,
          members: [],
          tools: [],
          components: [],
        });
        return Sub;
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const page = await pageShowing("<h1>Probe</h1>");
        const ayme = await hostOn(page, subclasses);

        const listing = await internal
          .pageObjectCallerOf(ayme, "ayme-command")
          .listing();

        expect(listing.pageObjectCodeThrew).toBe(
          `${BLOCK}\n- Sub0, Sub1, Sub2 and 12 more: their present predicate threw ReferenceError: URLPattern is not defined.`
        );
      } finally {
        logged.mockRestore();
      }
    });

    it("ends each output's sentence with the file and line of the code that threw, when the Host is given the project folder", async () => {
      // This file stands for the project's source: the predicate below
      // throws in it, and the frames of ayme's own dist, which sit in the
      // folder too, come after it.
      const projectDir = join(dirname(fileURLToPath(import.meta.url)), "..");
      const Located = modelWith("Located", {
        present: () => {
          throw new ReferenceError("URLPattern is not defined");
        },
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const page = await pageShowing("<h1>Probe</h1>");
        const ayme = await hostOn(page, [Located], projectDir);

        const listing = await internal
          .pageObjectCallerOf(ayme, "ayme-command")
          .listing();

        const sentence = String.raw`Located: its present predicate threw ReferenceError: URLPattern is not defined\. \(src/playwright\.node\.test\.ts:\d+\)`;
        expect(listing.pageObjectCodeThrew).toMatch(
          new RegExp(`^${BLOCK}\\n- ${sentence}$`)
        );
        expect(await pageObjects(ayme)).toMatch(
          new RegExp(`^${BLOCK}\\n- ${sentence}\\n`)
        );
        expect(logged).toHaveBeenCalledWith(
          expect.stringMatching(new RegExp(`^${sentence}$`))
        );
      } finally {
        logged.mockRestore();
      }
    });

    it("ends the sentence of a getter, a method and an available predicate with their location too, and a group that shares one with it", async () => {
      const projectDir = join(dirname(fileURLToPath(import.meta.url)), "..");
      const boom = () => {
        throw new ReferenceError("URLPattern is not defined");
      };
      const WithChildren = modelWith(
        "WithChildren",
        {},
        {
          members: [
            { memberName: "panel", kind: "locator", access: "getter" },
            {
              memberName: "panels",
              kind: "component",
              access: "method",
              componentClassName: "Panel",
              collection: true,
            },
          ],
          components: [{ className: "Panel", members: [], tools: [] }],
          tools: [
            {
              methodName: "save",
              toolName: "WithChildren.save",
              parameters: [],
            },
          ],
          define: (Model) => {
            defineOn("panel", { get: boom })(Model);
            defineOn("panels", { value: boom })(Model);
            defineOn("save", { value: () => {} })(Model);
            built.ayme.action({ available: boom as never })(
              Model.prototype,
              "save",
              Object.getOwnPropertyDescriptor(Model.prototype, "save")!
            );
          },
        }
      );
      const Base = modelWith("Base", { present: boom as never });
      const subclasses = ["A", "B", "C", "D"].map((name) => {
        class Sub extends Base {}
        Object.defineProperty(Sub, "name", { value: `Sub${name}` });
        built.ayme(Sub);
        built.registerCompiledPom(Sub, {
          className: `Sub${name}`,
          members: [],
          tools: [],
          components: [],
        });
        return Sub;
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const page = await pageShowing("<h1>Probe</h1>");
        const ayme = await hostOn(
          page,
          [WithChildren, ...subclasses],
          projectDir
        );

        const { pageObjectCodeThrew } = await internal
          .pageObjectCallerOf(ayme, "ayme-command")
          .listing();

        const at = String.raw`\(src/playwright\.node\.test\.ts:\d+\)`;
        const threw = "threw ReferenceError: URLPattern is not defined\\.";
        for (const line of [
          `WithChildren\\.panel: its getter ${threw} ${at}`,
          `WithChildren\\.panels: its method ${threw} ${at}`,
          `WithChildren\\.save: its available predicate ${threw} ${at}`,
          `SubA, SubB, SubC and 1 more: their present predicate ${threw} ${at}`,
        ])
          expect(pageObjectCodeThrew).toMatch(
            new RegExp(`\\n- ${line}(\\n|$)`)
          );
      } finally {
        logged.mockRestore();
      }
    });

    it.each([
      ["null", () => null],
      ["not a string", () => ({ frames: [] })],
      [
        "a getter that throws",
        () => {
          throw new Error("stack unreadable");
        },
      ],
    ])(
      "ends the sentence without a location when the error's stack is %s, and throws nothing more",
      async (_, read) => {
        const projectDir = join(dirname(fileURLToPath(import.meta.url)), "..");
        const Odd = modelWith("Odd", {
          present: () => {
            const error = new RangeError("odd stack");
            Object.defineProperty(error, "stack", { get: read });
            throw error;
          },
        });
        const logged = vi.spyOn(console, "error").mockImplementation(() => {});
        try {
          const page = await pageShowing("<h1>Probe</h1>");
          const ayme = await hostOn(page, [Odd], projectDir);

          const listing = await internal
            .pageObjectCallerOf(ayme, "ayme-command")
            .listing();

          expect(listing.pageObjectCodeThrew).toBe(
            `${BLOCK}\n- Odd: its present predicate threw RangeError: odd stack.`
          );
        } finally {
          logged.mockRestore();
        }
      }
    );

    it("names a nested Page Object by its path, and leaves a failure that stopped out of the next answer", async () => {
      let fail = true;
      const page = await pageShowing("<h1>Probe</h1>");
      const Panel = modelWith("Panel", {
        present: () => {
          if (fail) throw URL_PATTERN;
          return true;
        },
      });
      class Shell {
        readonly panel: InstanceType<typeof Panel>;
        constructor(readonly page: Page) {
          this.panel = new Panel(page);
        }
      }
      built.ayme(Shell);
      built.registerCompiledPom(Shell, {
        className: "Shell",
        members: [
          {
            memberName: "panel",
            kind: "component",
            access: "field",
            componentClassName: "Panel",
            collection: false,
          },
        ],
        tools: [],
        components: [{ className: "Panel", members: [], tools: [] }],
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ayme = await hostOn(page, [Shell]);
        const caller = internal.pageObjectCallerOf(ayme, "ayme-command");

        const sentence =
          "Panel at Shell.panel: its present predicate threw ReferenceError: URLPattern is not defined.";
        expect((await caller.listing()).pageObjectCodeThrew).toBe(
          `${BLOCK}\n- ${sentence}`
        );
        expect(logged).toHaveBeenCalledWith(sentence);

        fail = false;
        const listing = await caller.listing();
        expect(listing.pageObjectCodeThrew).toBeUndefined();
        expect(listing.pageObjectTree).toBe("Shell\n  panel: Panel");
      } finally {
        logged.mockRestore();
      }
    });

    it("names the failure the tree was read with, though the predicate recovers before the read ends", async () => {
      // The read probes the page, builds the tree from that observation,
      // then captures the page, which probes again: the predicate throws in
      // the first and holds in the second.
      let calls = 0;
      let throwsAt = -1;
      const page = await pageShowing("<h1>Probe</h1>");
      const Flaky = modelWith("Flaky", {
        present: () => {
          if (calls++ === throwsAt) throw URL_PATTERN;
          return true;
        },
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ayme = await hostOn(page, [Flaky]);
        const caller = internal.pageObjectCallerOf(ayme, "ayme-command");
        await caller.listing();
        throwsAt = calls;

        const listing = await caller.listing();

        expect(listing).toMatchObject({
          pageObjectTree: "No Page Object is on the page.",
          pageObjectCodeThrew: `${BLOCK}\n- Flaky: its present predicate threw ReferenceError: URLPattern is not defined.`,
        });
      } finally {
        logged.mockRestore();
      }
    });

    it("drops only the class whose constructor throws on a Tab's first start: the other class keeps its tools, and its failure follows the Tab line", async () => {
      const page = await pageShowing(
        '<section id="good"><button>Add</button></section>'
      );
      const Good = pageObjectRootedAt("Good", "#good");
      const Bad = constructorThrowing("Bad", failing.throws);
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ayme = await hostOn(page, [Bad, Good]);
        const caller = internal.pageObjectCallerOf(ayme, "ayme-command");

        const listing = await caller.listing();

        expect(listing.pageObjectCodeThrew).toBe(
          `${BLOCK}\n- Bad: its constructor threw ReferenceError: URLPattern is not defined.`
        );
        expect(listing.pageObjectTree).toContain("Good");
        expect(listing.pageObjectTree).not.toContain("Bad");
        expect(pageObjectToolNames(listing.tools)).toEqual(["Good.press"]);
        await expect(
          caller.run("Good.press", { id: "po1" })
        ).resolves.toMatchObject({ settled: true });
        expect(
          logged.mock.calls.filter(
            ([text]) =>
              text ===
              "Bad: its constructor threw ReferenceError: URLPattern is not defined."
          )
        ).toHaveLength(1);
      } finally {
        logged.mockRestore();
      }
    });

    it("refuses a whole Swap when a rebuilt class's constructor throws, naming the class and the error, and the Tab keeps its current Page Objects", async () => {
      const page = await pageShowing(
        '<section id="good"><button>Add</button></section>'
      );
      const Good = pageObjectRootedAt("Good", "#good");
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ayme = await hostOn(page, [Good]);
        const caller = internal.pageObjectCallerOf(ayme, "ayme-command");
        const rebuilt = [
          pageObjectRootedAt("Good", "#good"),
          constructorThrowing("Bad", failing.throws),
        ];

        expect(() =>
          internal.replacePageObjects(ayme, [Good], rebuilt)
        ).toThrow(
          "Bad: its constructor threw ReferenceError: URLPattern is not defined."
        );

        const listing = await caller.listing();
        expect(listing.pageObjectCodeThrew).toBeUndefined();
        expect(pageObjectToolNames(listing.tools)).toEqual(["Good.press"]);
        await expect(
          caller.run("Good.press", { id: "po1" })
        ).resolves.toMatchObject({ settled: true });
      } finally {
        logged.mockRestore();
      }
    });

    it("drops a class whose constructor throws a value with no text, as it does any other", async () => {
      const page = await pageShowing("<h1>Probe</h1>");
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ayme = await hostOn(page, [
          constructorThrowing("Bad", () => {
            throw Object.create(null);
          }),
        ]);

        const listing = await internal
          .pageObjectCallerOf(ayme, "ayme-command")
          .listing();

        expect(listing.pageObjectCodeThrew).toBe(
          `${BLOCK}\n- Bad: its constructor threw an unreadable value.`
        );
      } finally {
        logged.mockRestore();
      }
    });
  });

  describe("ayme's own diagnostics that leave something absent", () => {
    const OWN_BLOCK = "ayme leaves out what it can't read on this Tab:";

    it("lists a root that matches several elements after the Tab line, in its console wording, though no code threw", async () => {
      const page = await pageShowing(
        "<ul><li><button>Add</button></li><li><button>Add</button></li></ul>"
      );
      const Drawer = pageObjectRootedAt("Drawer", "li");
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ayme = await hostOn(page, [Drawer]);

        const listing = await internal
          .pageObjectCallerOf(ayme, "ayme-command")
          .listing();

        const sentence = "Drawer: its root matches 2 elements.";
        expect(listing.pageObjectCodeThrew).toBe(`${OWN_BLOCK}\n- ${sentence}`);
        expect(await pageObjects(ayme)).toMatch(
          new RegExp(`^${OWN_BLOCK}\\n- ${sentence.replace(".", "\\.")}\\n`)
        );
        // Not Page Object Code that threw, so --json's field has none.
        expect(listing.pageObjectCodeFailures).toEqual([]);
        expect(logged).toHaveBeenCalledWith(sentence);
      } finally {
        logged.mockRestore();
      }
    });

    it("lists two classes sharing one name, in the console's wording, and the class that was registered first keeps its tools", async () => {
      const page = await pageShowing(
        '<section id="first"><button>Add</button></section>'
      );
      const First = pageObjectRootedAt("Dialog", "#first");
      const Second = pageObjectRootedAt("Dialog", "#second");
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ayme = await hostOn(page, [First, Second]);

        const listing = await internal
          .pageObjectCallerOf(ayme, "ayme-command")
          .listing();

        const sentence =
          'Cannot register the Page Object "Dialog": a different class with that name is already registered.';
        expect(listing.pageObjectCodeThrew).toBe(`${OWN_BLOCK}\n- ${sentence}`);
        expect(listing.pageObjectCodeFailures).toEqual([]);
        expect(listing.pageObjectTree).toContain("Dialog");
        expect(logged).toHaveBeenCalledWith(
          expect.objectContaining({ message: sentence })
        );
      } finally {
        logged.mockRestore();
      }
    });

    it("lists a child that is not a Locator, in its console wording", async () => {
      const page = await pageShowing("<h1>Probe</h1>");
      class Broken {
        link = {};
        get root() {
          return this.page.locator("h1");
        }
        constructor(private readonly page: Page) {}
      }
      built.ayme({ root: (self: Broken) => self.root })(Broken);
      built.registerCompiledPom(Broken, {
        className: "Broken",
        members: [
          { memberName: "root", kind: "locator", access: "getter" },
          {
            memberName: "link",
            kind: "locator",
            access: "field",
            collection: false,
          },
        ],
        tools: [],
        components: [],
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ayme = await hostOn(page, [Broken]);

        const listing = await internal
          .pageObjectCallerOf(ayme, "ayme-command")
          .listing();

        const sentence = "Broken: its link is not a browser locator.";
        expect(listing.pageObjectCodeThrew).toBe(`${OWN_BLOCK}\n- ${sentence}`);
        expect(listing.pageObjectCodeFailures).toEqual([]);
        expect(logged).toHaveBeenCalledWith(sentence);
      } finally {
        logged.mockRestore();
      }
    });

    it("lists a root that is not a Locator, in its console wording", async () => {
      const page = await pageShowing("<h1>Probe</h1>");
      class Shell {}
      built.ayme({ root: () => undefined as never })(Shell);
      built.registerCompiledPom(Shell, {
        className: "Shell",
        members: [],
        tools: [],
        components: [],
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ayme = await hostOn(page, [Shell]);

        const listing = await internal
          .pageObjectCallerOf(ayme, "ayme-command")
          .listing();

        const sentence = "Shell: its root is not a browser locator.";
        expect(listing.pageObjectCodeThrew).toBe(`${OWN_BLOCK}\n- ${sentence}`);
        expect(listing.pageObjectCodeFailures).toEqual([]);
        expect(logged).toHaveBeenCalledWith(sentence);
      } finally {
        logged.mockRestore();
      }
    });

    it("lists a component child that is not an object, naming its class and path, in its console wording", async () => {
      const page = await pageShowing("<h1>Probe</h1>");
      class Panel {}
      built.ayme({})(Panel);
      class Shell {
        panel: unknown = null;
      }
      built.ayme({})(Shell);
      built.registerCompiledPom(Shell, {
        className: "Shell",
        members: [
          {
            memberName: "panel",
            kind: "component",
            access: "field",
            componentClassName: "Panel",
            collection: false,
          },
        ],
        tools: [],
        components: [{ className: "Panel", members: [], tools: [] }],
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ayme = await hostOn(page, [Shell]);

        const listing = await internal
          .pageObjectCallerOf(ayme, "ayme-command")
          .listing();

        const sentence = "Panel at Shell.panel: it is not an object.";
        expect(listing.pageObjectCodeThrew).toBe(`${OWN_BLOCK}\n- ${sentence}`);
        expect(listing.pageObjectCodeFailures).toEqual([]);
        expect(logged).toHaveBeenCalledWith(sentence);
      } finally {
        logged.mockRestore();
      }
    });

    it("keeps the Page Object Code that threw under its own heading when no diagnostic joins it, and lists both under the diagnostics' heading when one does", async () => {
      const page = await pageShowing("<ul><li>a</li><li>b</li></ul>");
      const Drawer = pageObjectRootedAt("Drawer", "li");
      const Throws = (() => {
        class Throws {}
        Object.defineProperty(Throws, "name", { value: "PresentThrows" });
        built.ayme({
          present: () => {
            throw new ReferenceError("URLPattern is not defined");
          },
        })(Throws);
        built.registerCompiledPom(Throws, {
          className: "PresentThrows",
          members: [],
          tools: [],
          components: [],
        });
        return Throws;
      })();
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ayme = await hostOn(page, [Throws, Drawer]);

        const listing = await internal
          .pageObjectCallerOf(ayme, "ayme-command")
          .listing();

        expect(listing.pageObjectCodeThrew).toBe(
          `${OWN_BLOCK}\n- PresentThrows: its present predicate threw ReferenceError: URLPattern is not defined.\n- Drawer: its root matches 2 elements.`
        );
        // Only the Page Object Code that threw is in --json's field.
        expect(listing.pageObjectCodeFailures).toEqual([
          {
            where: "PresentThrows",
            what: "present",
            error: "ReferenceError: URLPattern is not defined",
          },
        ]);
      } finally {
        logged.mockRestore();
      }
    });

    it("leaves out a Locator child declared as one that matches several elements, a warning that leaves nothing out", async () => {
      const page = await pageShowing(
        '<section id="drawer"><button>A</button><button>B</button></section>'
      );
      class Drawer {
        constructor(private readonly page: Page) {}
        get root() {
          return this.page.locator("#drawer");
        }
        get close() {
          return this.root.getByRole("button");
        }
      }
      built.ayme({ root: (self: Drawer) => self.root })(Drawer);
      built.registerCompiledPom(Drawer, {
        className: "Drawer",
        members: [
          { memberName: "root", kind: "locator", access: "getter" },
          {
            memberName: "close",
            kind: "locator",
            access: "getter",
            collection: false,
          },
        ],
        tools: [],
        components: [],
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ayme = await hostOn(page, [Drawer]);

        const listing = await internal
          .pageObjectCallerOf(ayme, "ayme-command")
          .listing();

        expect(listing.pageObjectCodeThrew).toBeUndefined();
        expect(logged).toHaveBeenCalledWith(
          "Drawer: its close matches 2 elements."
        );
      } finally {
        logged.mockRestore();
      }
    });

    it("says nothing of a diagnostic once it has stopped", async () => {
      const page = await pageShowing("<ul><li>a</li><li>b</li></ul>");
      const Drawer = pageObjectRootedAt("Drawer", "li");
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        const ayme = await hostOn(page, [Drawer]);
        const caller = internal.pageObjectCallerOf(ayme, "ayme-command");
        expect((await caller.listing()).pageObjectCodeThrew).toBeDefined();

        await page.evaluate(() => document.querySelector("li")?.remove());

        expect((await caller.listing()).pageObjectCodeThrew).toBeUndefined();
      } finally {
        logged.mockRestore();
      }
    });
  });
});
