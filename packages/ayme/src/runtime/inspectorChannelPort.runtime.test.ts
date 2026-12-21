import type { Page } from "@playwright/test";
import { expect, it, onTestFinished, vi } from "vitest";

import { inspectorPortOf, observePageObjects } from "../internal";
import { ayme as aymeModel } from "../page-objects/domain";
import type { InspectorLook } from "../inspector";
import type { InspectorCommandResult, InspectorEvent } from "../shared";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
} from "../../testing/nodeHost.testSupport";

// The Inspector contract a Node Host serves its window, over a real started
// session: what it answers survives a JSON round trip unchanged.

useChromium();

const roundTrip = (value: unknown) => JSON.parse(JSON.stringify(value));

type State = {
  pageObjects: {
    manifest: { className: string };
    presentPaths: string[];
    threw?: Record<string, string>;
    tools: { name: string }[];
  }[];
};

it("answers a registered Page Object, its members by path and its definition text as plain JSON", async () => {
  class Form {
    constructor(readonly page: Page) {}
    get saveButton() {
      return this.page.locator("#save");
    }
    async save() {}
  }
  compiled(Form, {
    className: "Form",
    components: [],
    members: [{ memberName: "saveButton", kind: "locator", access: "getter" }],
    tools: [{ methodName: "save", toolName: "Form.save", parameters: [] }],
  });
  const ayme = await hostOn(
    await pageShowing('<button id="save">Save</button>'),
    [Form]
  );
  await observePageObjects(ayme);
  const contract = inspectorPortOf(ayme);

  const state = (await contract.request("getState", undefined)) as State;
  const look = (await contract.request("look", undefined)) as InspectorLook;
  const text = await contract.request("pomDefinitionText", { names: ["Form"] });

  const [form] = state.pageObjects;
  expect(form?.manifest.className).toBe("Form");
  expect(form?.presentPaths).toEqual([""]);
  expect(form?.tools.map((tool) => tool.name)).toEqual(["Form.save"]);
  const target = look.targets.find(({ path }) => path === "Form.saveButton");
  expect(target?.ref).toBeDefined();
  expect(look.targetsByRef[target!.ref!]).toEqual(["Form.saveButton"]);
  expect(text).toContain("Form");
  for (const value of [state, look, text])
    expect(roundTrip(value)).toStrictEqual(value);
});

it("answers why a Page Object whose present predicate threw is absent, by its path, until it stops throwing", async () => {
  let fail = true;
  class Panel {
    constructor(readonly page: Page) {}
  }
  aymeModel({
    present: () => {
      if (fail) throw new Error("broken on purpose");
      return true;
    },
  })(Panel);
  class Shell {
    readonly panel: Panel;
    constructor(readonly page: Page) {
      this.panel = new Panel(page);
    }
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
    components: [{ className: "Panel", members: [], tools: [] }],
  });
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  onTestFinished(() => logged.mockRestore());
  const ayme = await hostOn(await pageShowing("<h1>Shell</h1>"), [Shell]);
  await observePageObjects(ayme);
  const contract = inspectorPortOf(ayme);
  const shell = async () =>
    ((await contract.request("getState", undefined)) as State).pageObjects[0];

  expect((await shell())?.threw).toStrictEqual({
    panel:
      "Panel at Shell.panel: its present predicate threw broken on purpose.",
  });

  fail = false;
  await observePageObjects(ayme);

  expect((await shell())?.threw).toBeUndefined();
});

it("answers its commands and pushes its events as plain JSON, each state newer than the last", async () => {
  class Form {
    constructor(readonly page: Page) {}
    async save() {
      await this.page.locator("#save").click();
    }
  }
  compiled(Form, {
    className: "Form",
    components: [],
    members: [],
    tools: [{ methodName: "save", toolName: "Form.save", parameters: [] }],
  });
  const ayme = await hostOn(
    await pageShowing(
      '<button id="save" onclick="this.textContent = \'Saved\'">Save</button>'
    ),
    [Form]
  );
  await observePageObjects(ayme);
  const contract = inspectorPortOf(ayme);
  const events: InspectorEvent[] = [];
  const stop = contract.subscribe((event) =>
    events.push(event as InspectorEvent)
  );

  const ran = (await contract.request("runTool", {
    name: "Form.save",
  })) as InspectorCommandResult;
  const highlighted = (await contract.request("highlight", {
    layer: "hover",
    refs: [],
  })) as InspectorCommandResult;
  const missing = (await contract.request("runTool", {
    name: "no-such-tool",
  })) as InspectorCommandResult;
  await expect.poll(() => events.length).toBeGreaterThanOrEqual(2);
  stop();

  // The Run clicked: its Interaction is part of what crosses the channel.
  expect(
    ran.state.runs.find(({ tool }) => tool === "Form.save")?.interactions
  ).toMatchObject([{ operation: "click" }]);
  // A missing tool answers, with why, rather than rejecting.
  expect(missing.error).toBe('There is no tool "no-such-tool".');
  for (const value of [ran, highlighted, missing, ...events])
    expect(roundTrip(value)).toStrictEqual(value);
  const revisions = events.map(({ state }) => state.revision);
  for (const [index, revision] of revisions.entries()) {
    expect(revision).toBeTypeOf("number");
    if (index > 0) expect(revision).toBeGreaterThan(revisions[index - 1]!);
  }
});
