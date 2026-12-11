import type { Locator, Page } from "@playwright/test";
import { describe, expect, it, vi } from "vitest";

import { inspectorPortOf, observePageObjects } from "../../internal";
import type { InspectorLook, PomManifest, ToolManifest } from "../../shared";
import { ayme } from "../domain/decorators";
import { rootOf, rooted } from "../../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  idInTree,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// Observation and publication seam (ADR-0062) on a Node Host: a real Page
// Object with an availability predicate, observed on a real page, and what the
// listed tools and a call say about its actions.

useChromium();

const action = (methodName: string, toolName: string): ToolManifest => ({
  methodName: methodName.split(".").at(-1)!,
  toolName,
  description: methodName,
  parameters: [],
});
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
const availableNames = (host: NodeHost) =>
  host.tools
    .list()
    .filter((tool) => tool.available)
    .map((tool) => tool.name);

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
        expect(availableNames(host)).toContain("Panel.remove");
      } else {
        expect(availableNames(host)).not.toContain("Panel.remove");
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

    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(seen.every((self) => self === panel)).toBe(true);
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
    const look = (await inspectorPortOf(host).request(
      "look",
      undefined
    )) as InspectorLook;
    expect(
      look.rootedInstances["Row.archive"]?.map(({ available, reason }) => ({
        available,
        reason,
      }))
    ).toEqual([
      { available: true, reason: undefined },
      { available: false, reason },
    ]);
  });
});
