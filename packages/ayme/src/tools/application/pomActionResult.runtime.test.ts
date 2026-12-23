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

  it("prints a returned value that holds a page element as Node does", async () => {
    expect(
      await answerOf(
        returning("LocatorPage", (page) => ({
          name: "Ada",
          rows: [{ nested: page.locator("div") }],
        }))
      )
    ).toEqual({
      settled: true,
      resultText: "{ name: 'Ada', rows: [ { nested: locator('div') } ] }",
    });
  });

  it("names a returned Page, and a Page Object that holds one, instead of printing their insides", async () => {
    class SavedDialog {
      constructor(readonly page: Page) {}
    }
    expect(
      await answerOf(
        returning("OpeningPage", (page) => ({
          name: "Ada",
          page,
          dialog: new SavedDialog(page),
        }))
      )
    ).toEqual({
      settled: true,
      resultText: "{ name: 'Ada', page: [Page], dialog: [SavedDialog] }",
    });
  });

  it("prints what is not JSON in a value an action that may return a Page Object returned instead", async () => {
    expect(
      await answerOf(
        returning("SignInPage", () => ({ at: new Date(0) }), ["AccountPage"])
      )
    ).toEqual({
      settled: true,
      resultText: "{ at: 1970-01-01T00:00:00.000Z }",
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
