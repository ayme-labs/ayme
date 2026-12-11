import type { Page } from "@playwright/test";
import { expect, it, onTestFinished, vi } from "vitest";

import { inspectorPortOf, observePageObjects } from "../../internal";
import { ayme } from "../domain";
import type { InspectorLook, PomManifest } from "../../shared";
import { rooted } from "../../../testing/pomRoot.testSupport";
import {
  callerOf,
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// One Page Object Tool per class, whatever paths and registrations reach the
// class, as a Node Host lists it and an agent calls it.

useChromium();

const look = async (host: NodeHost) =>
  (await inspectorPortOf(host).request("look", undefined)) as InspectorLook;

/** The Page Object id of the instance rooted at `label`'s root. */
async function rootId(host: NodeHost, label: string) {
  const { targets, rootedInstances } = await look(host);
  const ref = targets.find(({ path }) => path === `${label}.@root`)?.ref;
  // The id a rooted tool of the instance's class lists for that root.
  const id = Object.values(rootedInstances)
    .flat()
    .find((instance) => ref !== undefined && instance.ref === ref)?.id;
  if (!id) throw new Error(`No Page Object id for ${label}.`);
  return id;
}

it.each([false, true])(
  "withholds a root-less child repeated through a recursive rooted class (collection: %s)",
  async (collection) => {
    const page = await pageShowing("<section>Tree</section>");
    class Toolbar {
      open() {}
    }
    class TreeItem {
      toolbar = new Toolbar();
      next = collection ? [] : undefined;
      constructor(readonly page: Page) {}
      get element() {
        return this.page.locator("section");
      }
    }
    ayme({ root: (self: TreeItem) => self.element })(TreeItem);
    const toolbar: PomManifest = {
      className: "Toolbar",
      members: [],
      components: [],
      tools: [{ methodName: "open", toolName: "Toolbar.open", parameters: [] }],
    };
    compiled(Toolbar, toolbar);
    const tree: PomManifest = {
      className: "TreeItem",
      tools: [],
      components: [],
      members: [
        {
          memberName: "toolbar",
          kind: "component",
          access: "field",
          componentClassName: "Toolbar",
          collection: false,
        },
        {
          memberName: "next",
          kind: "component",
          access: "field",
          componentClassName: "TreeItem",
          collection,
        },
      ],
    };
    compiled(TreeItem, { ...tree, components: [toolbar, tree] });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => logged.mockRestore());
    const host = await hostOn(page, [TreeItem]);
    await observePageObjects(host);
    expect(logged).toHaveBeenCalledWith(
      expect.objectContaining({
        message: collection
          ? 'The Page Object class "Toolbar" declares no root and is reached from more than one place: TreeItem.toolbar, TreeItem.next[].toolbar (below a collection).'
          : 'The Page Object class "Toolbar" declares no root and is reached from more than one place: TreeItem.toolbar, TreeItem.next.toolbar.',
      })
    );
    expect(host.tools.list().some(({ name }) => name === "Toolbar.open")).toBe(
      false
    );
    await expect(callerOf(host).run("Toolbar.open", {})).rejects.toThrow(
      'There is no tool "Toolbar.open".'
    );
  }
);

