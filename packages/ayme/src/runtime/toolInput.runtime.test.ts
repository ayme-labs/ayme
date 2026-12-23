import type { Page } from "@playwright/test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { observePageObjects } from "../internal";
import type { PomManifest } from "../shared";
import { errorText } from "../shared";
import { rooted } from "../../testing/pomRoot.testSupport";
import {
  agentCall,
  compiled,
  hostOn,
  pageObjectTree,
  pageShowing,
  useChromium,
} from "../../testing/nodeHost.testSupport";

// One input check per Run (#895): before any tool runs, the Node Host checks
// its input against the tool's published input schema, for top-level and
// child Runs alike. Missing input is `{}`. The check comes after the tool is
// found and before its availability.

useChromium();

const manifest: PomManifest = {
  className: "InputPage",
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
      toolName: "InputPage.explode",
      description: "Always fails.",
      parameters: [],
    },
    {
      methodName: "publish",
      toolName: "InputPage.publish",
      description: "Publish.",
      parameters: [],
    },
    {
      methodName: "addTodo",
      toolName: "InputPage.addTodo",
      description: "Add a todo.",
      parameters: [
        { name: "title", optional: false, schema: { type: "string" } },
      ],
    },
    {
      methodName: "signIn",
      toolName: "InputPage.signIn",
      description: "Sign in.",
      // `signIn({ email, password }: Credentials, [x, y]: [number, number])`
      parameters: [
        {
          destructured: "object",
          optional: false,
          fields: [
            { name: "email", optional: false, schema: { type: "string" } },
            { name: "password", optional: false, schema: { type: "string" } },
          ],
        },
        {
          destructured: "array",
          optional: false,
          fields: [
            { name: "x", optional: false, schema: { type: "number" } },
            { name: "y", optional: false, schema: { type: "number" } },
          ],
        },
      ],
    },
    {
      methodName: "save",
      toolName: "InputPage.save",
      description: "Save.",
      // `save({ email, password }: Credentials = defaults)`
      parameters: [
        {
          destructured: "object",
          optional: true,
          fields: [
            { name: "email", optional: false, schema: { type: "string" } },
            { name: "password", optional: false, schema: { type: "string" } },
          ],
        },
      ],
    },
  ],
  components: [
    {
      className: "Item",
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
          toolName: "Item.archive",
          description: "Archive the item.",
          parameters: [],
        },
        {
          methodName: "pin",
          toolName: "Item.pin",
          description: "Pin the item.",
          parameters: [
            { name: "top", optional: true, schema: { type: "boolean" } },
          ],
        },
        {
          methodName: "move",
          toolName: "Item.move",
          description: "Move the item.",
          // `move([x, y]: [number, number] = [0, 0])`
          parameters: [
            {
              destructured: "array",
              optional: true,
              fields: [
                { name: "x", optional: false, schema: { type: "number" } },
                { name: "y", optional: false, schema: { type: "number" } },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const pin = vi.fn();
const signIn = vi.fn();
const save = vi.fn();
const move = vi.fn();

class InputPage {
  readonly items;
  constructor(readonly page: Page) {
    this.items = [rooted(page.locator("#item"), { archive() {}, pin, move })];
  }
  explode() {
    throw new Error("The page object action exploded.");
  }
  async publish() {
    await this.page.locator("#publish").click({ timeout: 1000 });
  }
  addTodo() {}
  signIn(...args: unknown[]) {
    signIn(...args);
  }
  save(...args: unknown[]) {
    save(...args);
  }
}

compiled(InputPage, manifest);

describe("the one input check every Run passes", () => {
  let removeOverlay: () => Promise<void>;
  let run: (name: string, input: unknown) => Promise<unknown>;
  let tree: () => Promise<string>;
  /** "ran", or the error text an agent gets. */
  const call = (name: string, input: unknown) =>
    run(name, input).then(() => "ran", errorText);
  /** The id of the Item in the Page Object Tree. */
  const itemId = async () => (await tree()).match(/ Item (po\d+)/)?.[1];

  beforeEach(async () => {
    // The fixed overlay covers the item, which leaves its tool unavailable.
    // The button sits above it, so a click reaches it, but it is disabled,
    // so the click times out.
    const page = await pageShowing(`
      <button id="publish" disabled style="position: relative; z-index: 1">Publish</button>
      <ul><li id="item">Draft</li></ul>
      <div id="overlay" style="position: fixed; inset: 0"></div>
    `);
    const ayme = await hostOn(page, [InputPage]);
    await observePageObjects(ayme);
    // An agent's listing hands page_objects no input, so its input check is
    // reached by application code's Run, as the browser original reaches it.
    run = (name, input) =>
      name === "page_objects"
        ? ayme.tools.run(name, input as never)
        : agentCall(ayme, name, input);
    tree = () => pageObjectTree(ayme);
    removeOverlay = async () => {
      await page.locator("#overlay").evaluate((overlay) => overlay.remove());
      await observePageObjects(ayme);
    };
  });

  it("refuses an unavailable tool's bad input as bad input", async () => {
    expect(
      await call("Item.archive", {
        id: "po404404",
        args: {},
        extra: 1,
      })
    ).toBe("ToolInputError: Input property extra is not supported.");
  });

  it("refuses an unavailable tool's good input as unavailable", async () => {
    expect(
      await call("Item.archive", {
        id: await itemId(),
        args: {},
      })
    ).toMatch(/^RuntimeStateError: Item "po\d+" is unavailable/);
  });

  it("names a tool that does not exist before looking at its input", async () => {
    expect(await call("InputPage.nothing", null)).toMatch(
      /^RuntimeStateError: .*InputPage\.nothing/
    );
  });

  it.each([
    [
      "a Page Object tool",
      "InputPage.explode",
      "The page object action exploded.",
    ],
    ["page_objects", "page_objects", "ran"],
  ])("runs %s with missing input as with {}", async (_, name, outcome) => {
    expect(await call(name, undefined)).toBe(outcome);
  });

  it.each([
    ["InputPage.addTodo", "ToolInputError: Input property title is required."],
  ])(
    "refuses missing input to %s by naming what it requires",
    async (name, error) => {
      expect(await call(name, undefined)).toBe(error);
    }
  );

  it.each(["InputPage.explode", "page_objects"])(
    "refuses null input to %s",
    async (name) => {
      expect(await call(name, null)).toBe(
        "ToolInputError: Tool input must be an object."
      );
    }
  );

  it("names every problem with a tool's input", async () => {
    expect(await call("InputPage.addTodo", { title: 1, extra: true })).toBe(
      "ToolInputError: Input property title must be a string. Input property extra is not supported."
    );
  });

  it("returns a browser action's failure with its name and call log", async () => {
    expect(await call("InputPage.publish", {})).toMatch(
      /^TimeoutError: locator\.click: Timeout 1000ms[\s\S]*Call log:/
    );
  });

  it("refuses an available tool's good input whose id names no Page Object on the page", async () => {
    await removeOverlay();

    expect(await call("Item.archive", { id: "po404404", args: {} })).toBe(
      'RefResolutionError: Cannot call Item.archive on Page Object "po404404": it is not on the page.'
    );
  });

  it("checks a collection tool's arguments as part of its input", async () => {
    await removeOverlay();

    expect(await call("Item.archive", { id: "po404404", args: { x: 1 } })).toBe(
      "ToolInputError: Input property args.x is not supported."
    );
  });

  it("hands a tool only the input properties it checked", async () => {
    await removeOverlay();
    const id = await itemId();
    pin.mockClear();

    // An inherited property is not part of the input the check reads.
    const input = Object.assign(Object.create({ args: { top: "yes" } }), {
      id,
    });
    expect(await call("Item.pin", input)).toBe("ran");
    expect(pin).toHaveBeenCalledOnce();
    expect(pin.mock.calls[0]![0]).toBeUndefined();
  });

  it("takes a destructured parameter's fields as input, and calls the action with them collected", async () => {
    expect(await call("InputPage.signIn", { email: "a@b.c", x: 1, y: 2 })).toBe(
      "ToolInputError: Input property password is required."
    );
    expect(signIn).not.toHaveBeenCalled();

    expect(
      await call("InputPage.signIn", {
        email: "a@b.c",
        password: "secret",
        x: 1,
        y: 2,
      })
    ).toBe("ran");
    expect(signIn).toHaveBeenCalledExactlyOnceWith(
      { email: "a@b.c", password: "secret" },
      [1, 2]
    );
  });

  it("takes a defaulted pattern all or nothing", async () => {
    await removeOverlay();
    expect(await call("InputPage.save", { email: "a@b.c" })).toBe(
      "ToolInputError: Input property password is required when email is given."
    );
    expect(save).not.toHaveBeenCalled();
    expect(await call("InputPage.save", {})).toBe("ran");
    expect(save).toHaveBeenCalledExactlyOnceWith(undefined);

    const id = await itemId();
    expect(await call("Item.move", { id, args: { y: 2 } })).toBe(
      "ToolInputError: Input property args.x is required when y is given."
    );
    expect(move).not.toHaveBeenCalled();
    expect(await call("Item.move", { id, args: { x: 1, y: 2 } })).toBe("ran");
    expect(move).toHaveBeenCalledExactlyOnceWith([1, 2]);
  });
});
