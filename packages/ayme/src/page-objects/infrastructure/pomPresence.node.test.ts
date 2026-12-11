import type { Locator, Page } from "@playwright/test";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { inspectorPortOf, observePageObjects } from "../../internal";
import type { InspectorState, PomManifest, ToolManifest } from "../../shared";
import { ayme } from "../domain";
import { rootOf } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageObjectToolNames,
  pageObjectTree,
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";

// A Page Object Model that declares when it is on the page, observed on a
// real page by a Node Host, and what its tool list and Page Object Tree say
// about it.

useChromium();

const action = (methodName: string, toolName: string): ToolManifest => ({
  methodName: methodName.split(".").at(-1)!,
  toolName,
  description: methodName,
  parameters: [],
});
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
      abstract readonly path: string;
      constructor(readonly page: Page) {}
      open() {}
    }
    const onPage = (self: AppPage) =>
      new URLPattern({ pathname: self.path }).test(self.page.url());
    ayme({ present: onPage })(AppPage);
    class ProjectPage extends AppPage {
      readonly path = "/projects/:id";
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
    "makes a model whose %s predicate throws absent, and logs the error once",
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
      expect(logged).toHaveBeenCalledExactlyOnceWith(
        `ProjectPage: its ${option} predicate threw TypeError: store is undefined.`
      );

      await page.evaluate(() => {
        document.body.innerHTML = "<p>Changed</p>";
      });
      await observePageObjects(host);
      expect(logged).toHaveBeenCalledOnce();
    }
  );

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
