import type { Page } from "@playwright/test";
import { describe, expect, it, onTestFinished } from "vitest";

import { inspectorPortOf, observePageObjects } from "../../internal";
import type { PageObjectConstructor } from "../../page-objects/application";
import type { PomManifest } from "../../shared";
import { ToolInputError } from "../../shared";
import type { ToolInfo } from "../../runtime";
import { rooted } from "../../../testing/pomRoot.testSupport";
import {
  agentCall as callAsAgent,
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../../testing/nodeHost.testSupport";

// The session's tools as a Node Host's `ayme.tools` lists and runs them, and
// as the Session's agent calls them.

useChromium();

/** The host under test, which ListItem.archive watches while it runs. */
let running: NodeHost | undefined;

const pomManifest = (className: string, methodName: string): PomManifest => ({
  className,
  members: [],
  tools: [
    {
      methodName,
      toolName: `${className}.${methodName}`,
      description: `${methodName} on ${className}.`,
      parameters: [
        { name: "title", optional: false, schema: { type: "string" } },
      ],
    },
  ],
  components: [],
});

class TodoPage {
  addTodo() {}
}

class SettingsPage {
  save() {}
}

/** A Page Object whose actions have no description. */
class BarePage {
  open() {}
  close() {}
}

compiled(BarePage, {
  className: "BarePage",
  members: [],
  tools: [
    {
      methodName: "open",
      toolName: "BarePage.open",
      parameters: [],
      returnPoms: ["BarePage", "SettingsPage"],
    },
    { methodName: "close", toolName: "BarePage.close", parameters: [] },
  ],
  components: [],
});

/** A Page Object whose action takes a rest parameter. */
class GroupPage {
  static calls: unknown[][] = [];
  toggle(...args: unknown[]) {
    GroupPage.calls.push(args);
  }
}

compiled(TodoPage, pomManifest("TodoPage", "addTodo"));
compiled(GroupPage, {
  className: "GroupPage",
  members: [],
  tools: [
    {
      methodName: "toggle",
      toolName: "GroupPage.toggle",
      description: "Toggle refs in a group.",
      parameters: [
        { name: "group", optional: false, schema: { type: "number" } },
        {
          name: "refs",
          optional: false,
          schema: { type: "array", items: { type: "string" } },
          rest: true,
        },
      ],
    },
  ],
  components: [],
});
compiled(SettingsPage, pomManifest("SettingsPage", "save"));

/**
 * One list item whose archive action makes the item unavailable while the
 * call is still running, as a confirmation dialog opened over it does.
 */
class ListPage {
  readonly items;

  constructor(page: Page) {
    this.items = [
      rooted(page.locator("#item"), {
        async archive() {
          await page
            .locator("#item")
            .evaluate((item) => item.setAttribute("hidden", ""));
          // Return only once the session lists the tool unavailable, so it
          // goes unavailable while its own call is still running.
          while (
            running!.tools
              .list()
              .some(
                ({ name, available }) =>
                  name === "ListItem.archive" && available
              )
          )
            await new Promise((resolve) => setTimeout(resolve, 10));
          return "archived";
        },
      }),
    ];
  }
}

compiled(ListPage, {
  className: "ListPage",
  tools: [],
  members: [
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
      tools: [
        {
          methodName: "archive",
          toolName: "ListItem.archive",
          description: "archive on ListItem.",
          parameters: [],
        },
      ],
    },
  ],
});

/**
 * A page whose filter popover is its member `filter`, and whose action shows
 * that popover or a list item, which ListPage reaches through `items`.
 */
class ResponsesPage {
  readonly filter = { showOnly() {} };
  openFilter() {}
}

compiled(ResponsesPage, {
  className: "ResponsesPage",
  members: [
    {
      memberName: "filter",
      kind: "component",
      access: "field",
      componentClassName: "FilterPopover",
      collection: false,
    },
  ],
  tools: [
    {
      methodName: "openFilter",
      toolName: "ResponsesPage.openFilter",
      parameters: [],
      returnPoms: ["FilterPopover", "ListItem", "UnreachedPopover"],
    },
  ],
  components: [
    {
      className: "FilterPopover",
      members: [],
      tools: [
        {
          methodName: "showOnly",
          toolName: "FilterPopover.showOnly",
          parameters: [],
        },
      ],
    },
  ],
});

/** A page whose children are declared, two of them with a description. */
class RunsTable {
  readonly toolbar = new RunsToolbar();

  constructor(private readonly page: Page) {}

