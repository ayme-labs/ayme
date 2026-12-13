import { describe, expect, it, vi } from "vitest";

import { executeTopLevelRun } from "./run";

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
});
