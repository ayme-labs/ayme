// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createPage, selectors } from "@ayme-dev/playwright-lite";
import type { Page } from "@playwright/test";

import { elementOn } from "../../../testing/elementRefs.testSupport";
import { ayme } from "../domain/decorators";
import { alwaysReaches } from "../../../testing/reach.testSupport";
import { rooted, rootOf } from "../../../testing/pomRoot.testSupport";
import { rootTargetPath } from "../domain/pomTree";
import { registerCompiledPom } from "../application";
import {
  startSession,
  type TestSession,
} from "../../../testing/session.testSupport";

// jsdom lacks checkVisibility, which Playwright 1.64 and Lite 0.10.0 call for
// every role query, and ayme runs Lite in jsdom only in tests. jsdom has no
// layout, so this answers for `display: none` on the element or an ancestor.
if (!("checkVisibility" in Element.prototype))
  Object.defineProperty(Element.prototype, "checkVisibility", {
    configurable: true,
    value(this: Element): boolean {
      return (
        getComputedStyle(this).display !== "none" &&
        (this.parentElement?.checkVisibility() ?? true)
      );
    },
  });

describe("registered Page Object targets", () => {
  let page: ReturnType<typeof createPage>;
  let session: TestSession;
  const listRegisteredPomTargets = () =>
    session.registry.listRegisteredPomTargets();
  const elementOfRef = (ref: string) => elementOn(page as Page, ref);
  beforeEach(async () => {
    page = createPage();
    session = await startSession(page as Page, {
      reach: alwaysReaches(),
      selectors,
    });
  });
  afterEach(() => {
    session.stop();
    document.body.innerHTML = "";
  });

  it("lists each element at its concrete member paths only", async () => {
    document.body.innerHTML = `
      <main>
        <input class="new" />
        <ul>
          <li class="item"><button>Milk</button><span class="tag">a</span></li>
          <li class="item"><button>Eggs</button></li>
        </ul>
        <header><h1>List</h1></header>
      </main>
    `;

    const item = (index: number) => {
      const root = page.locator(".item").nth(index);
      return rooted(root, {
        nameButton: root.locator("button"),
        tags: index === 0 ? [rooted(root.locator(".tag"), {})] : [],
      });
    };
    class ListPage {
      get root() {
        return page.locator("main");
      }
      get newItemInput() {
        return page.locator(".new");
      }
      readonly header = rooted(page.locator("header"), {
        title: page.locator("h1"),
      });
      readonly items = [item(0), item(1)];
    }
    ayme({ root: rootOf })(ListPage);
    registerCompiledPom(ListPage, {
      className: "ListPage",
      tools: [],
      members: [
        {
          memberName: "root",
          kind: "locator",
          access: "field",
          collection: false,
        },
        {
          memberName: "newItemInput",
          kind: "locator",
          access: "field",
          collection: false,
        },
        {
          memberName: "header",
          kind: "component",
          access: "field",
          componentClassName: "Header",
          collection: false,
        },
        {
          memberName: "items",
          kind: "component",
          access: "field",
          componentClassName: "ListItem",
          collection: true,
        },
      ],
      components: [
        {
          className: "Header",
          members: [
            {
              memberName: "root",
              kind: "locator",
              access: "field",
              collection: false,
            },
            {
              memberName: "title",
              kind: "locator",
              access: "field",
              collection: false,
            },
          ],
          tools: [],
        },
        {
          className: "ListItem",
          members: [
            {
              memberName: "root",
              kind: "locator",
              access: "field",
              collection: false,
            },
            {
              memberName: "nameButton",
              kind: "locator",
              access: "field",
              collection: false,
            },
            {
              memberName: "tags",
              kind: "component",
              access: "field",
              componentClassName: "Tag",
              collection: true,
            },
          ],
          tools: [],
        },
        {
          className: "Tag",
          members: [
            {
              memberName: "root",
              kind: "locator",
              access: "field",
              collection: false,
            },
          ],
          tools: [],
        },
      ],
    });
    session.register(ListPage);

    const targets = await listRegisteredPomTargets();
    const [milk, eggs] = document.querySelectorAll(".item");

    expect(targets.map(({ path }) => path)).toEqual([
      rootTargetPath("ListPage"),
      "ListPage.newItemInput",
      rootTargetPath("ListPage.header"),
      "ListPage.header.title",
      rootTargetPath("ListPage.items[0]"),
      "ListPage.items[0].nameButton",
      rootTargetPath("ListPage.items[0].tags[0]"),
      rootTargetPath("ListPage.items[1]"),
      "ListPage.items[1].nameButton",
    ]);
    expect(
      (
        await Promise.all(
          targets.map(async ({ path, ref }) => {
            const element = await elementOfRef(ref);
            return element === milk || element === eggs ? path : undefined;
          })
        )
      ).filter((path) => path !== undefined)
    ).toEqual([
      rootTargetPath("ListPage.items[0]"),
      rootTargetPath("ListPage.items[1]"),
    ]);
  });

  it("keeps the root target apart from a member named root that is not the root", async () => {
    document.body.innerHTML = `
      <section><p class="root">Intro</p></section>
    `;
    class Editor {
      get container() {
        return page.locator("section");
      }
      get root() {
        return page.locator(".root");
      }
    }
    ayme({ root: (self: Editor) => self.container })(Editor);
    registerCompiledPom(Editor, {
      className: "Editor",
      tools: [],
      members: [
        {
          memberName: "container",
          kind: "locator",
          access: "field",
          collection: false,
        },
        {
          memberName: "root",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
      components: [],
    });
    session.register(Editor);

    const targets = await listRegisteredPomTargets();

    expect(rootTargetPath("Editor")).not.toBe("Editor.root");
    expect(
      await Promise.all(
        targets.map(async ({ path, ref }) => [
          path,
          (await elementOfRef(ref))?.tagName,
        ])
      )
    ).toEqual([
      [rootTargetPath("Editor"), "SECTION"],
      ["Editor.root", "P"],
    ]);
  });

  it("names each target's member locator, as an Interaction on it names it", async () => {
    document.body.innerHTML = `
      <ul><li class="item"><button>Milk</button></li></ul>
    `;
    class ListPage {
      get addItemButton() {
        return page.getByRole("button", { name: "Milk" });
      }
      readonly items = [rooted(page.locator(".item").nth(0), {})];
    }
    registerCompiledPom(ListPage, {
      className: "ListPage",
      tools: [],
      members: [
        {
          memberName: "addItemButton",
          kind: "locator",
          access: "field",
          collection: false,
        },
        {
          memberName: "items",
          kind: "component",
          access: "field",
          componentClassName: "ListItem",
          collection: true,
        },
      ],
      components: [
        {
          className: "ListItem",
          members: [
            {
              memberName: "root",
              kind: "locator",
              access: "field",
              collection: false,
            },
          ],
          tools: [],
        },
      ],
    });
    session.register(ListPage);

    const targets = await listRegisteredPomTargets();

    expect(targets.map(({ path, locator }) => ({ path, locator }))).toEqual([
      {
        path: "ListPage.addItemButton",
        locator: "getByRole('button', { name: 'Milk' })",
      },
      {
        path: rootTargetPath("ListPage.items[0]"),
        locator: "locator('.item').first()",
      },
    ]);
  });

  it("reads the latest observation until the page changes, and a change made just before at once", async () => {
    document.body.innerHTML = '<ul><li class="item">Milk</li></ul>';
    let rootReads = 0;
    class ListPage {
      get items() {
        return page.locator(".item");
      }
    }
    ayme({
      root: () => {
        rootReads += 1;
        return page.locator("ul");
      },
    })(ListPage);
    registerCompiledPom(ListPage, {
      className: "ListPage",
      tools: [],
      members: [
        {
          memberName: "items",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
      components: [],
    });
    session.register(ListPage);
    const items = async () =>
      Promise.all(
        (await listRegisteredPomTargets())
          .filter(({ path }) => path === "ListPage.items")
          .map(async ({ ref }) => (await elementOfRef(ref))?.textContent)
      );

    expect(await items()).toEqual(["Milk"]);
    const reads = rootReads;
    expect(await items()).toEqual(["Milk"]);
    expect(rootReads).toBe(reads);

    document
      .querySelector("ul")!
      .insertAdjacentHTML("beforeend", '<li class="item">Eggs</li>');
    expect(await items()).toEqual(["Milk", "Eggs"]);
  });

  it("lists what a member's locator holds now, after a change no observation follows", async () => {
    document.body.innerHTML = '<input type="checkbox" class="done" />';
    class Todo {
      get checked() {
        return page.locator(".done:checked");
      }
    }
    registerCompiledPom(Todo, {
      className: "Todo",
      tools: [],
      members: [
        {
          memberName: "checked",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
      components: [],
    });
    session.register(Todo);
    const checked = async () =>
      (await listRegisteredPomTargets()).map(({ path }) => path);

    expect(await checked()).toEqual([]);
    document.querySelector<HTMLInputElement>(".done")!.checked = true;
    expect(await checked()).toEqual(["Todo.checked"]);
  });

  it("leaves out a member whose locator cannot be resolved, and lists the rest", async () => {
    document.body.innerHTML = '<input class="name" />';
    class Form {
      get broken() {
        return page.locator("[");
      }
      get name() {
        return page.locator(".name");
      }
    }
    registerCompiledPom(Form, {
      className: "Form",
      tools: [],
      members: [
        {
          memberName: "broken",
          kind: "locator",
          access: "field",
          collection: false,
        },
        {
          memberName: "name",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
      components: [],
    });
    session.register(Form);

    const targets = await listRegisteredPomTargets();

    expect(targets.map(({ path }) => path)).toEqual(["Form.name"]);
  });

  it("lists a member apart from the root only while it holds another element than the root, after a change no observation follows", async () => {
    document.body.innerHTML = `
      <input type="checkbox" id="a" checked />
      <input type="checkbox" id="b" />
    `;
    class Todos {
      get checked() {
        return page.locator("input:checked");
      }
    }
    ayme({ root: () => page.locator("#a") })(Todos);
    registerCompiledPom(Todos, {
      className: "Todos",
      tools: [],
      members: [
        {
          memberName: "checked",
          kind: "locator",
          access: "field",
          collection: false,
        },
      ],
      components: [],
    });
    session.register(Todos);
    const [a, b] = document.querySelectorAll("input");
    const targets = async () =>
      Promise.all(
        (await listRegisteredPomTargets()).map(async ({ path, ref }) => [
          path,
          (await elementOfRef(ref))?.id,
        ])
      );

    expect(await targets()).toEqual([[rootTargetPath("Todos"), "a"]]);
    a.checked = false;
    b.checked = true;
    expect(await targets()).toEqual([
      [rootTargetPath("Todos"), "a"],
      ["Todos.checked", "b"],
    ]);
    a.checked = true;
    b.checked = false;
    expect(await targets()).toEqual([[rootTargetPath("Todos"), "a"]]);
  });
});
