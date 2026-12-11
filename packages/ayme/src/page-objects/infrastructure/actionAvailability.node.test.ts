import type { Locator, Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { observePageObjects } from "../../internal";
import type { ToolManifest } from "../../shared";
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
});