  get heading() {
    return this.page.locator("h1");
  }
  get rows() {
    return this.page.locator("tr");
  }

  refresh() {}
}

class RunsToolbar {}

compiled(RunsTable, {
  className: "RunsTable",
  description: "The runs of a project.",
  members: [
    {
      memberName: "heading",
      kind: "locator",
      access: "getter",
      collection: false,
    },
    {
      memberName: "rows",
      kind: "locator",
      access: "getter",
      collection: true,
      description: "One row per run.",
    },
    {
      memberName: "toolbar",
      kind: "component",
      access: "field",
      componentClassName: "RunsToolbar",
      collection: false,
      description: "Filters the runs.",
    },
  ],
  tools: [
    {
      methodName: "refresh",
      toolName: "RunsTable.refresh",
      parameters: [],
    },
  ],
  components: [{ className: "RunsToolbar", members: [], tools: [] }],
});

/**
 * A page holding two Page Objects, only one declared a child. As the build
 * compiles it, its manifest lists the undeclared one's class only because an
 * action returns it, and no member reaches it.
 */
class InboxPage {
  readonly filters = new InboxFilters();
  readonly menu = new InboxMenu();

  openMenu() {
    return this.menu;
  }
}

class InboxFilters {
  apply() {}
}

class InboxMenu {
  signOut() {}
}

const inboxFilters: PomManifest = {
  className: "InboxFilters",
  members: [],
  components: [],
  tools: [
    { methodName: "apply", toolName: "InboxFilters.apply", parameters: [] },
  ],
};
const inboxMenu: PomManifest = {
  className: "InboxMenu",
  members: [],
  components: [],
  tools: [
    { methodName: "signOut", toolName: "InboxMenu.signOut", parameters: [] },
  ],
};
compiled(InboxFilters, inboxFilters);
compiled(InboxMenu, inboxMenu);
compiled(InboxPage, {
  className: "InboxPage",
  members: [
    {
      memberName: "filters",
      kind: "component",
      access: "field",
      componentClassName: "InboxFilters",
      collection: false,
    },
  ],
  tools: [
    {
      methodName: "openMenu",
      toolName: "InboxPage.openMenu",
      parameters: [],
      returnPoms: ["InboxMenu"],
    },
  ],
  components: [inboxFilters, inboxMenu],
});

/** Every tool of the fixture session, in its order, with its group. */
const EXPECTED_TOOLS: [string, string][] = [
  ["page_objects", "agent"],
  ["TodoPage.addTodo", "pageObject"],
];

const names = (tools: readonly { name: string }[]) =>
  tools.map(({ name }) => name);

