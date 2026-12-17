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
  returnPoms: string[] = []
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
        returnPoms,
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

  it("drops a non-JSON return value from a Page Object Action", async () => {
    expect(
      await answerOf(
        returning("LocatorPage", (page) => ({ nested: page.locator("div") }))
      )
    ).toEqual({ settled: true });
  });

  it("drops a returned Page Object class instance from a Page Object Action", async () => {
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
