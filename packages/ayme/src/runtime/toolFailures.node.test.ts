import type { Page } from "@playwright/test";
import { beforeEach, describe, expect, it } from "vitest";

import { observePageObjects } from "../internal";
import type { PomManifest } from "../shared";
import { errorText } from "../shared";
import { rooted } from "../../testing/pomRoot.testSupport";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
  type NodeHost,
} from "../../testing/nodeHost.testSupport";

// A failing call an agent makes through a Node Host rejects with the error
// the Session hands the agent as the tool's failure.

useChromium();

const failingManifest: PomManifest = {
  className: "FailingPage",
  members: [
    {
      memberName: "items",
      kind: "component",
      access: "field",
      componentClassName: "Item",
      collection: true,
    },
  ],
  tools: [
    {
      methodName: "explode",
      toolName: "FailingPage.explode",
      description: "Always fails.",
      parameters: [],
    },
    {
      methodName: "save",
      toolName: "FailingPage.save",
      description: "Save the changes.",
      parameters: [],
    },
    {
      methodName: "addTodo",
      toolName: "FailingPage.addTodo",
      description: "Add a todo.",
      parameters: [
        { name: "title", optional: false, schema: { type: "string" } },
      ],
    },
  ],
  components: [
    {
      className: "Item",
      members: [{ memberName: "root", kind: "locator", access: "field" }],
      tools: [
        {
          methodName: "archive",
          toolName: "Item.archive",
          description: "Archive the item.",
          parameters: [],
        },
      ],
    },
  ],
};

class FailingPage {
  readonly items;
  constructor(readonly page: Page) {
    this.items = [rooted(page.locator("#item"), { archive() {} })];
  }
  async save() {
    await this.page.locator("#save").click({ timeout: 1000 });
  }
  explode() {
    throw new Error("The page object action exploded.");
  }
  addTodo() {}
}

compiled(FailingPage, failingManifest);

describe("tool failures an agent gets", () => {
  let page: Page;
  let ayme: NodeHost;

  beforeEach(async () => {
    // The button sits above the fixed overlay, so a click reaches it, but it
    // is disabled, so the click times out. The overlay covers the item.
    page = await pageShowing(`
      <button id="save" disabled style="position: relative; z-index: 1">Save changes</button>
      <ul><li id="item">Draft</li></ul>
      <div style="position: fixed; inset: 0"></div>
    `);
    ayme = await hostOn(page, [FailingPage]);
    await observePageObjects(ayme);
  });

  const agentCall = (name: string, input: unknown) =>
    ayme.tools.run(name, input as never, { by: "ayme-command" });

  it("returns a browser action failure with its name and call log", async () => {
    expect(await agentCall("FailingPage.save", {}).catch(errorText)).toMatch(
      /^TimeoutError: locator\.click: Timeout 1000ms[\s\S]*Call log:/
    );
  });

  it("returns a throwing Page Object tool's message", async () => {
    expect(await agentCall("FailingPage.explode", {}).catch(errorText)).toBe(
      "The page object action exploded."
    );
  });

  it("returns input a Page Object tool's schema rejects as a ToolInputError", async () => {
    expect(
      await agentCall("FailingPage.explode", { extra: true }).catch(errorText)
    ).toMatch(/^ToolInputError: .*extra/);
  });

  it("names every problem with a Page Object tool's input", async () => {
    expect(
      await agentCall("FailingPage.addTodo", { name: "x" }).catch(errorText)
    ).toBe(
      "ToolInputError: Input property name is not supported. Input property title is required."
    );
  });

  it("returns a rooted tool's id that names no Page Object on the page as a RefResolutionError", async () => {
    // The overlay blocks the item, which leaves its tool unavailable.
    await page.locator("div").evaluate((overlay) => overlay.remove());
    await observePageObjects(ayme);
    expect(ayme.tools.list().map(({ name }) => name)).toContain("Item.archive");

    expect(
      await agentCall("Item.archive", {
        id: "po404404",
        args: {},
      }).catch(errorText)
    ).toBe(
      'RefResolutionError: Cannot call Item.archive on Page Object "po404404": it is not on the page.'
    );
  });
});
