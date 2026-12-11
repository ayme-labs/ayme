import { afterEach, describe, expect, it } from "vitest";

import { runContext } from "../../../testing/agentCalls.testSupport";
import {
  createAymeRuntime,
  createPage,
  listAvailablePomTools,
  probeRegisteredPomMembers,
  registerPageObject,
} from "../../page-objects/infrastructure";
import { registerCompiledPom } from "../../page-objects/application";

describe("Page Object Action results in Chromium", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("returns a JSON value under result from a POM action", async () => {
    document.body.innerHTML = '<div id="app"><span>Count: 0</span></div>';

    class CounterPage {
      constructor(readonly page: unknown) {}
      getCount() {
        return { total: 42 };
      }
    }
    registerCompiledPom(CounterPage, {
      className: "CounterPage",
      members: [],
      components: [],
      tools: [
        {
          methodName: "getCount",
          toolName: "CounterPage.getCount",
          description: "Get the current count.",
          parameters: [],
          returnPoms: [],
        },
      ],
    });

    const runtime = createAymeRuntime(createPage());
    try {
      const instance = new CounterPage(undefined);
      registerPageObject(CounterPage, instance);
      await probeRegisteredPomMembers();

      const tool = listAvailablePomTools().find(
        (t) => t.name === "CounterPage.getCount"
      );
      if (!tool) throw new Error("Expected the getCount tool.");
      const result = await tool.execute({}, runContext());
      expect(result).toEqual({ settled: true, result: { total: 42 } });
    } finally {
      runtime.dispose();
    }
  });

  it("drops a non-JSON return value from a POM action", async () => {
    document.body.innerHTML = '<div id="app"><span>Content</span></div>';

    const nonJsonValue = { nested: document.createElement("div") };
    class PageObjectPage {
      constructor(readonly page: unknown) {}
      getElement() {
        return nonJsonValue;
      }
    }
    registerCompiledPom(PageObjectPage, {
      className: "PageObjectPage",
      members: [],
      components: [],
      tools: [
        {
          methodName: "getElement",
          toolName: "PageObjectPage.getElement",
          description: "Get an element.",
          parameters: [],
          returnPoms: [],
        },
      ],
    });

    const runtime = createAymeRuntime(createPage());
    try {
      const instance = new PageObjectPage(undefined);
      registerPageObject(PageObjectPage, instance);
      await probeRegisteredPomMembers();

      const tool = listAvailablePomTools().find(
        (t) => t.name === "PageObjectPage.getElement"
      );
      if (!tool) throw new Error("Expected the getElement tool.");
      const result = (await tool.execute({}, runContext())) as Record<
        string,
        unknown
      >;
      expect(result).toEqual({ settled: true });
    } finally {
      runtime.dispose();
    }
  });

  it("drops a returned Page Object class instance from a POM action", async () => {
    document.body.innerHTML = '<div id="app"><span>Content</span></div>';

    class ChildComponent {
      constructor(readonly name: string) {}
    }
    class ReturningPage {
      constructor(readonly page: unknown) {}
      getChild() {
        return new ChildComponent("widget");
      }
    }
    registerCompiledPom(ReturningPage, {
      className: "ReturningPage",
      members: [],
      components: [],
      tools: [
        {
          methodName: "getChild",
          toolName: "ReturningPage.getChild",
          description: "Get a child component.",
          parameters: [],
          returnPoms: ["ChildComponent"],
        },
      ],
    });

    const runtime = createAymeRuntime(createPage());
    try {
      const instance = new ReturningPage(undefined);
      registerPageObject(ReturningPage, instance);
      await probeRegisteredPomMembers();

      const tool = listAvailablePomTools().find(
        (t) => t.name === "ReturningPage.getChild"
      );
      if (!tool) throw new Error("Expected the getChild tool.");
      const result = (await tool.execute({}, runContext())) as Record<
        string,
        unknown
      >;
      expect(result).toEqual({ settled: true });
    } finally {
      runtime.dispose();
    }
  });
});
