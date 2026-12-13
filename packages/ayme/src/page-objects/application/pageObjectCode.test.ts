import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";

import { RuntimeStateError } from "../../shared";

import { ayme } from "../domain/decorators";
import { registerCompiledPom } from "./compiledPoms";
import {
  askAvailability,
  constructPageObject,
  askMember,
  askPresent,
  askRoot,
} from "./pageObjectCode";

const PROJECT = "/work/shop";

/** An instance whose `present` throws `thrown`. */
function throwing(thrown: unknown): object {
  class Page {}
  ayme({
    present: () => {
      throw thrown;
    },
  })(Page as never);
  return new Page();
}

/** An error whose stack is what `stack` reads. */
function withStack(stack: PropertyDescriptor): Error {
  return Object.defineProperty(new RangeError("odd stack"), "stack", stack);
}

describe("the location of a failure of Page Object Code", () => {
  it("is where the error was thrown in the project, when the project folder is given", async () => {
    const error = new RangeError("boom");
    error.stack = `RangeError: boom\n    at Page.present (${PROJECT}/ayme/pom/Page.ts:7:9)`;

    expect(
      (await askPresent(throwing(error), "Page", PROJECT)).failure
    ).toEqual({
      where: "Page",
      what: "present",
      error: "RangeError: boom",
      location: "ayme/pom/Page.ts:7",
    });
  });

  it("is left out of the failure without the project folder, or for a thrown value that is no Error", async () => {
    const error = new RangeError("boom");
    error.stack = `RangeError: boom\n    at Page.present (${PROJECT}/ayme/pom/Page.ts:7:9)`;

    expect((await askPresent(throwing(error), "Page")).failure).toStrictEqual({
      where: "Page",
      what: "present",
      error: "RangeError: boom",
    });
    expect(
      (await askPresent(throwing("boom"), "Page", PROJECT)).failure
    ).toStrictEqual({ where: "Page", what: "present", error: "boom" });
    expect(
      (await askPresent(throwing(null), "Page", PROJECT)).failure
    ).toStrictEqual({ where: "Page", what: "present", error: "null" });
  });

  it.each([
    ["null", { value: null }],
    ["not a string", { value: { frames: [] } }],
    [
      "a getter that throws",
      {
        get: () => {
          throw new Error("stack unreadable");
        },
      },
    ],
  ])(
    "is left out of the failure when the error's stack is %s, with no second throw",
    async (_, stack) => {
      const run = await askPresent(throwing(withStack(stack)), "Page", PROJECT);

      expect(run.failure).toStrictEqual({
        where: "Page",
        what: "present",
        error: "RangeError: odd stack",
      });
    }
  );

  it("is a failure of any kind of code when what it threw has no text", async () => {
    expect(
      (await askPresent(throwing(Object.create(null)), "Page")).failure
    ).toStrictEqual({
      where: "Page",
      what: "present",
      error: "an unreadable value",
    });
  });

  it("is given by a root predicate that throws too", async () => {
    class Page {}
    const error = new RangeError("no root");
    error.stack = `RangeError: no root\n    at root (${PROJECT}/ayme/pom/Page.ts:3:3)`;
    ayme({
      root: () => {
        throw error;
      },
    })(Page as never);

    const run = await askRoot(
      new Page(),
      "Page",
      (value): value is object => value !== null,
      PROJECT
    );

    expect(run?.failure).toMatchObject({
      what: "root",
      location: "ayme/pom/Page.ts:3",
    });
  });

  it("is given by a getter or a method of a child, and by an available predicate, that throws", async () => {
    const at = (name: string, line: number) =>
      Object.assign(new RangeError(name), {
        stack: `RangeError: ${name}\n    at x (${PROJECT}/ayme/pom/Page.ts:${line}:5)`,
      });
    const instance = {
      get title(): never {
        throw at("getter", 4);
      },
      rows: () => {
        throw at("method", 8);
      },
    };
    class Page {
      save() {}
    }
    ayme.action({
      available: () => {
        throw at("available", 12);
      },
    })(
      Page.prototype,
      "save",
      Object.getOwnPropertyDescriptor(Page.prototype, "save")!
    );

    const title = await askMember(
      instance,
      { memberName: "title", access: "getter" },
      "Page.title",
      PROJECT
    );
    const rows = await askMember(
      instance,
      { memberName: "rows", access: "method" },
      "Page.rows",
      PROJECT
    );
    const answers = await askAvailability(
      new Page(),
      "Page",
      [{ methodName: "save", toolName: "Page.save", parameters: [] }],
      PROJECT
    );

    expect(title.failure).toMatchObject({ location: "ayme/pom/Page.ts:4" });
    expect(rows.failure).toMatchObject({ location: "ayme/pom/Page.ts:8" });
    expect(answers.get("save")?.failure).toMatchObject({
      what: "available",
      location: "ayme/pom/Page.ts:12",
    });
  });
});

