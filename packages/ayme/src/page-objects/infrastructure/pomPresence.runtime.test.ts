import type { Locator, Page } from "@playwright/test";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { inspectorPortOf, observePageObjects } from "../../internal";
import type { InspectorState, PomManifest } from "../../shared";
import { ayme } from "../domain";
import { rootOf } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageObjectToolNames,
  pageObjectTree,
  pageShowing,
  useChromium,
  action,
} from "../../../testing/nodeHost.testSupport";

// A Page Object Model that declares when it is on the page, observed on a
// real page by a Node Host, and what its tool list and Page Object Tree say
// about it.

useChromium();

const root = { memberName: "root", kind: "locator", access: "field" } as const;
const pageManifest = (
  className: string,
  members: PomManifest["members"] = []
): PomManifest => ({
  className,
  members,
  tools: [action("open", `${className}.open`)],
  components: [],
});
describe("Page Object Presence by predicate", () => {
  it.each([
    ["a synchronous", (self: { onPage: boolean }) => self.onPage],
    ["an asynchronous", async (self: { onPage: boolean }) => self.onPage],
  ])(
    "lists the tools of a model with %s present predicate only while it holds",
    async (_label, present) => {
      class SettingsPage {
        onPage = false;
        open() {}
      }
      ayme({ present })(SettingsPage);
      compiled(SettingsPage, pageManifest("SettingsPage"));
      const host = await hostOn(await pageShowing(""), [SettingsPage]);
      const settings = host.pom.get(SettingsPage);
      await observePageObjects(host);
      expect(pageObjectToolNames(host)).toEqual([]);

      settings.onPage = true;
      await observePageObjects(host);
      expect(pageObjectToolNames(host)).toEqual(["SettingsPage.open"]);

      settings.onPage = false;
      await observePageObjects(host);
      expect(pageObjectToolNames(host)).toEqual([]);
    }
  );

  it("refuses a call of an absent Page Object's tool with the Page Object Code that threw, or as not on the page when none did", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore());
    class Broken {
      open() {}
    }
    ayme({
      present: () => {
        throw new Error("no URLPattern");
      },
    })(Broken);
    class Away {
      open() {}
    }
    ayme({ present: () => false })(Away);
    for (const Model of [Broken, Away])
      compiled(Model, pageManifest(Model.name));
    const host = await hostOn(await pageShowing(""), [Broken, Away]);
    await observePageObjects(host);

    await expect(host.tools.run("Broken.open" as never, {})).rejects.toThrow(
      "Broken.open is unavailable: Broken: its present predicate threw no URLPattern."
    );
    await expect(host.tools.run("Away.open" as never, {})).rejects.toThrow(
      "Away.open is unavailable: its Page Object is not on the page."
    );
  });

  it("makes a subclass present by the nearest class that declares a predicate", async () => {
    abstract class AppPage {
      onPage = false;
      open() {}
    }
    ayme({ present: (self: AppPage) => self.onPage })(AppPage);
    // Undecorated, and decorated without a predicate: both inherit the base's.
    class ProjectPage extends AppPage {}
    class SettingsPage extends AppPage {}
    ayme(SettingsPage);
    // Its own predicate wins over the base's, and its subclass inherits it.
    class HelpPage extends AppPage {}
    ayme({ present: () => true })(HelpPage);
    class FaqPage extends HelpPage {}
    const models = [ProjectPage, SettingsPage, HelpPage, FaqPage];
    for (const Model of models) compiled(Model, pageManifest(Model.name));
    const host = await hostOn(await pageShowing(""), models);
    await observePageObjects(host);
    expect(pageObjectToolNames(host)).toEqual([
      "HelpPage.open",
      "FaqPage.open",
    ]);

    host.pom.get(ProjectPage).onPage = true;
    await observePageObjects(host);
    expect(pageObjectToolNames(host)).toEqual([
      "ProjectPage.open",
      "HelpPage.open",
      "FaqPage.open",
    ]);
  });

  it("lists a page present by its URL across history.pushState and back, without a DOM mutation", async () => {
    abstract class AppPage {
      abstract readonly path: RegExp;
      constructor(readonly page: Page) {}
      open() {}
    }
    const onPage = (self: AppPage) =>
      self.path.test(new URL(self.page.url()).pathname);
    ayme({ present: onPage })(AppPage);
    class ProjectPage extends AppPage {
      readonly path = /^\/projects\/[^/]+$/;
    }
    compiled(ProjectPage, pageManifest("ProjectPage"));
    const page = await pageShowing("", { url: "/" });
    const host = await hostOn(page, [ProjectPage]);
    await observePageObjects(host);
    expect(pageObjectToolNames(host)).toEqual([]);

    const history = (change: "pushState" | "replaceState", path: string) =>
      page.evaluate(([change, path]) => window.history[change]({}, "", path), [
        change,
        path,
      ] as const);
    await history("pushState", "/projects/7");
    await vi.waitFor(() =>
      expect(pageObjectToolNames(host)).toEqual(["ProjectPage.open"])
    );
    await history("replaceState", "/projects/7/settings");
    await vi.waitFor(() => expect(pageObjectToolNames(host)).toEqual([]));
    await history("replaceState", "/projects/8");
    await vi.waitFor(() =>
      expect(pageObjectToolNames(host)).toEqual(["ProjectPage.open"])
    );
    await page.goBack();
    await vi.waitFor(() => expect(pageObjectToolNames(host)).toEqual([]));
  });

  it("asks the predicate with the observation, never with a call, and reads no member of an absent model", async () => {
    let reads = 0;
    class ListPage {
      onPage = false;
      opened = 0;
      constructor(readonly page: Page) {}
      get items() {
        reads += 1;
        return this.page.locator("#items li");
      }
      open() {
        this.opened += 1;
      }
    }
    const present = vi.fn((self: ListPage) => self.onPage);
    ayme({ present })(ListPage);
    compiled(
      ListPage,
      pageManifest("ListPage", [
        { memberName: "items", kind: "locator", access: "getter" },
      ])
    );
    const host = await hostOn(
      await pageShowing('<ul id="items"><li>One</li></ul>'),
      [ListPage]
    );
    const list = host.pom.get(ListPage);
    await observePageObjects(host);
    expect(present).toHaveBeenCalledWith(list);
    expect(reads).toBe(0);

    list.onPage = true;
    await observePageObjects(host);
    expect(reads).toBe(1);
    expect(pageObjectToolNames(host)).toEqual(["ListPage.open"]);

    // The page did not change, so no observation ran between the predicate
    // changing its mind and the call: the call goes by the last observation.
    list.onPage = false;
    await host.tools.run("ListPage.open", {});
    expect(list.opened).toBe(1);
    await observePageObjects(host);
    expect(pageObjectToolNames(host)).toEqual([]);
    await expect(host.tools.run("ListPage.open", {})).rejects.toThrow(
      "ListPage.open is unavailable: its Page Object is not on the page."
    );
    expect(list.opened).toBe(1);
  });

  it.each(["present", "root"] as const)(
    "makes a model whose %s predicate throws absent, logs the error once, and the page_objects tool names it",
    async (option) => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      onTestFinished(() => logged.mockRestore());
      class ProjectPage {
        open() {}
      }
      ayme({
        [option]: () => {
          throw new TypeError("store is undefined");
        },
      })(ProjectPage);
      compiled(ProjectPage, pageManifest("ProjectPage"));
      const page = await pageShowing("");
      const host = await hostOn(page, [ProjectPage]);
      await observePageObjects(host);
      expect(pageObjectToolNames(host)).toEqual([]);
      const sentence = `ProjectPage: its ${option} predicate threw TypeError: store is undefined.`;
      expect(logged).toHaveBeenCalledExactlyOnceWith(sentence);
      expect(await pageObjectTree(host)).toBe(
        `Page Object Code threw on this Tab, so ayme leaves out what it reads:\n- ${sentence}\nNo Page Object is on the page.`
      );

      await page.evaluate(() => {
        document.body.innerHTML = "<p>Changed</p>";
      });
      await observePageObjects(host);
      expect(logged).toHaveBeenCalledOnce();
    }
  );

  it("logs again when the predicate throws the same Error with a new message", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore());
    const error = new TypeError("store is undefined");
    class ProjectPage {
      open() {}
    }
    ayme({
      present: () => {
        throw error;
      },
    })(ProjectPage);
    compiled(ProjectPage, pageManifest("ProjectPage"));
    const page = await pageShowing("");
    const host = await hostOn(page, [ProjectPage]);
    await observePageObjects(host);

    error.message = "store is null";
    await page.evaluate(() => {
      document.body.innerHTML = "<p>Changed</p>";
    });
    await observePageObjects(host);

    expect(logged.mock.calls).toEqual([
      [
        "ProjectPage: its present predicate threw TypeError: store is undefined.",
      ],
      ["ProjectPage: its present predicate threw TypeError: store is null."],
    ]);
  });

  it("lists a root whose answer throws when ayme checks it is a locator as the root's failure", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore());
    class ProjectPage {
      open() {}
    }
    ayme({
      // Not typed as a Locator: a predicate in plain JavaScript can answer anything.
      root: (() => ({
        get evaluateAll() {
          throw new TypeError("store is undefined");
        },
      })) as never,
    })(ProjectPage);
    compiled(ProjectPage, pageManifest("ProjectPage"));
    const host = await hostOn(await pageShowing(""), [ProjectPage]);
    await observePageObjects(host);

    const sentence =
      "ProjectPage: its root predicate threw TypeError: store is undefined.";
    expect(logged).toHaveBeenCalledExactlyOnceWith(sentence);
    expect(await pageObjectTree(host)).toBe(
      `Page Object Code threw on this Tab, so ayme leaves out what it reads:\n- ${sentence}\nNo Page Object is on the page.`
    );
  });

  it("needs the root on the page and the predicate to hold, and still measures availability at the root", async () => {
    class SideDrawer {
      constructor(readonly page: Page) {}
      get root() {
        return this.page.locator("#drawer");
      }
      isOpen = false;
      open() {}
    }
    ayme({ root: rootOf, present: (self: SideDrawer) => self.isOpen })(
      SideDrawer
    );
    compiled(SideDrawer, pageManifest("SideDrawer", [root]));
    const page = await pageShowing(
      '<aside id="drawer" style="width:200px;height:100px">Menu</aside>'
    );
    const host = await hostOn(page, [SideDrawer]);
    const drawer = host.pom.get(SideDrawer);
    const listed = () =>
      host.tools.list().find((tool) => tool.name === "SideDrawer.open");
    await observePageObjects(host);
    expect(pageObjectToolNames(host)).toEqual([]);
    expect(await pageObjectTree(host)).not.toContain("SideDrawer");

    drawer.isOpen = true;
    await observePageObjects(host);
    expect(listed()).toMatchObject({ available: true });
    expect(await pageObjectTree(host)).toContain("SideDrawer");

    await page.evaluate(() => {
      document.getElementById("drawer")!.style.display = "none";
    });
    await observePageObjects(host);
    expect(pageObjectToolNames(host)).toEqual([]);

    await page.evaluate(() => {
      document.getElementById("drawer")!.style.display = "";
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div id="overlay" style="position:fixed;inset:0;z-index:10"></div>'
      );
    });
    await observePageObjects(host);
    expect(listed()).toMatchObject({
      available: false,
      reason: "a click would not reach it",
    });
    expect(await pageObjectTree(host)).toContain("SideDrawer");
  });

  it("asks a child's predicate before its root, and reads no member of a child its predicate withdrew", async () => {
    let reads = 0;
    class Pin {
      constructor(readonly root: Locator) {}
      press() {}
    }
    ayme({ root: rootOf })(Pin);
    class Panel {
      expanded = false;
      constructor(readonly page: Page) {}
      get frame() {
        return this.page.locator("#panel");
      }
      get pin() {
        reads += 1;
        return new Pin(this.frame.getByRole("button"));
      }
      close() {}
    }
    const frameOf = vi.fn((self: Panel) => self.frame);
    ayme({ root: frameOf, present: (self: Panel) => self.expanded })(Panel);
    class Shell {
      panel: Panel;
      constructor(page: Page) {
        this.panel = new Panel(page);
      }
    }
    compiled(Shell, {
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
      components: [
        {
          className: "Panel",
          members: [
            { memberName: "frame", kind: "locator", access: "field" },
            {
              memberName: "pin",
              kind: "component",
              access: "getter",
              componentClassName: "Pin",
              collection: false,
            },
          ],
          tools: [action("Panel.close", "Panel.close")],
        },
        {
          className: "Pin",
          members: [root],
          tools: [action("Pin.press", "Pin.press")],
        },
      ],
    });
    const host = await hostOn(
      await pageShowing(
        '<section id="shell">Shell <div id="panel">Panel <button>Pin</button></div></section>'
      ),
      [Shell]
    );
    const shell = host.pom.get(Shell);
    await observePageObjects(host);
    // The absent panel costs its predicate alone: its root is not read, its
    // members are not walked, so its rooted child is not listed either.
    expect(pageObjectToolNames(host)).toEqual([]);
    expect(frameOf).not.toHaveBeenCalled();
    expect(reads).toBe(0);
    const state = (await inspectorPortOf(host).request(
      "getState",
      undefined
    )) as InspectorState;
    expect(state.pageObjects[0]!.memberObservations).toEqual([]);

    shell.panel.expanded = true;
    await observePageObjects(host);
    expect(pageObjectToolNames(host)).toEqual(["Panel.close", "Pin.press"]);
    expect(frameOf).toHaveBeenCalledOnce();
    expect(reads).toBe(1);
    const shown = (await inspectorPortOf(host).request(
      "getState",
      undefined
    )) as InspectorState;
    expect(shown.pageObjects[0]!.memberObservations).not.toEqual([]);
  });
});