describe("the session's tools", () => {
  let ayme: NodeHost;
  let page: Page;

  /** Start a Node Host with TodoPage and `models` registered, on `body`. */
  async function startSession(models: PageObjectConstructor[] = [], body = "") {
    page = await pageShowing(body);
    ayme = await hostOn(page, [TodoPage, ...models]);
    running = ayme;
    onTestFinished(() => {
      running = undefined;
    });
    // A Page Object lists its tools once the first observation has run.
    await observePageObjects(ayme);
  }

  /** The names of the tools an agent can call now. */
  const agentNames = () =>
    ayme.tools
      .list()
      .filter(({ available }) => available)
      .map(({ name }) => name);
  const agentCall = (name: string, input: unknown) =>
    callAsAgent(ayme, name, input);
  const pomDefinitionText = async (...names: string[]) =>
    (await inspectorPortOf(ayme).request("pomDefinitionText", {
      names,
    })) as string;
  const item = '<ul><li id="item">Draft</li></ul>';

  it("lists every tool in its order, each in its group", async () => {
    await startSession();

    expect(ayme.tools.list().map(({ name, group }) => [name, group])).toEqual(
      EXPECTED_TOOLS
    );
  });

  it("tells subscribers when a Page Object registers, and returns a new list only then", async () => {
    await startSession();
    const before = ayme.tools.list();
    expect(ayme.tools.list()).toBe(before);
    const heard: (readonly ToolInfo[])[] = [];
    onTestFinished(ayme.tools.subscribe((tools) => heard.push(tools)));

    ayme.pom.register(SettingsPage);
    await expect
      .poll(() => names(ayme.tools.list()))
      .toContain("SettingsPage.save");
    expect(heard).toEqual([ayme.tools.list()]);
    expect(ayme.tools.list()).not.toBe(before);

    // A second registration changes nothing; the last one withdraws it.
    ayme.pom.register(SettingsPage);
    ayme.pom.unregister(SettingsPage);
    expect(heard).toHaveLength(1);
    ayme.pom.unregister(SettingsPage);
    expect(heard).toHaveLength(2);
    expect(heard[1]).toEqual(before);
  });

  it("throws a ToolInputError for input the tool's schema rejects, for an agent's call too", async () => {
    await startSession();
    // A name typed as any string, as an application passing user input does.
    const addTodo: string = "TodoPage.addTodo";

    await expect(ayme.tools.run(addTodo, {})).rejects.toBeInstanceOf(
      ToolInputError
    );
    await expect(agentCall(addTodo, {})).rejects.toBeInstanceOf(ToolInputError);
  });

  it("returns the result of a call that makes its own Page Object leave the page, then withdraws the tool", async () => {
    await startSession([ListPage], item);
    await expect.poll(agentNames).toContain("ListItem.archive");
    const tree = (await agentCall("page_objects", {})) as string;
    const id = tree.match(/ListItem (po\d+)/)?.[1];
    if (!id) throw new Error("Expected an id for ListItem.");
    const heard: (readonly ToolInfo[])[] = [];
    onTestFinished(ayme.tools.subscribe((tools) => heard.push(tools)));

    expect(await agentCall("ListItem.archive", { id, args: {} })).toMatchObject(
      { result: "archived" }
    );

    // Subscribers heard of the change before the call returned.
    expect(heard.at(-1)?.map(({ name }) => name)).not.toContain(
      "ListItem.archive"
    );
    expect(heard.at(-1)).toBe(ayme.tools.list());
    expect(agentNames()).not.toContain("ListItem.archive");
  });

  it("refuses a Structural Ref in place of a Page Object id as wrong input, for an agent's call too", async () => {
    await startSession([ListPage], item);
    await expect.poll(agentNames).toContain("ListItem.archive");
    const ref = "e1";
    const refused = {
      name: "ToolInputError",
      message:
        "Input property ref is not supported. Input property id is required.",
    };

    await expect(
      ayme.tools.run("ListItem.archive", { ref, args: {} } as never)
    ).rejects.toMatchObject(refused);
    await expect(
      agentCall("ListItem.archive", { ref, args: {} })
    ).rejects.toMatchObject(refused);
    expect(await page.locator("#item").isHidden()).toBe(false);
  });

  it("refuses a malformed Page Object id as wrong input, and fails for one no Page Object has", async () => {
    await startSession([ListPage], item);
    await expect.poll(agentNames).toContain("ListItem.archive");

    await expect(
      ayme.tools.run("ListItem.archive", { id: "e1" } as never)
    ).rejects.toMatchObject({
      name: "ToolInputError",
      message:
        'Input property id is not a Page Object id, written po<n>: "e1".',
    });
    await expect(
      ayme.tools.run("ListItem.archive", { id: "po999999" } as never)
    ).rejects.toMatchObject({
      name: "RefResolutionError",
      message:
        'Cannot call ListItem.archive on Page Object "po999999": it is not on the page.',
    });
  });

  it("leaves out a Page Object Tool whose Page Object is not on the page, refuses to run it, and lists it once the Page Object is", async () => {
    await startSession([ListPage], '<ul><li id="item" hidden>Draft</li></ul>');
    const archive = () =>
      ayme.tools.list().find(({ name }) => name === "ListItem.archive");
    await expect
      .poll(() => ayme.tools.list().map(({ name }) => name))
      .toContain("page_objects");

    expect(archive()).toBeUndefined();
    await expect(
      ayme.tools.run("ListItem.archive", {
        id: "po999999",
        args: {},
      } as never)
    ).rejects.toThrow(
      'Cannot call ListItem.archive on Page Object "po999999": it is not on the page.'
    );

    await page
      .locator("#item")
      .evaluate((element) => element.removeAttribute("hidden"));
    await expect
      .poll(archive)
      .toMatchObject({ group: "pageObject", available: true });
    expect(agentNames()).toContain("ListItem.archive");
  });

  it("lists a Page Object Tool a click would not reach as unavailable with the element in the way, and refuses to run it", async () => {
    await startSession(
      [ListPage],
      `${item}<dialog id="confirm" aria-label="Archive item"><button>Confirm</button></dialog>`
    );
    const archive = () =>
      ayme.tools.list().find(({ name }) => name === "ListItem.archive");
    await expect.poll(archive).toMatchObject({ available: true });
    const tree = (await agentCall("page_objects", {})) as string;
    const listItem = tree.match(/ListItem (po\d+)/)?.[1];
    if (!listItem) throw new Error("Expected an id for ListItem.");

    const confirm = page.locator("#confirm");
    await confirm.evaluate((dialog: HTMLDialogElement) => dialog.showModal());
    await expect.poll(archive).toMatchObject({ available: false });
    const dialog = 'dialog "Archive item"';

    expect(archive()).toMatchObject({
      available: false,
      reason: `a click would not reach it; ${dialog} is in the way`,
    });
    expect(agentNames()).not.toContain("ListItem.archive");
    await expect(
      ayme.tools.run("ListItem.archive", {
        id: listItem,
        args: {},
      } as never)
    ).rejects.toThrow(
      `ListItem "${listItem}" is unavailable: a click would not reach it; ${dialog} is in the way.`
    );
    expect(await page.locator("#item").getAttribute("hidden")).toBeNull();

    await confirm.evaluate((dialog: HTMLDialogElement) => dialog.close());
    await expect.poll(archive).toMatchObject({ available: true });
    expect(archive()).not.toHaveProperty("reason");
  });

  it("gives the POM definition text of the named classes, or of every one, without reading the page", async () => {
    await startSession([SettingsPage]);

    const text = await pomDefinitionText("TodoPage");
    const all = await pomDefinitionText();

    expect(text).toMatch(/^TodoPage/);
    expect(text).not.toContain("SettingsPage");
    expect(all).toMatch(
      /TodoPage[\s\S]*SettingsPage|SettingsPage[\s\S]*TodoPage/
    );
  });

  it("gives declared children in the definitions: a Locator collection with [], a description as a comment", async () => {
    await startSession([RunsTable]);

    expect(await pomDefinitionText("RunsTable"))
      .toBe(`RunsTable // The runs of a project.
  heading
  rows[] // One row per run.
  toolbar: RunsToolbar // Filters the runs.

  refresh()`);
  });

  it("lists tools only through declared children, leaving out a Page Object an undeclared member holds", async () => {
    await startSession([InboxPage]);

    const listed = names(ayme.tools.list());
    expect(listed).toEqual(
      expect.arrayContaining(["InboxPage.openMenu", "InboxFilters.apply"])
    );
    expect(listed).not.toContain("InboxMenu.signOut");
    await expect(agentCall("InboxMenu.signOut", {})).rejects.toThrow();

    expect(await pomDefinitionText("InboxPage")).toBe(`InboxPage
  filters: InboxFilters

  openMenu(): InboxMenu`);
  });

  it("lists a described action with its author's words as both descriptions", async () => {
    await startSession();

    expect(
      ayme.tools.list().find((tool) => tool.name === "TodoPage.addTodo")
    ).toMatchObject({
      authorDescription: "addTodo on TodoPage.",
      agentDescription: "addTodo on TodoPage.",
    });
  });

  it("lists a bare action with the Agent Description of what it shows next", async () => {
    await startSession([BarePage]);
    const listed = (name: string) =>
      ayme.tools.list().find((tool) => tool.name === name);

    expect(listed("BarePage.open")).toMatchObject({
      returnPoms: ["SettingsPage"],
      agentDescription: "Shows SettingsPage.",
    });
    expect(listed("BarePage.open")).not.toHaveProperty("authorDescription");
    expect(listed("BarePage.close")).not.toHaveProperty("returnPoms");
    expect(listed("BarePage.close")).not.toHaveProperty("agentDescription");
  });

  it("names returned classes in the Agent Description", async () => {
    await startSession([ResponsesPage, ListPage]);
    const listed = ayme.tools
      .list()
      .find((tool) => tool.name === "ResponsesPage.openFilter");

    expect(listed?.returnPoms).toEqual([
      "FilterPopover",
      "ListItem",
      "UnreachedPopover",
    ]);
    expect(listed?.agentDescription).toBe(
      "Shows FilterPopover or ListItem or UnreachedPopover."
    );
  });

  it("passes a rest parameter's list to the action as separate arguments", async () => {
    await startSession([GroupPage]);
    GroupPage.calls = [];

    await ayme.tools.run("GroupPage.toggle", {
      group: 2,
      refs: ["e1", "e2"],
    } as never);
    await ayme.tools.run("GroupPage.toggle", { group: 3 } as never);

    expect(GroupPage.calls).toEqual([[2, "e1", "e2"], [3]]);
  });

  it("refuses to run a tool no Page Object registered", async () => {
    await startSession();

    await expect(
      ayme.tools.run("SettingsPage.save", { title: "Draft" } as never)
    ).rejects.toThrow('There is no tool "SettingsPage.save".');
  });
});
