import { describe, expect, it, vi } from "vitest";

import { executeTopLevelRun, markFailedAfterFullLoad } from "./run";

describe("a top-level Run's settle wait", () => {
  it("is skipped by a read, which answers as soon as it has read", async () => {
    const settle = vi.fn(async () => {});

    await expect(
      executeTopLevelRun({ reads: true }, async () => "tree", settle)
    ).resolves.toBe("tree");
    expect(settle).not.toHaveBeenCalled();
  });

  it("follows an action before it answers", async () => {
    const order: string[] = [];

    await executeTopLevelRun(
      { reads: false },
      async () => void order.push("action"),
      async () => void order.push("settle")
    );
    expect(order).toEqual(["action", "settle"]);
  });

  it.each([
    ["an Error", new Error("The next page refused.")],
    ["a value that is not an Error", "The next page refused."],
  ])(
    "is skipped when the action throws %s after the full load it started, with the text it threw",
    async (_, thrown) => {
      const settle = vi.fn(async () => {});

      const failure: unknown = await executeTopLevelRun(
        { reads: false },
        () => Promise.reject(markFailedAfterFullLoad(thrown)),
        settle
      ).catch((error: unknown) => error);

      expect(String(failure)).toContain("The next page refused.");
      expect(settle).not.toHaveBeenCalled();
    }
  );
});