describe("a declared element around a Page Object that is not on the page", () => {
  const root = (selector: string) => ({
    root: (self: { page: Page }) => self.page.locator(selector),
  });

  /** An app's shell: its `main` element, and a sidebar and a dialog in it. */
  async function shell(sidebar: string) {
    class Sidebar {
      constructor(readonly page: Page) {}
      open() {}
    }
    class Confirm extends Sidebar {}
    ayme(root("#sidebar"))(Sidebar);
    ayme(root("#confirm"))(Confirm);
    class Shell {
      readonly sidebar: Sidebar;
      readonly confirm: Confirm;
      constructor(readonly page: Page) {
        this.sidebar = new Sidebar(page);
        this.confirm = new Confirm(page);
      }
      get main() {
        return this.page.locator("main");
      }
      get close() {
        return this.page.getByText("Close");
      }
    }
    const child = (memberName: string, componentClassName: string) =>
      ({
        memberName,
        kind: "component",
        access: "field",
        collection: false,
        componentClassName,
      }) as const;
    const element = (memberName: string) =>
      ({ memberName, kind: "locator", access: "getter" }) as const;
    const { tools } = pageManifest("Sidebar");
    compiled(Sidebar, pageManifest("Sidebar"));
    compiled(Confirm, pageManifest("Confirm"));
    compiled(Shell, {
      className: "Shell",
      tools: [],
      members: [
        element("main"),
        element("close"),
        child("sidebar", "Sidebar"),
        child("confirm", "Confirm"),
      ],
      components: [
        { className: "Sidebar", members: [], tools },
        {
          className: "Confirm",
          members: [],
          tools: pageManifest("Confirm").tools,
        },
      ],
    });
    const page = await pageShowing(
      `<main><p>App</p><nav id="sidebar" style="position:fixed;left:0;width:200px;${sidebar}">
        <button>Close</button><dialog id="confirm"><p>Really</p></dialog></nav></main>`
    );
    const host = await hostOn(page, [Shell]);
    return { page, host };
  }

  it.each(["", "pointer-events:none"])(
    "does not show the Page Object's content, in it or as a child, until it is on the page (%s)",
    async (style) => {
      const { page, host } = await shell(
        `transform:translateX(-100%);${style}`
      );
      expect(await pageObjectTree(host)).toBe(
        "Shell\n  main: main:\n    - paragraph: App"
      );

      await page
        .locator("#sidebar")
        .evaluate((sidebar) => sidebar.removeAttribute("style"));
      expect(await pageObjectTree(host)).toMatch(
        /- navigation:\n {6}- button "Close"[^]*close: button "Close"/
      );
    }
  );

  it("shows a dialog in it that the page shows over everything", async () => {
    const { page, host } = await shell("transform:translateX(-100%)");
    await page
      .locator("#confirm")
      .evaluate((dialog: HTMLDialogElement) => dialog.showModal());

    expect(await pageObjectTree(host)).toMatch(
      /^Shell\n {2}main: main:\n {4}- paragraph: App\n {4}- dialog[^\n]*:\n {6}- paragraph: Really\n {2}confirm: Confirm po1$/
    );
  });
});
