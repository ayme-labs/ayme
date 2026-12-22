import type { Locator, Page } from "@playwright/test";
import { describe, expect, it, vi } from "vitest";

import { inPage, inspectorPortOf, observePageObjects } from "../../internal";
import type { PomManifest } from "../../shared";
import { ayme } from "../domain/decorators";
import { rootOf, rooted } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  idInTree,
  type NodeHost,
  pageObjectToolNames,
  pageShowing,
  useChromium,
  action,
  lookAtPage,
} from "../../../testing/nodeHost.testSupport";

// Observation and publication seam (ADR-0062) on a Node Host: a real Page
// Object with an availability predicate, observed on a real page, and what the
// listed tools and a call say about its actions.

useChromium();

const root = { memberName: "root", kind: "locator", access: "field" } as const;

/** Applies `@ayme.action({ available })` to `methodName` of `Class`, legacy mode. */
function withAvailability(
  Class: { prototype: object },
  methodName: string,
  available: (self: never) => boolean | string | Promise<boolean | string>
) {
  ayme.action({ available })(
    Class.prototype,
    methodName,
    Object.getOwnPropertyDescriptor(Class.prototype, methodName)!
  );
}

/** The tool `name` as `host`'s last observation listed it. */
const listed = (host: NodeHost, name: string) =>
  host.tools.list().find((tool) => tool.name === name);

/** Each item of the rooted tool `name`, as `host`'s Inspector look lists it. */
async function rootedInstances(host: NodeHost, name: string) {
  return (await lookAtPage(host)).look.rootedInstances[name] ?? [];
}

