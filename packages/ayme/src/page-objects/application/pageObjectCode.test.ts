import { describe, expect, it } from "vitest";

import { ayme } from "../domain/decorators";
import { askPresent, askRoot } from "./pageObjectCode";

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
});