it("publishes one class tool across member paths and registrations and calls each root", async () => {
  const page = await pageShowing(
    '<button id="a">A</button><button id="b">B</button><button id="c">C</button>'
  );
  const called: string[] = [];
  const item = (page: Page, id: string) =>
    rooted(page.locator(`#${id}`), {
      open() {
        called.push(id);
      },
    });
  class FirstPage {
    first;
    second;
    constructor(page: Page) {
      this.first = item(page, "a");
      this.second = item(page, "b");
    }
  }
  class SecondPage {
    third;
    constructor(page: Page) {
      this.third = item(page, "c");
    }
  }
  const manifest = (className: string, members: string[]): PomManifest => ({
    className,
    tools: [],
    members: members.map((memberName) => ({
      memberName,
      kind: "component",
      access: "field",
      componentClassName: "Item",
      collection: false,
    })),
    components: [
      {
        className: "Item",
        members: [],
        tools: [{ methodName: "open", toolName: "Item.open", parameters: [] }],
      },
    ],
  });
  compiled(FirstPage, manifest("FirstPage", ["first", "second"]));
  compiled(SecondPage, manifest("SecondPage", ["third"]));
  const host = await hostOn(page, [FirstPage, SecondPage]);
  const agent = callerOf(host);
  await observePageObjects(host);
  expect(
    host.tools
      .list()
      .filter((t) => t.group === "pageObject")
      .map(({ name, className }) => ({ name, className }))
  ).toEqual([{ name: "Item.open", className: "Item" }]);
  for (const path of [
    "FirstPage.first",
    "FirstPage.second",
    "SecondPage.third",
  ])
    await agent.run("Item.open", { id: await rootId(host, path) });
  expect(called).toEqual(["a", "b", "c"]);
  host.pom.unregister(FirstPage);
  await observePageObjects(host);
  expect(
    host.tools.list().filter(({ name }) => name === "Item.open")
  ).toHaveLength(1);
  await agent.run("Item.open", { id: await rootId(host, "SecondPage.third") });
  expect(called).toEqual(["a", "b", "c", "c"]);
  host.pom.unregister(SecondPage);
  expect(host.tools.list().some(({ name }) => name === "Item.open")).toBe(
    false
  );
  expect(
    host.runs.list().filter((run) => run.tool === "Item.open")
  ).toHaveLength(4);
});

it("offers and calls every recursive instance, coalescing members on the same root", async () => {
  const page = await pageShowing(
    '<section id="outer">Outer<button id="inner">Inner</button></section>'
  );
  const called: string[] = [];
  class TreePage {
    node;
    alias;
    constructor(page: Page) {
      const inner = rooted(page.locator("#inner"), {
        open() {
          called.push("inner");
        },
      });
      Object.assign(inner, { child: inner });
      this.node = rooted(page.locator("#outer"), {
        child: inner,
        open() {
          called.push("outer");
        },
      });
      this.alias = rooted(page.locator("#inner"), {
        child: inner,
        open() {
          called.push("alias");
        },
      });
    }
  }
  const child = (memberName: string) => ({
    memberName,
    kind: "component" as const,
    access: "field" as const,
    componentClassName: "Node",
    collection: false,
  });
  compiled(TreePage, {
    className: "TreePage",
    members: [child("node"), child("alias")],
    tools: [],
    components: [
      {
        className: "Node",
        members: [child("child")],
        tools: [{ methodName: "open", toolName: "Node.open", parameters: [] }],
      },
    ],
  });
  const host = await hostOn(page, [TreePage]);
  await observePageObjects(host);
  expect((await look(host)).rootedInstances["Node.open"]).toMatchObject([
    {},
    {},
  ]);
  const id = await rootId(host, "TreePage.node.child");
  await callerOf(host).run("Node.open", { id });
  expect(called).toEqual(["inner"]);
  const remove = (selector: string) =>
    page.locator(selector).evaluate((element) => element.remove());
  await remove("#inner");
  await observePageObjects(host);
  expect(host.tools.list().some(({ name }) => name === "Node.open")).toBe(true);
  await remove("#outer");
  await observePageObjects(host);
  expect(host.tools.list().some(({ name }) => name === "Node.open")).toBe(
    false
  );
});

it("uses a class instance from a later registration when the first has none", async () => {
  const page = await pageShowing('<button id="later">Later</button>');
  const called = vi.fn();
  class First {
    items = [];
  }
  class Second {
    items;
    constructor(page: Page) {
      this.items = [rooted(page.locator("#later"), { open: called })];
    }
  }
  const manifest = (className: string): PomManifest => ({
    className,
    tools: [],
    members: [
      {
        memberName: "items",
        kind: "component",
        access: "field",
        componentClassName: "LaterItem",
        collection: true,
      },
    ],
    components: [
      {
        className: "LaterItem",
        tools: [
          { methodName: "open", toolName: "LaterItem.open", parameters: [] },
        ],
        members: [],
      },
    ],
  });
  compiled(First, manifest("First"));
  compiled(Second, manifest("Second"));
  const host = await hostOn(page, [First, Second]);
  await observePageObjects(host);
  expect(
    Object.keys(
      host.tools.list().find(({ name }) => name === "LaterItem.open")
        ?.inputSchema.properties ?? {}
    )
  ).toContain("id");
  await callerOf(host).run("LaterItem.open", {
    id: await rootId(host, "Second.items[0]"),
  });
  expect(called).toHaveBeenCalledOnce();
});
