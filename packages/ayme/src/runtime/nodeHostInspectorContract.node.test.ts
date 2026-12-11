import type { Page } from "@playwright/test";
import { expect, it } from "vitest";

import { inspectorPortOf, observePageObjects } from "../internal";
import type { InspectorLook } from "../inspector";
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
