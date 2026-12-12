import { describe, expect, it } from "vitest";

import { markRefused, wasRefused } from "./run";

describe("a refusal's mark", () => {
  it("is on the error marked, which is returned as it is, and on no other", () => {
    const error = new Error("refused");

    expect(markRefused(error)).toBe(error);
    expect(wasRefused(error)).toBe(true);
    expect(wasRefused(new Error("refused"))).toBe(false);
  });

  it.each([null, undefined, "refused", 1])(
    "leaves %j as it is, marked by no one",
    (thrown) => {
      expect(markRefused(thrown)).toBe(thrown);
      expect(wasRefused(thrown)).toBe(false);
    }
  );
});