describe("Action Availability on a Node Host", () => {
  it.each([
    ["a sync true", () => true, { available: true }],
    ["a sync false", () => false, { available: false }],
    [
      "a sync string",
      () => "No item is selected",
      { available: false, reason: "No item is selected" },
    ],
    ["an async true", async () => true, { available: true }],
    ["an async false", async () => false, { available: false }],
    [
      "an async string",
      async () => "Nothing to remove",
      { available: false, reason: "Nothing to remove" },
    ],
    // An empty string is no reason.
    ["an empty string", () => "", { available: false }],
  ])(
    "lists the action of a present Page Object with what %s predicate answers",
    async (_label, predicate, expected) => {
      class Panel {
        readonly root: Locator;
        constructor(page: Page) {
          this.root = page.locator("#panel");
        }
        remove() {}
      }
      ayme({ root: rootOf })(Panel);
      withAvailability(Panel, "remove", predicate);
      compiled(Panel, {
        className: "Panel",
        members: [root],
        tools: [action("Panel.remove", "Panel.remove")],
        components: [],
      });
      const page = await pageShowing('<section id="panel">Panel</section>');
      const host = await hostOn(page, [Panel]);
      await observePageObjects(host);

      expect(listed(host, "Panel.remove")).toMatchObject(expected);
      if (expected.available) {
        expect(pageObjectToolNames(host, { available: true })).toEqual([
          "Panel.remove",
        ]);
      } else {
        expect(pageObjectToolNames(host, { available: true })).toEqual([]);
        if (!("reason" in expected))
          expect(listed(host, "Panel.remove")).not.toHaveProperty("reason");
        // The refusal carries the reason, or ends without one.
        const id = await idInTree(host, "Panel");
        await expect(
          host.tools.run("Panel.remove", { id } as never)
        ).rejects.toThrow(
          "reason" in expected
            ? `Panel "${id}" is unavailable: ${expected.reason}.`
            : `Panel "${id}" is unavailable.`
        );
      }
    }
  );

  it("answers with the class's own predicate, inherited, before the root's reach and the action's predicate, which it does not ask", async () => {
    abstract class Base {
      constructor(readonly root: Locator) {}
    }
    ayme({ root: rootOf, available: () => "A dialog is open" })(Base);
    const asked = vi.fn(() => "The app's own reason");
    class Panel extends Base {
      constructor(page: Page) {
        super(page.locator("#panel"));
      }
      remove() {}
    }
    withAvailability(Panel, "remove", asked);
    compiled(Panel, {
      className: "Panel",
      members: [root],
      tools: [action("Panel.remove", "Panel.remove")],
      components: [],
    });
    const page = await pageShowing('<section id="panel" inert>Panel</section>');
    const host = await hostOn(page, [Panel]);
    await observePageObjects(host);

    expect(listed(host, "Panel.remove")).toMatchObject({
      available: false,
      reason: "A dialog is open",
    });
    const id = await idInTree(host, "Panel");
    await expect(
      host.tools.run("Panel.remove", { id } as never)
    ).rejects.toThrow(`Panel "${id}" is unavailable: A dialog is open.`);
    expect(asked).not.toHaveBeenCalled();
  });

  it("judges each action by its own predicate, and refuses by the Page Object the tool belongs to", async () => {
    class Toolbar {
      readonly root: Locator;
      constructor(page: Page) {
        this.root = page.locator("#toolbar");
      }
      reset() {}
    }
    ayme({ root: rootOf })(Toolbar);
    class Panel {
      readonly root: Locator;
      constructor(page: Page) {
        this.root = page.locator("#panel");
      }
      removed = 0;
      remove() {
        this.removed += 1;
      }
      duplicate() {}
    }
    ayme({ root: rootOf })(Panel);
    withAvailability(Panel, "remove", () => "No item is selected");
    withAvailability(Panel, "duplicate", () => true);
    compiled(Toolbar, {
      className: "Toolbar",
      members: [root],
      tools: [action("Toolbar.reset", "Toolbar.reset")],
      components: [],
    });
    compiled(Panel, {
      className: "Panel",
      members: [root],
      tools: [
        action("Panel.remove", "Panel.remove"),
        action("Panel.duplicate", "Panel.duplicate"),
      ],
      components: [],
    });
    const page = await pageShowing(
      '<section id="toolbar">Toolbar</section><section id="panel">Panel</section>'
    );
    const host = await hostOn(page, [Toolbar, Panel]);
    await observePageObjects(host);

    expect(listed(host, "Toolbar.reset")).toMatchObject({ available: true });
    expect(listed(host, "Panel.remove")).toMatchObject({
      available: false,
      reason: "No item is selected",
    });
    expect(listed(host, "Panel.duplicate")).toMatchObject({ available: true });
    const id = await idInTree(host, "Panel");
    await expect(
      host.tools.run("Panel.remove", { id } as never)
    ).rejects.toThrow(`Panel "${id}" is unavailable: No item is selected.`);
    expect(host.pom.get(Panel).removed).toBe(0);
    await host.tools.run("Panel.duplicate", {
      id: await idInTree(host, "Panel"),
    } as never);
  });

  it("judges a page-level action by the page's own root, not by its components' roots", async () => {
    class Shell {
      readonly root: Locator;
      readonly panel: object;
      constructor(page: Page) {
        this.root = page.locator("#shell");
        this.panel = rooted(page.locator("#panel"), { close() {} });
      }
      archive() {}
    }
    ayme({ root: rootOf })(Shell);
    withAvailability(Shell, "archive", () => "Nothing is selected");
    compiled(Shell, {
      className: "Shell",
      members: [
        root,
        {
          memberName: "panel",
          kind: "component",
          access: "field",
          componentClassName: "Panel",
          collection: false,
        },
      ],
      tools: [action("Shell.archive", "Shell.archive")],
      components: [
        {
          className: "Panel",
          members: [root],
          tools: [action("Panel.close", "Panel.close")],
        },
      ],
    });
    const page = await pageShowing(
      '<section id="shell">Shell <div id="panel">Panel</div></section>'
    );
    const host = await hostOn(page, [Shell]);
    await observePageObjects(host);

    expect(listed(host, "Panel.close")).toMatchObject({ available: true });
    expect(listed(host, "Shell.archive")).toMatchObject({
      available: false,
      reason: "Nothing is selected",
    });
  });
  it("hands the predicate the live Page Object and wires one predicate to several actions", async () => {
    const seen: object[] = [];
    class Panel {
      readonly root: Locator;
      readonly removeButton: Locator;
      constructor(page: Page) {
        this.root = page.locator("#panel");
        this.removeButton = page.locator("#remove");
      }
      remove() {}
      duplicate() {}
    }
    ayme({ root: rootOf })(Panel);
    const canRemove = async (self: Panel) => {
      seen.push(self);
      return (
        (await self.removeButton.isVisible()) ||
        "This dashboard is built in or the last of its type"
      );
    };
    withAvailability(Panel, "remove", canRemove);
    withAvailability(Panel, "duplicate", canRemove);
    compiled(Panel, {
      className: "Panel",
      members: [
        root,
        { memberName: "removeButton", kind: "locator", access: "field" },
      ],
      tools: [
        action("Panel.remove", "Panel.remove"),
        action("Panel.duplicate", "Panel.duplicate"),
      ],
      components: [],
    });
    const page = await pageShowing(
      '<section id="panel">Panel <button id="remove" hidden>Remove</button></section>'
    );
    const host = await hostOn(page, [Panel]);
    await observePageObjects(host);
    const panel = host.pom.get(Panel);

    expect(seen).toEqual([panel, panel]);
    for (const name of ["Panel.remove", "Panel.duplicate"])
      expect(listed(host, name)).toMatchObject({
        available: false,
        reason: "This dashboard is built in or the last of its type",
      });

    await page.locator("#remove").evaluate((button) => {
      button.removeAttribute("hidden");
    });
    await observePageObjects(host);
    for (const name of ["Panel.remove", "Panel.duplicate"])
      expect(listed(host, name)).toMatchObject({ available: true });
    expect(listed(host, "Panel.remove")).not.toHaveProperty("reason");
  });

  it("judges a collection action per instance, offers it while one instance passes, and refuses the call on one that does not", async () => {
    // Another Page Object, registered first, owns none of the items.
    class Toolbar {
      readonly root: Locator;
      constructor(page: Page) {
        this.root = page.locator("#toolbar");
      }
      reset() {}
    }
    ayme({ root: rootOf })(Toolbar);
    compiled(Toolbar, {
      className: "Toolbar",
      members: [root],
      tools: [action("Toolbar.reset", "Toolbar.reset")],
      components: [],
    });
    class Item {
      constructor(readonly root: Locator) {}
      async recall() {
        await this.root.evaluate((item) => {
          item.setAttribute("data-state", "recalled");
        });
      }
    }
    ayme({ root: rootOf })(Item);
    const judged: Item[] = [];
    const canRecall = async (self: Item) => {
      judged.push(self);
      return (
        (await self.root.getAttribute("data-state")) === "sent" ||
        "Only a sent item can be recalled"
      );
    };
    withAvailability(Item, "recall", canRecall);
    class Outbox {
      readonly items: Item[];
      constructor(page: Page) {
        this.items = [
          new Item(page.locator("#draft")),
          new Item(page.locator("#sent")),
          // Not on the page: never judged.
          new Item(page.locator("#deleted")),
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
          members: [root],
          tools: [action("Item.recall", "Message.recall")],
        },
      ],
    } satisfies PomManifest);
    const page = await pageShowing(
      '<nav id="toolbar">Toolbar</nav><ul><li id="draft" data-state="draft">Draft</li><li id="sent" data-state="sent">Sent</li></ul>'
    );
    const host = await hostOn(page, [Toolbar, Outbox]);
    await observePageObjects(host);
    const outbox = host.pom.get(Outbox);
    expect(judged).toContain(outbox.items[0]);
    expect(judged).toContain(outbox.items[1]);
    expect(judged).not.toContain(outbox.items[2]);
    const draft = await idInTree(host, "Item", 0);
    const sent = await idInTree(host, "Item", 1);
    const state = () => page.locator("#sent").getAttribute("data-state");

    expect(listed(host, "Message.recall")).toMatchObject({ available: true });
    expect(listed(host, "Message.recall")).not.toHaveProperty("reason");
    await expect(
      host.tools.run("Message.recall", { id: draft } as never)
    ).rejects.toThrow(
      `Item "${draft}" is unavailable: Only a sent item can be recalled.`
    );
    expect(await state()).toBe("sent");
    await host.tools.run("Message.recall", { id: sent } as never);
    expect(await state()).toBe("recalled");

    await observePageObjects(host);
    expect(listed(host, "Message.recall")).toMatchObject({
      available: false,
      reason: "Only a sent item can be recalled",
    });
  });

  it("judges each item of a collection by its own root: offers the tool, refuses the covered item's id with its reason, and lists each item's verdict", async () => {
    class Row {
      constructor(readonly root: Locator) {}
      archive() {}
    }
    ayme({ root: rootOf })(Row);
    class Inbox {
      readonly rows: Row[];
      constructor(page: Page) {
        this.rows = [
          new Row(page.locator("#open")),
          new Row(page.locator("#covered")),
        ];
      }
    }
    compiled(Inbox, {
      className: "Inbox",
      members: [
        {
          memberName: "rows",
          kind: "component",
          access: "field",
          componentClassName: "Row",
          collection: true,
        },
      ],
      tools: [],
      components: [
        {
          className: "Row",
          members: [root],
          tools: [action("Row.archive", "Row.archive")],
        },
      ],
    } satisfies PomManifest);
    const page = await pageShowing(`
      <style>body { margin: 0 }</style>
      <ul style="margin:0;padding:0;list-style:none">
        <li id="open" style="height:40px">Open</li>
        <li id="covered" style="height:40px">Covered</li>
      </ul>
      <div role="dialog" aria-label="Busy" style="position:fixed;left:0;right:0;top:40px;height:40px"></div>`);
    const host = await hostOn(page, [Inbox]);
    const archived = vi.spyOn(host.pom.get(Inbox).rows[1]!, "archive");
    await observePageObjects(host);
    const covered = await idInTree(host, "Row", 1);
    const reason = 'a click would not reach it; dialog "Busy" is in the way';

    expect(listed(host, "Row.archive")).toMatchObject({ available: true });
    await expect(
      host.tools.run("Row.archive", { id: covered } as never)
    ).rejects.toThrow(`Row "${covered}" is unavailable: ${reason}.`);
    expect(archived).not.toHaveBeenCalled();
    expect(
      (await rootedInstances(host, "Row.archive")).map(
        ({ available, reason }) => ({ available, reason })
      )
    ).toEqual([
      { available: true, reason: undefined },
      { available: false, reason },
    ]);
  });
  it("does not ask the predicates of an item a click would not reach, and still asks the reachable item's", async () => {
    const asked: string[] = [];
    class Row {
      constructor(
        readonly id: string,
        readonly root: Locator
      ) {}
      archive() {}
    }
    ayme({ root: rootOf })(Row);
    withAvailability(Row, "archive", (self: Row) => {
      asked.push(self.id);
      return `${self.id} is read-only`;
    });
    class Inbox {
      readonly rows: Row[];
      constructor(page: Page) {
        this.rows = [
          new Row("open", page.locator("#open")),
          new Row("covered", page.locator("#covered")),
        ];
      }
    }
    compiled(Inbox, {
      className: "Inbox",
      members: [
        {
          memberName: "rows",
          kind: "component",
          access: "field",
          componentClassName: "Row",
          collection: true,
        },
      ],
      tools: [],
      components: [
        {
          className: "Row",
          members: [root],
          tools: [action("Row.archive", "Row.archive")],
        },
      ],
    } satisfies PomManifest);
    const page = await pageShowing(`
      <style>body { margin: 0 }</style>
      <ul style="margin:0;padding:0;list-style:none">
        <li id="open" style="height:40px">Open</li>
        <li id="covered" style="height:40px">Covered</li>
      </ul>
      <div role="dialog" aria-label="Busy" style="position:fixed;left:0;right:0;top:40px;height:40px"></div>`);
    const host = await hostOn(page, [Inbox]);
    await observePageObjects(host);
    expect(asked).toContain("open");
    expect(asked).not.toContain("covered");
    expect(
      (await rootedInstances(host, "Row.archive")).map(
        ({ available, reason }) => ({ available, reason })
      )
    ).toEqual([
      { available: false, reason: "open is read-only" },
      {
        available: false,
        reason: 'a click would not reach it; dialog "Busy" is in the way',
      },
    ]);
  });

  it("refuses a collection action owned by an item's singular child by that child's own verdict", async () => {
    class Editor {
      constructor(readonly root: Locator) {}
      async save() {
        await this.root.evaluate((button) => {
          button.removeAttribute("data-dirty");
        });
      }
    }
    ayme({ root: rootOf })(Editor);
    withAvailability(
      Editor,
      "save",
      async (self: Editor) =>
        (await self.root.getAttribute("data-dirty")) !== null ||
        "Nothing to save"
    );
    class Item {
      readonly editor: Editor;
      constructor(readonly root: Locator) {
        this.editor = new Editor(root.locator("button"));
      }
    }
    ayme({ root: rootOf })(Item);
    class Outbox {
      readonly items: Item[];
      constructor(page: Page) {
        this.items = [
          new Item(page.locator("#clean")),
          new Item(page.locator("#dirty")),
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
            root,
            {
              memberName: "editor",
              kind: "component",
              access: "field",
              componentClassName: "Editor",
              collection: false,
            },
          ],
          tools: [],
        },
        {
          className: "Editor",
          members: [root],
          tools: [action("Editor.save", "Editor.save")],
        },
      ],
    } satisfies PomManifest);
    const page = await pageShowing(
      '<ul><li id="clean"><button id="clean-save">Save</button></li><li id="dirty"><button id="dirty-save" data-dirty>Save</button></li></ul>'
    );
    const host = await hostOn(page, [Outbox]);
    await observePageObjects(host);
    const clean = await idInTree(host, "Editor", 0);
    const dirty = await idInTree(host, "Editor", 1);

    // The id names the editor, whose own availability decides the call.
    expect(listed(host, "Editor.save")).toMatchObject({ available: true });
    await expect(
      host.tools.run("Editor.save", { id: clean } as never)
    ).rejects.toThrow(`Editor "${clean}" is unavailable: Nothing to save.`);
    await host.tools.run("Editor.save", { id: dirty } as never);
    expect(
      await page.locator("#dirty-save").getAttribute("data-dirty")
    ).toBeNull();
  });

  it("names what is in the way by its role and name: an overlay, a native modal, an inert ancestor", async () => {
    // The overlay's pane and the holder's cover have no role but generic:
    // the reason names the overlay, the nearest ancestor with one, and
    // nothing for the cover, whose only such ancestor holds the root.
    class Shell {
      readonly covered: object;
      readonly frozen: object;
      readonly held: object;
      readonly blocked: object;
      constructor(page: Page) {
        this.covered = rooted(page.locator("#covered"), { close() {} });
        this.frozen = rooted(page.locator("#frozen"), { close() {} });
        this.held = rooted(page.locator("#held"), { close() {} });
        this.blocked = rooted(page.locator("#blocked"), { close() {} });
      }
    }
    const child = (memberName: string) =>
      ({
        memberName,
        kind: "component",
        access: "field",
        componentClassName: "Panel",
        collection: false,
      }) as const;
    compiled(Shell, {
      className: "Shell",
      members: [
        child("covered"),
        child("frozen"),
        child("held"),
        child("blocked"),
      ],
      tools: [],
      components: [
        {
          className: "Panel",
          members: [root],
          tools: [action("close", "Panel.close")],
        },
      ],
    });
    const page = await pageShowing(`
      <div id="wrapper"><section id="covered" style="height:40px">Covered</section></div>
      <div id="inertWrapper" role="group" aria-label="Frozen" inert><section id="frozen" style="height:40px">Frozen</section></div>
      <div id="holder" role="region" aria-label="Holder" style="position:relative"><section id="held" style="height:40px">Held</section><div id="cover" style="position:absolute;inset:0"></div></div>
      <section id="blocked" style="height:40px">Blocked</section>
      <div id="overlay" role="dialog" aria-label="Cookie settings" style="position:absolute;left:0;top:0;width:100%;height:40px"><div id="pane" style="height:100%"></div></div>
      <dialog id="modal" aria-label="Archive item"><button>Confirm</button></dialog>
      <div role="region" aria-label="Dialogs"><dialog id="quiet" aria-hidden="true"><button>Confirm</button></dialog></div>`);
    const host = await hostOn(page, [Shell]);
    await observePageObjects(host);

    const instance = async (id: string) => {
      for (const found of await rootedInstances(host, "Panel.close"))
        if (
          found.ref !== undefined &&
          (await page.locator(`ayme-ref=${found.ref}`).getAttribute("id")) ===
            id
        )
          return found;
      return undefined;
    };
    expect(listed(host, "Panel.close")).toMatchObject({ available: true });
    expect(await instance("covered")).toMatchObject({
      available: false,
      reason:
        'a click would not reach it; dialog "Cookie settings" is in the way',
    });
    expect(await instance("frozen")).toMatchObject({
      available: false,
      reason: 'a click would not reach it; group "Frozen" is in the way',
    });
    expect(await instance("held")).toMatchObject({
      available: false,
      reason: "a click would not reach it",
    });
    expect(await instance("blocked")).toMatchObject({ available: true });

    // The modal is named as soon as the probe finds it, whatever page state
    // the agent read.
    await page.evaluate(() => {
      document.querySelector<HTMLDialogElement>("#modal")!.showModal();
    });
    await observePageObjects(host);
    expect(await instance("blocked")).toMatchObject({
      available: false,
      reason: 'a click would not reach it; dialog "Archive item" is in the way',
    });

    // A modal hidden from the accessibility tree, which no snapshot shows,
    // is not named, and neither is the region around it.
    await page.evaluate(() => {
      document.querySelector<HTMLDialogElement>("#modal")!.close();
      document.querySelector<HTMLDialogElement>("#quiet")!.showModal();
    });
    await observePageObjects(host);
    expect(await instance("blocked")).toMatchObject({
      available: false,
      reason: "a click would not reach it",
    });
  });

  /** A rooted `Panel` with one action, `Panel.act`, on a page showing `body`, observed. */
  async function observedPanel(body: string, act: () => void = () => {}) {
    class Panel {
      readonly root: Locator;
      constructor(page: Page) {
        this.root = page.locator("#panel");
      }
      act() {
        act();
      }
    }
    ayme({ root: rootOf })(Panel);
    compiled(Panel, {
      className: "Panel",
      members: [root],
      tools: [action("Panel.act", "Panel.act")],
      components: [],
    });
    const page = await pageShowing(body);
    const host = await hostOn(page, [Panel]);
    await observePageObjects(host);
    return { page, host };
  }

  it("gives the reason without naming anything when nothing in the way has a role", async () => {
    const { host } = await observedPanel(
      '<style>body { pointer-events: none }</style><section id="panel" aria-label="Panel" style="height:40px"><button>Act</button></section>'
    );

    expect(listed(host, "Panel.act")).toMatchObject({
      available: false,
      reason: "a click would not reach it",
    });
  });

  it("names the element over the root's centre when several are in the way", async () => {
    const { host } = await observedPanel(`
      <section id="panel" style="position:absolute;left:0;top:0;width:300px;height:100px"><button>Act</button></section>
      <div role="banner" aria-label="Top" style="position:absolute;left:0;top:0;width:300px;height:20px"></div>
      <div role="dialog" aria-label="Middle" style="position:absolute;left:0;top:20px;width:300px;height:80px"></div>`);

    expect(listed(host, "Panel.act")).toMatchObject({
      available: false,
      reason: 'a click would not reach it; dialog "Middle" is in the way',
    });
  });
  /** A rooted `Panel` whose `remove` its predicate judges, on a page showing `body`, observed. */
  async function observedRemovable(
    predicate: () => boolean | string,
    body = '<section id="panel">Panel</section>'
  ) {
    class Panel {
      readonly root: Locator;
      constructor(page: Page) {
        this.root = page.locator("#panel");
      }
      removed = 0;
      remove() {
        this.removed += 1;
      }
    }
    ayme({ root: rootOf })(Panel);
    withAvailability(Panel, "remove", predicate);
    compiled(Panel, {
      className: "Panel",
      members: [root],
      tools: [action("Panel.remove", "Panel.remove")],
      components: [],
    });
    const page = await pageShowing(body);
    const host = await hostOn(page, [Panel]);
    await observePageObjects(host);
    return { page, host, panel: () => host.pom.get(Panel) };
  }

  it("withdraws the tools of a Page Object that is not on the page, whatever its predicates say", async () => {
    const predicate = vi.fn(() => true);
    const { page, host } = await observedRemovable(
      predicate,
      '<section id="panel" hidden>Panel</section>'
    );

    expect(listed(host, "Panel.remove")).toBeUndefined();
    // A predicate is asked only about a Page Object that is on the page.
    expect(predicate).not.toHaveBeenCalled();

    await page.locator("#panel").evaluate((panel) => {
      panel.removeAttribute("hidden");
    });
    await observePageObjects(host);
    expect(listed(host, "Panel.remove")).toMatchObject({ available: true });
    expect(predicate).toHaveBeenCalled();
  });

  it("decides application code's call by the last observation, though its Run reads the page before the action", async () => {
    let verdict: boolean | string = true;
    const { host, panel } = await observedRemovable(() => verdict);
    expect(listed(host, "Panel.remove")).toMatchObject({ available: true });
    // An observation that finds nothing new tells the registry's
    // subscribers nothing: the Inspector window's contract hears no event.
    // (`tools.subscribe` would not tell: it compares the lists itself.)
    const events: unknown[] = [];
    const stop = inspectorPortOf(host).subscribe((event) => events.push(event));
    events.length = 0;
    await observePageObjects(host);
    await observePageObjects(host);
    stop();
    expect(events).toEqual([]);
    const panelId = await idInTree(host, "Panel");

    verdict = "Nothing is selected";
    await host.tools.run("Panel.remove", { id: panelId } as never);

    expect(panel().removed).toBe(1);
    await observePageObjects(host);
    expect(listed(host, "Panel.remove")).toMatchObject({
      available: false,
      reason: "Nothing is selected",
    });
  });

  it("makes an action whose predicate throws unavailable, with the sentence that names the Page Object Code that threw as its reason", async () => {
    const { host } = await observedRemovable(() => {
      throw new TypeError("store is undefined");
    });

    expect(listed(host, "Panel.remove")).toMatchObject({
      available: false,
      reason:
        "Panel.remove: its available predicate threw TypeError: store is undefined.",
    });
  });

  it("applies a predicate to a Page Object without a declared root", async () => {
    class Rootless {
      open() {}
      close() {}
    }
    withAvailability(Rootless, "open", () => "Not yet");
    compiled(Rootless, {
      className: "Rootless",
      members: [],
      tools: [
        action("Rootless.open", "Rootless.open"),
        action("Rootless.close", "Rootless.close"),
      ],
      components: [],
    });
    const host = await hostOn(await pageShowing("<main>App</main>"), [
      Rootless,
    ]);
    // All its tools wait for the observation that asks the predicate, so no
    // agent sees any of them before it has been, and that observation is
    // announced like an appearing root.
    expect(listed(host, "Rootless.open")).toBeUndefined();
    expect(listed(host, "Rootless.close")).toBeUndefined();
    const changes = vi.fn();
    const unsubscribe = host.tools.subscribe(changes);
    await observePageObjects(host);
    unsubscribe();

    expect(changes).toHaveBeenCalled();

    expect(listed(host, "Rootless.open")).toMatchObject({
      available: false,
      reason: "Not yet",
    });
    expect(listed(host, "Rootless.close")).toMatchObject({ available: true });
  });

  it("keeps the predicate of an action the constructor bound to the instance", async () => {
    class Panel {
      constructor() {
        this.remove = this.remove.bind(this);
      }
      remove() {}
    }
    withAvailability(Panel, "remove", () => "This dashboard is built in");
    compiled(Panel, {
      className: "Panel",
      members: [],
      tools: [action("Panel.remove", "Panel.remove")],
      components: [],
    });
    const host = await hostOn(await pageShowing("<main>App</main>"), [Panel]);
    await observePageObjects(host);

    expect(listed(host, "Panel.remove")).toMatchObject({
      available: false,
      reason: "This dashboard is built in",
    });
  });

  it("refuses a collection action by the item's verdict when another member shares the item's element", async () => {
    class Message {
      recalled = false;
      constructor(readonly root: Locator) {}
      recall() {
        this.recalled = true;
      }
    }
    ayme({ root: rootOf })(Message);
    withAvailability(
      Message,
      "recall",
      async (self: Message) =>
        (await self.root.textContent()) === "Sent" || "Not sent yet"
    );
    class Preview {
      constructor(readonly root: Locator) {}
    }
    ayme({ root: rootOf })(Preview);
    class Outbox {
      readonly preview: Preview;
      readonly items: Message[];
      constructor(page: Page) {
        // Declared before the items, and rooted at the first item's element.
        this.preview = new Preview(page.locator("#draft"));
        this.items = [
          new Message(page.locator("#draft")),
          new Message(page.locator("#sent")),
        ];
      }
    }
    compiled(Outbox, {
      className: "Outbox",
      members: [
        {
          memberName: "preview",
          kind: "component",
          access: "field",
          componentClassName: "Preview",
          collection: false,
        },
        {
          memberName: "items",
          kind: "component",
          access: "field",
          componentClassName: "Message",
          collection: true,
        },
      ],
      tools: [],
      components: [
        { className: "Preview", members: [root], tools: [] },
        {
          className: "Message",
          members: [root],
          tools: [action("Message.recall", "Message.recall")],
        },
      ],
    } satisfies PomManifest);
    const page = await pageShowing(
      '<ul><li id="draft">Draft</li><li id="sent">Sent</li></ul>'
    );
    const host = await hostOn(page, [Outbox]);
    await observePageObjects(host);
    const draft = await idInTree(host, "Message", 0);

    await expect(
      host.tools.run("Message.recall", { id: draft } as never)
    ).rejects.toThrow(`Message "${draft}" is unavailable: Not sent yet.`);
    expect(host.pom.get(Outbox).items[0]!.recalled).toBe(false);
  });

  // A root below the fold shows nothing to hit-test when it is observed, so
  // the call scrolls to it as its action would and tests it there (ADR-0062).
  it("scrolls to a below-fold root the observation could not hit-test, and runs the action", async () => {
    const acted = vi.fn();
    const { page, host } = await observedPanel(
      '<div style="height:3000px"></div><section id="panel" aria-label="Panel" style="height:40px"><button>Act</button></section>',
      acted
    );
    const scrollY = () => page.evaluate(() => window.scrollY);

    expect(listed(host, "Panel.act")).toMatchObject({ available: true });
    expect(await scrollY()).toBe(0);
    await host.tools.run("Panel.act", {
      id: await idInTree(host, "Panel"),
    } as never);
    expect(acted).toHaveBeenCalledOnce();
    expect(await scrollY()).toBeGreaterThan(0);
  });

  // Measuring a root under an overlay the app marked `data-ayme-exclude`
  // marks the overlay for the hit test; the probe's own observer must not
  // take that mark for page activity, or it would probe the page forever.
  it("probes a root under an excluded overlay without the hit-test mark starting another probe", async () => {
    let probes = 0;
    class Panel {
      readonly root: Locator;
      constructor(page: Page) {
        this.root = page.locator("#panel");
      }
      act() {}
    }
    // Asked once at each probe of the page: its calls count the probes.
    ayme({
      root: (panel: Panel) => {
        probes += 1;
        return panel.root;
      },
    })(Panel);
    compiled(Panel, {
      className: "Panel",
      members: [root],
      tools: [action("Panel.act", "Panel.act")],
      components: [],
    });
    const page = await pageShowing(`
      <section id="panel" style="position:fixed;left:0;top:0;width:200px;height:40px"><button>Act</button></section>
      <chat-widget data-ayme-exclude style="position: fixed; inset: 0; pointer-events: none; z-index: 2147483647"></chat-widget>
      <script>
        document.querySelector("chat-widget").attachShadow({ mode: "closed" }).innerHTML =
          '<style>:host([data-ayme-hit-test-through]) * { pointer-events: none !important }</style>' +
          '<div style="position: fixed; inset: 0; pointer-events: auto; background: white"></div>';
      </script>`);
    const host = await hostOn(page, [Panel]);
    await observePageObjects(host);
    expect(listed(host, "Panel.act")).toMatchObject({ available: true });

    // `probed` counts the changes the page has not told yet and runs the
    // probe due and at most one follow-up. Were the mark page activity, each
    // probe would make another due, which the second `probed` would run.
    await inPage(page).probed();
    const settled = probes;
    await inPage(page).probed();
    expect(probes).toBe(settled);
  });

  it("refuses a call on a below-fold root covered where the scroll lands, naming the cover", async () => {
    const acted = vi.fn();
    const { page, host } = await observedPanel(
      `
      <div style="height:3000px"></div>
      <section id="panel" aria-label="Panel" style="height:40px"><button>Act</button></section>
      <div style="height:3000px"></div>
      <div role="dialog" aria-label="Saving" style="position:fixed;left:0;right:0;top:30%;height:40%"></div>`,
      acted
    );

    expect(listed(host, "Panel.act")).toMatchObject({ available: true });
    const id = await idInTree(host, "Panel");
    await expect(host.tools.run("Panel.act", { id } as never)).rejects.toThrow(
      `Panel "${id}" is unavailable: a click would not reach it; dialog "Saving" is in the way.`
    );
    expect(acted).not.toHaveBeenCalled();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  });
});
