import { describe, expect, it } from "vitest";

import { askAvailability, askMember } from "./pageObjectCode";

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
