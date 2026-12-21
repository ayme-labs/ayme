import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { observePageObjects } from "../../internal";
import {
  compiled,
  hostOn,
  pageShowing,
  useChromium,
} from "../../../testing/nodeHost.testSupport";

useChromium();

/** A Page Object with one action, `Name.act`, returning what `act` returns. */
function returning(
  className: string,
  act: (page: Page) => unknown,
  returnPoms?: string[]
) {
  const Model = class {
    constructor(readonly page: Page) {}
    act() {
      return act(this.page);
    }
  };
  Object.defineProperty(Model, "name", { value: className });
  return compiled(Model, {
    className,
    members: [],
    components: [],
    tools: [
      {
        methodName: "act",
        toolName: `${className}.act`,
        description: "Act.",
        parameters: [],
        // The compiler writes it only for an action that may return one.
        ...(returnPoms && { returnPoms }),
      },
    ],
  });
}

/** The agent's answer to `Model.act` on a page showing some content. */
async function answerOf(Model: ReturnType<typeof returning>) {
  const page = await pageShowing('<div id="app"><span>Content</span></div>');
  const ayme = await hostOn(page, [Model]);
  await observePageObjects(ayme);
  return ayme.tools.run(`${Model.name}.act`, {});
}

describe("Page Object Action results", () => {
  it("returns a JSON value under result from a Page Object Action", async () => {
    expect(
      await answerOf(returning("CounterPage", () => ({ total: 42 })))
    ).toEqual({ settled: true, result: { total: 42 } });
  });

  it("leaves out the undefined fields of a returned value, as JSON does", async () => {
    expect(
      await answerOf(
        returning("ContactPage", () => ({
          name: "Ada",
          address: { city: "London", zip: undefined },
          tags: undefined,
        }))
      )
    ).toStrictEqual({
      settled: true,
      result: { name: "Ada", address: { city: "London" } },
    });
  });

  it("shows an undefined item of a returned array as null, as JSON does, so the others keep their places", async () => {
    expect(
      await answerOf(returning("ScoresPage", () => [1, undefined, 3]))
    ).toEqual({ settled: true, result: [1, null, 3] });
  });

  it("says why a returned value that holds a page element is not shown", async () => {
    expect(
      await answerOf(
        returning("LocatorPage", (page) => ({
          name: "Ada",
          rows: [{ nested: page.locator("div") }],
        }))
      )
    ).toEqual({
      settled: true,
      resultNotShown:
        "The action returned a value whose rows[0].nested is an instance of Locator, which is not a JSON value.",
    });
  });

  it("says why a returned value that is not JSON itself is not shown", async () => {
    expect(await answerOf(returning("MapPage", () => new Map()))).toEqual({
      settled: true,
      resultNotShown:
        "The action returned an instance of Map, which is not a JSON value.",
    });
  });

  it("says what is not JSON in a value an action that may return a Page Object returned instead", async () => {
    expect(
      await answerOf(
        returning("SignInPage", () => ({ at: new Date() }), ["AccountPage"])
      )
    ).toEqual({
      settled: true,
      resultNotShown:
        "The action returned a value whose at is an instance of Date, which is not a JSON value.",
    });
  });

  it("leaves out, without a word, a Page Object the action is declared to return", async () => {
    class ChildComponent {
      constructor(readonly name: string) {}
    }
    expect(
      await answerOf(
        returning("ReturningPage", () => new ChildComponent("widget"), [
          "ChildComponent",
        ])
      )
    ).toEqual({ settled: true });
  });
});