describe("reading a member as Page Object Code", () => {
  it("answers what a getter or a method gives, awaited, and the failure of one that throws or rejects", async () => {
    const instance = {
      get title() {
        return Promise.resolve("Draft");
      },
      rows: () => Promise.resolve([1, 2]),
      get broken(): never {
        throw new Error("no broken");
      },
    };

    expect(
      await askMember(
        instance,
        { memberName: "title", access: "getter" },
        "Page.title"
      )
    ).toEqual({ value: "Draft" });
    expect(
      await askMember(
        instance,
        { memberName: "rows", access: "method" },
        "Page.rows"
      )
    ).toEqual({ value: [1, 2] });
    expect(
      await askMember(
        instance,
        { memberName: "broken", access: "getter" },
        "Page.broken"
      )
    ).toEqual({
      failure: { where: "Page.broken", what: "getter", error: "no broken" },
    });
  });

  it("throws ayme's own error for a method that is not callable, which is no Page Object Code that failed", async () => {
    await expect(
      askMember(
        { rows: 3 },
        { memberName: "rows", access: "method" },
        "Page.rows"
      )
    ).rejects.toThrow("POM member rows is not callable.");
  });
});

describe("asking availability as Page Object Code", () => {
  it("asks nothing of an instance with no prototype", async () => {
    expect(
      await askAvailability(Object.create(null) as object, "Page", [
        { methodName: "save", toolName: "Page.save", parameters: [] },
      ])
    ).toEqual(new Map());
  });
});

describe("making a Page Object as Page Object Code", () => {
  const page = {} as Page;

  function throwing(thrown: unknown) {
    class Shop {
      constructor() {
        throw thrown;
      }
    }
    registerCompiledPom(Shop, {
      className: "Shop",
      members: [],
      tools: [],
      components: [],
    });
    return Shop;
  }

  it("answers the instance the constructor made, given the page", () => {
    class Shop {
      constructor(readonly page: Page) {}
    }
    registerCompiledPom(Shop, {
      className: "Shop",
      members: [],
      tools: [],
      components: [],
    });

    const run = constructPageObject(Shop, page);

    expect(run).toEqual({ value: expect.any(Shop) });
    expect((run as { value: Shop }).value.page).toBe(page);
  });

  it("answers the failure of a constructor that throws, naming its class, with its location in the project", () => {
    const error = new RangeError("no basket");
    error.stack = `RangeError: no basket\n    at new Shop (${PROJECT}/ayme/pom/Shop.ts:6:11)`;

    expect(constructPageObject(throwing(error), page, PROJECT)).toEqual({
      failure: {
        where: "Shop",
        what: "constructor",
        error: "RangeError: no basket",
        location: "ayme/pom/Shop.ts:6",
      },
      thrown: error,
    });
    expect(constructPageObject(throwing("boom"), page)).toStrictEqual({
      failure: { where: "Shop", what: "constructor", error: "boom" },
      thrown: "boom",
    });
  });

  it("answers a constructor that throws a value with no text as a failure too, keeping the value", () => {
    const bare = Object.create(null) as object;

    expect(constructPageObject(throwing(bare), page)).toStrictEqual({
      failure: {
        where: "Shop",
        what: "constructor",
        error: "an unreadable value",
      },
      thrown: bare,
    });
  });

  it("throws ayme's own error for a class the build did not compile, which is no Page Object Code that failed", () => {
    class Uncompiled {}

    expect(() => constructPageObject(Uncompiled, page)).toThrow(
      RuntimeStateError
    );
  });
});
