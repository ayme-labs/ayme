import { rootId } from "../../../testing/agentCalls.testSupport";
import { afterEach, describe, expect, it } from "vitest";
import type { Page } from "@playwright/test";
import { expect as expectOnPage } from "@ayme-dev/playwright-lite";

import type { PomManifest, ToolManifest } from "../../shared";
import { ayme as model } from "../../page-objects/domain";
import { registerCompiledPom } from "../../page-objects/application";
import {
  callers,
  createAyme,
  createPage,
  type Ayme,
  type Run,
} from "../../index";
import { rootOf } from "../../../testing/pomRoot.testSupport";

// Runtime object seam: each Run in `ayme.runs` lists the Interactions it
// performed itself on the runtime's Page.

const FORM = `
  <main>
    <label>Item <input id="item"></label>
    <button id="add">Add</button>
    <button id="save">Save</button>
  </main>
`;

/** A Page Object whose tools fill the item field and press its buttons. */
class ListPage {
  constructor(readonly page: Page) {}
  get root() {
    return this.page.locator("main");
  }
  get item() {
    return this.page.locator("#item");
  }
  get addButton() {
    return this.page.locator("#add");
  }
  get saveButton() {
    return this.page.locator("#save");
  }
  async add(value: string) {
    await this.item.fill(value);
    await this.addButton.click();
  }
  async save() {
    await this.saveButton.click();
  }
  /** Waits for, scrolls to, focuses and checks the item before it saves. */
  async check() {
    await this.item.waitFor();
    await this.item.scrollIntoViewIfNeeded();
    await this.item.focus();
    await expectOnPage(this.item).toBeVisible();
    await this.item.blur();
    await this.saveButton.click();
  }
}
model({ root: rootOf })(ListPage);

registerCompiledPom(ListPage, {
  className: "ListPage",
  members: ["root", "item", "addButton", "saveButton"].map((memberName) => ({
    memberName,
    kind: "locator",
    access: "getter",
  })) as PomManifest["members"],
  tools: [
    tool("add", "ListPage.add", [
      { name: "value", optional: false, schema: { type: "string" } },
    ]),
    tool("save", "ListPage.save"),
    tool("check", "ListPage.check"),
  ],
  components: [],
});

const ITEM = "locator('#item')";
const ADD = "locator('#add')";
const SAVE = "locator('#save')";

describe("a Run's Interactions, in Chromium", () => {
  let ayme: Ayme;
  let stop: (() => void) | undefined;

  afterEach(() => {
    ayme.pom.unregister(ListPage);
    stop?.();
    stop = undefined;
    document.body.innerHTML = "";
  });

  /** Starts a session on the form with ListPage registered and live. */
  async function start(options: Parameters<typeof createAyme>[0] = {}) {
    document.body.innerHTML = FORM;
    ayme = createAyme({ pageFactory: () => createPage(), ...options });
    stop = ayme.start();
    ayme.pom.register(ListPage);
  }

  /** The Runs this test started, past the ones earlier tests left. */
  function runsSince(before: readonly Run[]): readonly Run[] {
    const earlier = new Set(before.map((run) => run.id));
    return ayme.runs.list().filter((run) => !earlier.has(run.id));
  }

  it("lists the fills and clicks a Page Object Tool Run made, in order, with their locators", async () => {
    await start();
    const before = ayme.runs.list();

    await ayme.tools.run("ListPage.add", {
      id: await rootId("ListPage"),
      args: { value: "Milk" },
    });

    expect(runsSince(before)).toEqual([
      expect.objectContaining({
        tool: "ListPage.add",
        interactions: [
          { operation: "fill", locator: ITEM, value: "Milk" },
          { operation: "click", locator: ADD },
        ],
      }),
    ]);
  });

  it("lists only the inputs a Run gave the page as its Interactions, not its waits, checks, scrolls or focus changes", async () => {
    await start();
    const before = ayme.runs.list();

    await ayme.tools.run("ListPage.check", {
      id: await rootId("ListPage"),
      args: {},
    });

    expect(runsSince(before)).toEqual([
      expect.objectContaining({
        tool: "ListPage.check",
        interactions: [{ operation: "click", locator: SAVE }],
      }),
    ]);
  });

  it("lists only each Run's own Interactions when two Runs start at the same moment", async () => {
    await start();
    const before = ayme.runs.list();

    await Promise.all([
      ayme.tools.run(
        "ListPage.add",
        { id: await rootId("ListPage"), args: { value: "Eggs" } },
        { by: "assistant" }
      ),
      ayme.tools.run(
        "ListPage.save",
        { id: await rootId("ListPage"), args: {} },
        { by: callers.inspector }
      ),
    ]);

    expect(runsSince(before)).toEqual([
      expect.objectContaining({
        by: "assistant",
        interactions: [
          { operation: "fill", locator: ITEM, value: "Eggs" },
          { operation: "click", locator: ADD },
        ],
      }),
      expect.objectContaining({
        by: callers.inspector,
        interactions: [{ operation: "click", locator: SAVE }],
      }),
    ]);
  });

  it("tells subscribers each time a Run gains an Interaction", async () => {
    await start();
    const before = ayme.runs.list();
    const heard: [string, number][] = [];
    const unsubscribe = ayme.runs.subscribe(() => {
      const [run] = runsSince(before);
      heard.push([run!.status, run!.interactions.length]);
    });

    await ayme.tools.run("ListPage.add", {
      id: await rootId("ListPage"),
      args: { value: "Milk" },
    });
    unsubscribe();

    expect(heard).toEqual([
      ["running", 0],
      ["running", 1],
      ["running", 2],
      ["succeeded", 2],
    ]);
  });
});

function tool(
  methodName: string,
  toolName: string,
  parameters: ToolManifest["parameters"] = []
): ToolManifest {
  return {
    methodName,
    toolName,
    description: methodName,
    parameters,
  };
}
