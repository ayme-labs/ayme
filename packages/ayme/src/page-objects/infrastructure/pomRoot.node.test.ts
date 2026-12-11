import { renderCompactStructuralNodeForest } from "@ayme-dev/core/structural-observation";
import type { Locator, Page } from "@playwright/test";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  inspectorPortOf,
  observePageObjects,
  registerCompiledPom,
} from "../../internal";
import type {
  InspectorLook,
  InspectorState,
  PomManifest,
  ToolManifest,
} from "../../shared";
import { ayme } from "../domain";
import {
  compiled,
  hostOn,
  pageObjectTree,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// A Page Object Model that names its root on the decorator, observed on a
// real page by a Node Host, and what its tool list, its Page Object Tree and
// the page state its Inspector looks at say about it.

useChromium();

const action = (methodName: string, toolName: string): ToolManifest => ({
  methodName: methodName.split(".").at(-1)!,
  toolName,
  description: methodName,
  parameters: [],
});
const locator = (memberName: string) =>
  ({ memberName, kind: "locator", access: "field" }) as const;
const pageManifest = (
  className: string,
  members: PomManifest["members"] = []
): PomManifest => ({
  className,
  members,
  tools: [action("open", `${className}.open`)],
  components: [],
});
const names = (host: NodeHost) =>
  host.tools
    .list()
    .filter((tool) => tool.group === "pageObject")
    .map((tool) => tool.name);
const listed = (host: NodeHost, name: string) =>
  host.tools.list().find((tool) => tool.name === name);
/** What the host's Inspector looks at: the page state and its rooted instances. */
async function lookAtPage(host: NodeHost) {
  const look = (await inspectorPortOf(host).request(
    "look",
    undefined
  )) as InspectorLook;
  return { look, text: renderCompactStructuralNodeForest(look.projected) };
}
/** The registered Page Objects as the Inspector's state holds them. */
async function registeredPoms(host: NodeHost) {
  const state = (await inspectorPortOf(host).request(
    "getState",
    undefined
  )) as InspectorState;
  return state.pageObjects;
}
const observedMembers = async (host: NodeHost) =>
  (await registeredPoms(host)).flatMap((registration) =>
    registration.memberObservations.map((observation) => observation.memberName)
  );
/** The id of the `index`th Page Object of class `className` in the Page Object Tree. */
async function idInTree(host: NodeHost, className: string, index = 0) {
  const tree = await pageObjectTree(host);
  const id = [
    ...tree.matchAll(new RegExp(`(?:^|\\s)${className} (po\\d+)`, "g")),
  ][index]?.[1];
  if (!id) throw new Error(`No id found for "${className}" in:\n${tree}`);
  return id;
}
const byCommand = { by: "ayme-command" } as const;

describe("Page Object Root by option", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("requires each rooted page and single child's own id, and lists both as the instances their tools act on", async () => {
    const page = await pageShowing(
      '<main id="shell"><button id="child">Open</button></main>'
    );
    const opened: string[] = [];
    class Child {
      constructor(readonly page: Page) {}
      get root() {
        return this.page.locator("#child");
      }
      open() {
        opened.push("child");
      }
    }
    ayme({ root: (self: Child) => self.root })(Child);
    const childManifest = pageManifest("Child", [locator("root")]);
    compiled(Child, childManifest);
    class Shell {
      child: Child;
      constructor(readonly page: Page) {
        this.child = new Child(page);
      }
      get root() {
        return this.page.locator("#shell");
      }
      open() {
        opened.push("shell");
      }
    }
    ayme({ root: (self: Shell) => self.root })(Shell);
    compiled(Shell, {
      ...pageManifest("Shell", [
        locator("root"),
        {
          memberName: "child",
          kind: "component",
          access: "field",
          componentClassName: "Child",
          collection: false,
        },
      ]),
      components: [childManifest],
    });
    const host = await hostOn(page, [Shell]);
    await observePageObjects(host);
    for (const name of ["Shell.open", "Child.open"])
      expect(listed(host, name)?.inputSchema).toMatchObject({
        properties: { id: { type: "string" } },
        required: ["id"],
      });
    const shellId = await idInTree(host, "Shell");
    const childId = await idInTree(host, "Child");
    const instances = (await lookAtPage(host)).look.rootedInstances;
    for (const name of ["Shell.open", "Child.open"])
      expect(instances[name]).toMatchObject([
        expect.objectContaining({ available: true }),
      ]);
    await host.tools.run("Shell.open", { id: shellId }, byCommand);
    await host.tools.run("Child.open", { id: childId }, byCommand);
    await expect(
      host.tools.run("Child.open", { id: shellId }, byCommand)
    ).rejects.toThrow(
      `Page Object "${shellId}": it is not a Child on the page.`
    );
    expect(opened).toEqual(["shell", "child"]);
  });

  it("gives each class rooted at one element an id of its own, and takes each only for its own class", async () => {
    const page = await pageShowing(
      '<main id="shell"><button>Open</button></main>'
    );
    const opened: string[] = [];
    class Child {
      root: Locator;
      constructor(page: Page) {
        this.root = page.locator("#shell");
      }
      open() {
        opened.push("child");
      }
    }
    ayme({ root: (self: Child) => self.root })(Child);
    const childManifest = pageManifest("Child", [locator("root")]);
    compiled(Child, childManifest);
    class Shell {
      root: Locator;
      child: Child;
      constructor(page: Page) {
        this.root = page.locator("#shell");
        this.child = new Child(page);
      }
      open() {
        opened.push("shell");
      }
    }
    ayme({ root: (self: Shell) => self.root })(Shell);
    compiled(Shell, {
      ...pageManifest("Shell", [
        locator("root"),
        {
          memberName: "child",
          kind: "component",
          access: "field",
          componentClassName: "Child",
          collection: false,
        },
      ]),
      components: [childManifest],
    });
    const host = await hostOn(page, [Shell]);
    await observePageObjects(host);

    const state = await lookAtPage(host);
    const childId = await idInTree(host, "Child");
    const shellId = await idInTree(host, "Shell");
    expect(state.text).toContain('/pom: ["Child","Shell"]');
    expect(childId).not.toBe(shellId);
    await host.tools.run("Shell.open", { id: shellId }, byCommand);
    await host.tools.run("Child.open", { id: childId }, byCommand);
    await expect(
      host.tools.run("Child.open", { id: shellId }, byCommand)
    ).rejects.toThrow(
      `Page Object "${shellId}": it is not a Child on the page.`
    );
    await expect(
      host.tools.run("Shell.open", { id: childId }, byCommand)
    ).rejects.toThrow(
      `Page Object "${childId}": it is not a Shell on the page.`
    );
    expect(opened).toEqual(["shell", "child"]);
  });

  it("takes direct arguments and offers no instances for a root-less class", async () => {
    const page = await pageShowing("<output></output>");
    class Announcer {
      constructor(readonly page: Page) {}
      async announce(text: string) {
        await this.page
          .locator("output")
          .evaluate((output, text) => (output.textContent = text), text);
      }
    }
    ayme(Announcer);
    compiled(Announcer, {
      className: "Announcer",
      members: [],
      components: [],
      tools: [
        {
          ...action("announce", "Announcer.announce"),
          parameters: [
            { name: "text", optional: false, schema: { type: "string" } },
          ],
        },
      ],
    });
    const host = await hostOn(page, [Announcer]);
    await observePageObjects(host);
    expect(listed(host, "Announcer.announce")?.inputSchema).toMatchObject({
      properties: { text: { type: "string" } },
      required: ["text"],
    });
    expect(
      listed(host, "Announcer.announce")?.inputSchema.properties
    ).not.toHaveProperty("id");
    await host.tools.run("Announcer.announce", { text: "Hello" }, byCommand);
    expect(await page.locator("output").textContent()).toBe("Hello");
  });

  it("marks a root inside an open shadow root in the page state and runs its instance by the id shown there", async () => {
    const page = await pageShowing('<div id="host"></div>');
    await page.locator("#host").evaluate((host) => {
      host.attachShadow({ mode: "open" }).innerHTML =
        '<section aria-label="Panel"><button>Open</button></section>';
    });
    class ShadowPanel {
      constructor(readonly page: Page) {}
      get root() {
        return this.page.getByRole("region", { name: "Panel" });
      }
      async open() {
        await this.root
          .getByRole("button")
          .evaluate((button) => (button.textContent = "Opened"));
      }
    }
    ayme({ root: (self: ShadowPanel) => self.root })(ShadowPanel);
    compiled(ShadowPanel, pageManifest("ShadowPanel", [locator("root")]));
    const host = await hostOn(page, [ShadowPanel]);
    await observePageObjects(host);
    expect((await lookAtPage(host)).text).toMatch(/e\d+ ShadowPanel "Panel"/);
    const id = await idInTree(host, "ShadowPanel");
    await host.tools.run("ShadowPanel.open", { id }, byCommand);
    expect(await page.locator("#host section button").textContent()).toBe(
      "Opened"
    );
  });

  it("offers only present connected roots and calls an instance after a withdrawn one", async () => {
    const page = await pageShowing(
      '<ul><li id="withdrawn">Withdrawn</li><li id="first">First</li><li id="second">Second</li><li id="hidden" hidden>Hidden</li></ul>'
    );
    const opened: string[] = [];
    class Row {
      constructor(
        readonly page: Page,
        readonly id: string
      ) {}
      get root() {
        return this.page.locator(`#${this.id}`);
      }
      open() {
        opened.push(this.id);
      }
    }
    ayme({
      root: (self: Row) => self.root,
      present: (self: Row) => self.id !== "withdrawn",
    })(Row);
    const rowManifest = pageManifest("Row", [locator("root")]);
    registerCompiledPom(Row, rowManifest);
    class RowsPage {
      rows: Row[];
      constructor(page: Page) {
        this.rows = ["withdrawn", "first", "second", "hidden"].map(
          (id) => new Row(page, id)
        );
      }
    }
    compiled(RowsPage, {
      className: "RowsPage",
      tools: [],
      members: [
        {
          memberName: "rows",
          kind: "component",
          access: "field",
          componentClassName: "Row",
          collection: true,
        },
      ],
      components: [rowManifest],
    });
    const host = await hostOn(page, [RowsPage]);
    await observePageObjects(host);
    const offered = async () =>
      (await lookAtPage(host)).look.rootedInstances["Row.open"];
    expect(await offered()).toMatchObject([{}, {}]);
    const id = await idInTree(host, "Row", 1);
    await host.tools.run("Row.open", { id }, byCommand);
    expect(opened).toEqual(["second"]);
    await page.locator("#first").evaluate((first) => first.remove());
    // No observation follows the removal: the Inspector must leave out a
    // stale root.
    expect(await offered()).toMatchObject([{}]);
  });

  it("refuses an id when its instance's locator now holds another connected root", async () => {
    const page = await pageShowing(
      '<section id="panel" aria-label="Old">Old</section><section id="other" aria-label="New">New</section>'
    );
    const open = vi.fn();
    class MovingPanel {
      constructor(readonly page: Page) {}
      get root() {
        return this.page.locator("#panel");
      }
      open = open;
    }
    ayme({ root: (self: MovingPanel) => self.root })(MovingPanel);
    compiled(MovingPanel, pageManifest("MovingPanel", [locator("root")]));
    const host = await hostOn(page, [MovingPanel]);
    await observePageObjects(host);
    const id = await idInTree(host, "MovingPanel");
    await page.evaluate(() => {
      document.getElementById("panel")!.id = "old";
      document.getElementById("other")!.id = "panel";
    });
    await expect(
      host.tools.run("MovingPanel.open", { id }, byCommand)
    ).rejects.toThrow(
      `Cannot call MovingPanel.open on Page Object "${id}": it is not a MovingPanel on the page.`
    );
    expect(open).not.toHaveBeenCalled();
  });

  it("anchors a model at the element its root option names: present while it is on the page, marked on it, and measured at it", async () => {
    const page = await pageShowing(
      '<aside id="drawer" style="width:200px;height:100px">Menu <button>Close</button></aside>'
    );
    class SideDrawer {
      constructor(readonly page: Page) {}
      get container() {
        return this.page.locator("#drawer");
      }
      get closeButton() {
        return this.page.getByRole("button", { name: "Close" });
      }
      open() {}
    }
    ayme({ root: (self: SideDrawer) => self.container })(SideDrawer);
    compiled(
      SideDrawer,
      pageManifest("SideDrawer", [locator("container"), locator("closeButton")])
    );
    const host = await hostOn(page, [SideDrawer]);
    await observePageObjects(host);
    expect(listed(host, "SideDrawer.open")).toMatchObject({ available: true });
    expect((await lookAtPage(host)).text).toMatch(/e\d+ SideDrawer\b/);
    // The anchor is the root, not a child; the other members are listed.
    expect(await observedMembers(host)).toEqual(["closeButton"]);

    const drawer = page.locator("#drawer");
    await drawer.evaluate((element) => (element.style.display = "none"));
    await observePageObjects(host);
    expect(names(host)).toEqual([]);
    expect((await lookAtPage(host)).text).not.toContain("SideDrawer");

    await drawer.evaluate((element) => {
      element.style.display = "";
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div id="overlay" style="position:fixed;inset:0;z-index:10"></div>'
      );
    });
    await observePageObjects(host);
    expect(listed(host, "SideDrawer.open")).toMatchObject({
      available: false,
      reason: "a click would not reach it",
    });
    expect((await lookAtPage(host)).text).toContain("SideDrawer");
  });

  it("takes a collection item's ref and mark from the element its root option names, and leaves the anchoring getter out of its children", async () => {
    const page = await pageShowing(
      '<ul><li id="draft">Draft <button>Send</button></li><li id="sent">Sent <button>Send</button></li></ul>'
    );
    class Item {
      sent = false;
      constructor(private readonly row: Locator) {}
      // A fresh Locator on each read: still the root, by its element.
      get element() {
        return this.row;
      }
      get sendButton() {
        return this.row.getByRole("button");
      }
      send() {
        this.sent = true;
      }
    }
    ayme({ root: (self: Item) => self.element })(Item);
    class Outbox {
      items: Item[];
      constructor(page: Page) {
        this.items = [
          new Item(page.locator("#draft")),
          new Item(page.locator("#sent")),
        ];
      }
    }
    compiled(Outbox, {
      className: "Outbox",
      members: [
        {
          memberName: "items",
          kind: "component",
          access: "field",
          componentClassName: "Item",
          collection: true,
        },
      ],
      tools: [],
      components: [
        {
          className: "Item",
          members: [
            { memberName: "element", kind: "locator", access: "getter" },
            { memberName: "sendButton", kind: "locator", access: "getter" },
          ],
          tools: [action("Item.send", "Item.send")],
        },
      ],
    });
    const host = await hostOn(page, [Outbox]);
    const outbox = host.pom.get(Outbox);
    await observePageObjects(host);
    expect(listed(host, "Item.send")).toMatchObject({ available: true });
    expect(await observedMembers(host)).toEqual([
      "items",
      "items[0].root",
      "items[0].sendButton",
      "items[1].root",
      "items[1].sendButton",
    ]);
    await idInTree(host, "Item", 0);
    const sent = await idInTree(host, "Item", 1);
    await host.tools.run("Item.send", { id: sent });
    expect(outbox.items.map((item) => item.sent)).toEqual([false, true]);
  });

  it("inherits the root through a base class, and a subclass overrides present alone or root alone", async () => {
    const page = await pageShowing(
      '<div id="shell"><nav id="menu">Menu</nav><aside id="drawer">Drawer</aside><div id="panel">Panel</div></div>'
    );
    abstract class AppComponent {
      constructor(readonly container: Locator) {}
      open() {}
    }
    const rootOf = (self: AppComponent) => self.container;
    ayme({ root: rootOf })(AppComponent);
    // Undecorated: the base's root.
    class Menu extends AppComponent {}
    // Its own presence, the base's root.
    class Drawer extends AppComponent {
      expanded = false;
    }
    ayme({ present: (self: Drawer) => self.expanded })(Drawer);
    // Its own root, the base's lack of a predicate.
    class Panel extends AppComponent {
      constructor(
        page: Page,
        readonly frame: Locator
      ) {
        super(page.locator("#nowhere"));
      }
    }
    ayme({ root: (self: Panel) => self.frame })(Panel);
    class Shell {
      menu: Menu;
      drawer: Drawer;
      panel: Panel;
      constructor(page: Page) {
        this.menu = new Menu(page.locator("#menu"));
        this.drawer = new Drawer(page.locator("#drawer"));
        this.panel = new Panel(page, page.locator("#panel"));
      }
    }
    const child = (memberName: string, componentClassName: string) =>
      ({
        memberName,
        kind: "component",
        access: "field",
        componentClassName,
        collection: false,
      }) as const;
    const component = (className: string) => ({
      className,
      members: [locator("container")],
      tools: [action("open", `${className}.open`)],
    });
    compiled(Shell, {
      className: "Shell",
      members: [
        child("menu", "Menu"),
        child("drawer", "Drawer"),
        child("panel", "Panel"),
      ],
      tools: [],
      components: [component("Menu"), component("Drawer"), component("Panel")],
    });
    const host = await hostOn(page, [Shell]);
    const shell = host.pom.get(Shell);
    await observePageObjects(host);
    expect(names(host)).toEqual(["Menu.open", "Panel.open"]);
    const { text } = await lookAtPage(host);
    expect(text).toMatch(/e\d+ Menu\b/);
    expect(text).toMatch(/e\d+ Panel\b/);
    expect(text).not.toMatch(/(?:e\d+|s_\w+) Drawer\b/);

    shell.drawer.expanded = true;
    await observePageObjects(host);
    expect(names(host)).toEqual(["Menu.open", "Drawer.open", "Panel.open"]);
  });

  it("measures a call's reach at the root the observation found, and runs no root predicate with the call", async () => {
    const page = await pageShowing(
      '<aside id="drawer" style="width:200px;height:100px">Menu</aside>'
    );
    class SideDrawer {
      constructor(readonly page: Page) {}
      get container() {
        return this.page.locator("#drawer");
      }
      opened = 0;
      open() {
        this.opened += 1;
      }
    }
    let anchor = page.locator("#drawer");
    ayme({ root: () => anchor })(SideDrawer);
    compiled(SideDrawer, pageManifest("SideDrawer", [locator("container")]));
    const host = await hostOn(page, [SideDrawer]);
    const drawer = host.pom.get(SideDrawer);
    await observePageObjects(host);
    if (!listed(host, "SideDrawer.open")?.available)
      throw new Error("Expected SideDrawer.open to be available.");
    const id = await idInTree(host, "SideDrawer");
    await host.tools.run("SideDrawer.open", { id }, byCommand);
    expect(drawer.opened).toBe(1);

    await page.evaluate(() =>
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div id="overlay" style="position:fixed;inset:0;z-index:10"></div>'
      )
    );
    await observePageObjects(host);
    // A predicate asked now would name no element, so a call that asked it
    // would run unmeasured: the call measures at the root the observation
    // found, under the overlay.
    anchor = page.locator("#nowhere");
    await expect(
      host.tools.run("SideDrawer.open", { id }, byCommand)
    ).rejects.toThrow(
      `SideDrawer "${id}" is unavailable: a click would not reach it.`
    );
    expect(drawer.opened).toBe(1);

    // The root the observation found left the page: no call runs on it.
    await page.locator("#drawer").evaluate((element) => element.remove());
    await expect(
      host.tools.run("SideDrawer.open", { id }, byCommand)
    ).rejects.toThrow(
      `Cannot call SideDrawer.open on Page Object "${id}": it is not on the page.`
    );
    expect(drawer.opened).toBe(1);
  });
  it("anchors a model with both at the element its option names, not at its member named root", async () => {
    const page = await pageShowing(
      '<main id="page">Page</main><aside id="drawer">Menu</aside>'
    );
    class SideDrawer {
      constructor(readonly page: Page) {}
      get root() {
        return this.page.locator("#page");
      }
      get container() {
        return this.page.locator("#drawer");
      }
      open() {}
    }
    ayme({ root: (self: SideDrawer) => self.container })(SideDrawer);
    compiled(
      SideDrawer,
      pageManifest("SideDrawer", [locator("root"), locator("container")])
    );
    const host = await hostOn(page, [SideDrawer]);
    await observePageObjects(host);
    expect(names(host)).toEqual(["SideDrawer.open"]);
    expect((await lookAtPage(host)).text).toMatch(/e\d+ SideDrawer: Menu/);
    expect(await observedMembers(host)).toEqual(["root"]);

    await page.locator("#drawer").evaluate((element) => element.remove());
    await observePageObjects(host);
    expect(names(host)).toEqual([]);
  });

  it("treats a model with a member named root and no option as root-less: tools listed while registered, no mark, no reach measurement", async () => {
    const page = await pageShowing(
      '<aside id="drawer" style="width:200px;height:100px">Menu</aside>' +
        '<div id="overlay" style="position:fixed;inset:0;z-index:10"></div>'
    );
    class SideDrawer {
      constructor(readonly page: Page) {}
      get root() {
        return this.page.locator("#drawer");
      }
      open() {}
    }
    compiled(SideDrawer, pageManifest("SideDrawer", [locator("root")]));
    const host = await hostOn(page, [SideDrawer]);
    await observePageObjects(host);
    // The name anchors nothing: the element under the overlay is not a root
    // a click must reach, and the page state does not mark it.
    expect(listed(host, "SideDrawer.open")).toEqual(
      expect.objectContaining({ available: true })
    );
    expect(listed(host, "SideDrawer.open")).not.toHaveProperty("reason");
    expect((await lookAtPage(host)).text).not.toContain("SideDrawer");
    // The member named root is an ordinary member.
    expect(await observedMembers(host)).toEqual(["root"]);

    await page.locator("#drawer").evaluate((element) => element.remove());
    await observePageObjects(host);
    expect(names(host)).toEqual(["SideDrawer.open"]);

    host.pom.unregister(SideDrawer);
    await observePageObjects(host);
    expect(names(host)).toEqual([]);
  });

  /** A shell rooted at `#shell` with one single child, `panel`, of `Panel`. */
  const shellWithPanel = <T extends object>(
    Panel: new (page: Page) => T,
    panelMembers: PomManifest["members"] = []
  ) => {
    class Shell {
      panel: T;
      constructor(readonly page: Page) {
        this.panel = new Panel(page);
      }
      get container() {
        return this.page.locator("#shell");
      }
    }
    ayme({ root: (self: Shell) => self.container })(Shell);
    return compiled(Shell, {
      className: "Shell",
      members: [
        locator("container"),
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
          members: panelMembers,
          tools: [action("Panel.close", "Panel.close")],
        },
      ],
    });
  };

  it("lists a root-less single child's tools while the Page Object it is reached through is present, with no mark and no reach measurement, and withdraws them with it", async () => {
    const page = await pageShowing(
      '<section id="shell" style="width:200px;height:100px"><div id="panel">Panel</div></section>' +
        '<div id="overlay" style="position:fixed;inset:0;z-index:10"></div>'
    );
    class Panel {
      closed = false;
      constructor(readonly page: Page) {}
      get root() {
        return this.page.locator("#panel");
      }
      close() {
        this.closed = true;
      }
    }
    const Shell = shellWithPanel(Panel, [locator("root")]);
    const host = await hostOn(page, [Shell]);
    const shell = host.pom.get(Shell);
    await observePageObjects(host);
    // The shell's root is under the overlay; the child has no root to
    // measure at, so its tool is available, and its member named root is an
    // ordinary member.
    expect(listed(host, "Panel.close")).toEqual(
      expect.objectContaining({ available: true })
    );
    expect(listed(host, "Panel.close")).not.toHaveProperty("reason");
    expect((await lookAtPage(host)).text).not.toMatch(/(?:e\d+|s_\w+) Panel\b/);
    expect((await registeredPoms(host))[0]!.memberObservations).toEqual([
      { memberName: "panel.root", kind: "locator", access: "field", count: 1 },
    ]);
    await host.tools.run("Panel.close", {});
    expect(shell.panel.closed).toBe(true);

    await page.locator("#shell").evaluate((element) => element.remove());
    await observePageObjects(host);
    expect(names(host)).toEqual([]);
  });

  it("judges a root-less single child with a predicate by it alone, also while the Page Object it is reached through is absent by its root", async () => {
    const page = await pageShowing("<p>No shell</p>");
    class Panel {
      expanded = true;
      constructor(readonly page: Page) {}
      close() {}
    }
    ayme({ present: (self: Panel) => self.expanded })(Panel);
    const Shell = shellWithPanel(Panel);
    const host = await hostOn(page, [Shell]);
    const shell = host.pom.get(Shell);
    await observePageObjects(host);
    expect(names(host)).toEqual(["Panel.close"]);

    shell.panel.expanded = false;
    await observePageObjects(host);
    expect(names(host)).toEqual([]);
  });

  it("refuses a root-less collection item at registration, also with a member named root", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    class Item {
      constructor(readonly page: Page) {}
      get root() {
        return this.page.locator("li");
      }
      open() {}
    }
    class Outbox {
      items: Item[] = [];
    }
    const item = pageManifest("Item", [locator("root")]);
    compiled(Item, item);
    compiled(Outbox, {
      ...pageManifest("Outbox"),
      tools: [],
      members: [
        {
          memberName: "items",
          kind: "component",
          access: "field",
          componentClassName: "Item",
          collection: true,
        },
      ],
      components: [item],
    });
    const host = await hostOn(await pageShowing(""), [Outbox]);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        message:
          'The Page Object class "Item" declares no root and has many instances below a collection: Outbox.items[] (below a collection).',
      })
    );
    await observePageObjects(host);
    expect(names(host)).toEqual([]);
    await observePageObjects(host);
    expect(logged).toHaveBeenCalledOnce();
  });
  it.each([
    [
      "present",
      "Panel at Shell.panel: its present predicate threw TypeError: broken.",
    ],
    [
      "root",
      "Panel at Shell.panel: its root predicate threw TypeError: broken.",
    ],
    [
      "invalid root",
      "Panel at Shell.panel: its root is not a browser locator.",
    ],
    [
      "invalid locator",
      "Panel at Shell.panel: its link is not a browser locator.",
    ],
    ["non-object", "Panel at Shell.panel: it is not an object."],
  ] as const)(
    "names the class and path for %s diagnostics",
    async (fault, message) => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      class Panel {
        link = {};
        constructor(readonly page: Page) {}
        close() {}
      }
      if (fault === "present" || fault === "root")
        ayme({
          [fault]: () => {
            throw new TypeError("broken");
          },
        })(Panel);
      if (fault === "invalid root")
        ayme({ root: () => undefined as unknown as Locator })(Panel);
      const Shell = shellWithPanel(Panel, [locator("link")]);
      const host = await hostOn(await pageShowing(""), [Shell]);
      if (fault === "non-object")
        host.pom.get(Shell).panel = null as unknown as Panel;
      await observePageObjects(host);
      expect(logged).toHaveBeenCalledExactlyOnceWith(message);
      await observePageObjects(host);
      expect(logged).toHaveBeenCalledOnce();
    }
  );

  it("keeps member read failures in the Inspector without logging them", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    class BrokenPage {
      get link() {
        throw new Error("getter failed");
      }
      child = {};
      open() {}
    }
    compiled(BrokenPage, {
      ...pageManifest("BrokenPage", [
        locator("link"),
        {
          memberName: "child",
          kind: "component",
          access: "field",
          componentClassName: "Missing",
          collection: false,
        },
      ]),
    });
    const host = await hostOn(await pageShowing(""), [BrokenPage]);
    await observePageObjects(host);
    expect(logged).not.toHaveBeenCalled();
    expect((await registeredPoms(host))[0]!.memberObservations).toMatchObject([
      { memberName: "link", error: "BrokenPage: getter failed" },
      {
        memberName: "child.root",
        error: "BrokenPage: No metadata found for component Missing.",
      },
    ]);
  });

  it("logs an invalid locator after an Inspector-only read failure with the same text", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    let failsOnRead = true;
    class BrokenPage {
      get link() {
        if (failsOnRead) throw new Error("its link is not a browser locator.");
        return {};
      }
      open() {}
    }
    compiled(BrokenPage, pageManifest("BrokenPage", [locator("link")]));
    const host = await hostOn(await pageShowing(""), [BrokenPage]);
    await observePageObjects(host);
    expect(logged).not.toHaveBeenCalled();
    failsOnRead = false;
    await observePageObjects(host);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      "BrokenPage: its link is not a browser locator."
    );
    await observePageObjects(host);
    expect(logged).toHaveBeenCalledOnce();
  });

  it("reports a changed diagnostic and one that returns after recovery", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    let problem: string | undefined = "first";
    class Panel {
      constructor(readonly page: Page) {}
      close() {}
    }
    ayme({
      root: (self: Panel) => {
        if (problem) throw new Error(problem);
        return self.page.locator("#panel");
      },
    })(Panel);
    const page = await pageShowing(
      '<section id="shell"><div id="panel">Panel</div></section>'
    );
    const host = await hostOn(page, [shellWithPanel(Panel)]);
    await observePageObjects(host);
    expect(logged).toHaveBeenLastCalledWith(
      "Panel at Shell.panel: its root predicate threw first."
    );
    problem = "second";
    await observePageObjects(host);
    expect(logged).toHaveBeenLastCalledWith(
      "Panel at Shell.panel: its root predicate threw second."
    );
    problem = undefined;
    await observePageObjects(host);
    problem = "second";
    await observePageObjects(host);
    expect(logged).toHaveBeenCalledTimes(3);
  });

  it("reports an invalid page root at its class path, and still observes its children when the root throws", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const page = await pageShowing('<div id="panel">Panel</div>');
    class Panel {
      constructor(readonly page: Page) {}
      close() {}
    }
    ayme({ root: (self: Panel) => self.page.locator("#panel") })(Panel);
    const Shell = shellWithPanel(Panel);
    let throws = false;
    ayme({
      root: () => {
        if (throws) throw new Error("broken");
        return undefined as unknown as Locator;
      },
    })(Shell);
    const host = await hostOn(page, [Shell]);
    await observePageObjects(host);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      "Shell: its root is not a browser locator."
    );
    expect(names(host)).toEqual(["Panel.close"]);
    expect(await observedMembers(host)).toEqual([
      "root",
      "container",
      "panel.root",
    ]);
    throws = true;
    await observePageObjects(host);
    expect(logged).toHaveBeenLastCalledWith(
      "Shell: its root predicate threw broken."
    );
    expect(names(host)).toEqual(["Panel.close"]);
  });

  it("records what a child's root predicate threw, logs it once, and withdraws the child's tools", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const page = await pageShowing(
      '<section id="shell"><div id="panel">Panel</div></section>'
    );
    class Panel {
      close() {}
    }
    ayme({
      root: () => {
        throw new TypeError("frame is undefined");
      },
    })(Panel);
    class Shell {
      panel = new Panel();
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
          members: [],
          tools: [action("Panel.close", "Panel.close")],
        },
      ],
    });
    const host = await hostOn(page, [Shell]);
    await observePageObjects(host);
    expect(names(host)).toEqual([]);
    expect((await registeredPoms(host))[0]!.memberObservations).toEqual([
      {
        memberName: "panel.root",
        kind: "component-root",
        count: 0,
        diagnostic: true,
        error:
          "Panel at Shell.panel: its root predicate threw TypeError: frame is undefined.",
      },
    ]);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      "Panel at Shell.panel: its root predicate threw TypeError: frame is undefined."
    );

    await page.evaluate(() => {
      document.body.innerHTML = "<p>Changed</p>";
    });
    await observePageObjects(host);
    expect(logged).toHaveBeenCalledOnce();
  });
  it("logs that a child's root matches several elements once, again when the count changes, and not while it matches none", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const page = await pageShowing(
      '<section id="shell"><button>Rename</button><button>Rename</button></section>'
    );
    class Panel {
      constructor(readonly page: Page) {}
      close() {}
    }
    ayme({
      root: (self: Panel) => self.page.getByRole("button", { name: "Rename" }),
    })(Panel);
    const host = await hostOn(page, [shellWithPanel(Panel)]);
    await observePageObjects(host);
    expect(names(host)).toEqual([]);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      "Panel at Shell.panel: its root matches 2 elements."
    );

    await observePageObjects(host);
    expect(logged).toHaveBeenCalledOnce();

    const shell = page.locator("#shell");
    await shell.evaluate((element) =>
      element.insertAdjacentHTML("beforeend", "<button>Rename</button>")
    );
    await observePageObjects(host);
    expect(logged).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenLastCalledWith(
      "Panel at Shell.panel: its root matches 3 elements."
    );

    await shell.evaluate((element) => element.replaceChildren());
    await observePageObjects(host);
    expect(names(host)).toEqual([]);
    expect(logged).toHaveBeenCalledTimes(2);
  });

  it("logs that a Page Object's own root matches several elements, once", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const page = await pageShowing("<aside>One</aside><aside>Two</aside>");
    class Drawer {
      constructor(readonly page: Page) {}
      open() {}
    }
    ayme({ root: (self: Drawer) => self.page.locator("aside") })(Drawer);
    compiled(Drawer, pageManifest("Drawer"));
    const host = await hostOn(page, [Drawer]);
    await observePageObjects(host);
    expect(names(host)).toEqual([]);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      "Drawer: its root matches 2 elements."
    );

    await observePageObjects(host);
    expect(logged).toHaveBeenCalledOnce();
  });

  it("logs that a Locator declared as one matches several elements once, again when the count changes or comes back, and keeps the tools published", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const page = await pageShowing(
      '<nav id="drawer"><button>Close</button><button>Close</button></nav>'
    );
    class Drawer {
      constructor(readonly page: Page) {}
      get close() {
        return this.page.getByRole("button", { name: "Close" });
      }
      open() {}
    }
    compiled(
      Drawer,
      pageManifest("Drawer", [{ ...locator("close"), collection: false }])
    );
    const host = await hostOn(page, [Drawer]);
    await observePageObjects(host);
    expect(names(host)).toEqual(["Drawer.open"]);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      "Drawer: its close matches 2 elements."
    );
    // The Inspector keeps showing the count, not a failed probe.
    expect((await registeredPoms(host))[0]!.memberObservations).toEqual([
      {
        memberName: "close",
        kind: "locator",
        access: "field",
        count: 2,
        diagnostic: true,
        warning: "Drawer: its close matches 2 elements.",
      },
    ]);

    await observePageObjects(host);
    expect(logged).toHaveBeenCalledOnce();

    const drawer = page.locator("#drawer");
    const addClose = () =>
      drawer.evaluate((element) =>
        element.insertAdjacentHTML("beforeend", "<button>Close</button>")
      );
    await addClose();
    await observePageObjects(host);
    expect(logged).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenLastCalledWith(
      "Drawer: its close matches 3 elements."
    );

    await drawer.evaluate((element) => element.replaceChildren());
    await observePageObjects(host);
    await drawer.evaluate(
      (element) => (element.innerHTML = "<button>Close</button>")
    );
    await observePageObjects(host);
    expect(logged).toHaveBeenCalledTimes(2);

    await addClose();
    await observePageObjects(host);
    expect(names(host)).toEqual(["Drawer.open"]);
    expect(logged).toHaveBeenCalledTimes(3);
    expect(logged).toHaveBeenLastCalledWith(
      "Drawer: its close matches 2 elements."
    );
  });

  it.each([
    ["a Locator collection matching several", true, 2],
    ["a Locator whose manifest leaves its cardinality out", undefined, 2],
    ["a Locator declared as one matching one", false, 1],
  ] as const)("logs nothing for %s", async (_, collection, buttons) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const page = await pageShowing("<button>Close</button>".repeat(buttons));
    class Drawer {
      constructor(readonly page: Page) {}
      get close() {
        return this.page.getByRole("button", { name: "Close" });
      }
      open() {}
    }
    compiled(
      Drawer,
      pageManifest("Drawer", [
        collection === undefined
          ? locator("close")
          : { ...locator("close"), collection },
      ])
    );
    const host = await hostOn(page, [Drawer]);
    await observePageObjects(host);
    expect(logged).not.toHaveBeenCalled();
    expect((await registeredPoms(host))[0]!.memberObservations).toEqual([
      { memberName: "close", kind: "locator", access: "field", count: buttons },
    ]);
  });

  it("names a child's class and path when its Locator declared as one matches several elements", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const page = await pageShowing(
      '<section id="shell"><a href="#">Help</a><a href="#">Help</a></section>'
    );
    class Panel {
      constructor(readonly page: Page) {}
      get link() {
        return this.page.getByRole("link", { name: "Help" });
      }
      close() {}
    }
    const host = await hostOn(page, [
      shellWithPanel(Panel, [{ ...locator("link"), collection: false }]),
    ]);
    await observePageObjects(host);
    expect(names(host)).toEqual(["Panel.close"]);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      "Panel at Shell.panel: its link matches 2 elements."
    );
  });

  it("refuses a root-less child of a collection item while keeping its rooted parent's tools", async () => {
    const page = await pageShowing("<ul><li>First</li></ul>");
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    class Toolbar {
      open() {}
    }
    class Row {
      toolbar = new Toolbar();
      constructor(readonly page: Page) {}
      get container() {
        return this.page.locator("li");
      }
      open() {}
    }
    ayme({ root: (self: Row) => self.container })(Row);
    class Table {
      rows: Row[];
      constructor(page: Page) {
        this.rows = [new Row(page)];
      }
    }
    const toolbar = pageManifest("Toolbar");
    const row = pageManifest("Row", [
      {
        memberName: "toolbar",
        kind: "component",
        access: "field",
        componentClassName: "Toolbar",
        collection: false,
      },
    ]);
    compiled(Toolbar, toolbar);
    compiled(Row, { ...row, components: [toolbar] });
    compiled(Table, {
      ...pageManifest("Table"),
      tools: [],
      members: [
        {
          memberName: "rows",
          kind: "component",
          access: "field",
          componentClassName: "Row",
          collection: true,
        },
      ],
      components: [row, toolbar],
    });
    const host = await hostOn(page, [Table]);
    expect(logged).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        message:
          'The Page Object class "Toolbar" declares no root and has many instances below a collection: Table.rows[].toolbar (below a collection).',
      })
    );
    await observePageObjects(host);
    expect(names(host)).toEqual(["Row.open"]);
  });

  it("lets a collection tool act on a nested instance of its class, marked by class at every depth, without adding tools", async () => {
    const page = await pageShowing(`
      <ul>
        <li id="src">src
          <ul><li id="lib">lib<ul><li id="util">util.ts</li></ul></li></ul>
        </li>
      </ul>
    `);
    const expanded: string[] = [];
    class TreeItem {
      constructor(
        readonly page: Page,
        readonly id: string,
        readonly children: TreeItem[] = []
      ) {}
      get container(): Locator {
        return this.page.locator(`#${this.id}`);
      }
      expand() {
        expanded.push(this.id);
      }
    }
    ayme({ root: (self: TreeItem) => self.container })(TreeItem);
    class FileTree {
      items: TreeItem[];
      constructor(page: Page) {
        this.items = [
          new TreeItem(page, "src", [
            new TreeItem(page, "lib", [new TreeItem(page, "util")]),
          ]),
        ];
      }
    }
    compiled(FileTree, {
      className: "FileTree",
      members: [
        {
          memberName: "items",
          kind: "component",
          access: "field",
          componentClassName: "TreeItem",
          collection: true,
        },
      ],
      tools: [],
      components: [
        {
          className: "TreeItem",
          members: [
            locator("container"),
            {
              memberName: "children",
              kind: "component",
              access: "field",
              componentClassName: "TreeItem",
              collection: true,
            },
          ],
          tools: [action("TreeItem.expand", "TreeItem.expand")],
        },
      ],
    });
    const host = await hostOn(page, [FileTree]);
    await observePageObjects(host);

    expect(names(host)).toEqual(["TreeItem.expand"]);
    const util = await idInTree(host, "TreeItem", 2);
    if (!listed(host, "TreeItem.expand")?.available)
      throw new Error("Expected TreeItem.expand to be available.");

    await host.tools.run("TreeItem.expand", { id: util }, byCommand);

    expect(expanded).toEqual(["util"]);
  });
});
