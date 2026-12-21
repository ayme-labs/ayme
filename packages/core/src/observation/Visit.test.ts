import { describe, expect, it } from "vitest";

import { VisitIdSchema } from "./Visit";

describe("VisitIdSchema", () => {
  it("accepts a visit id", () => {
    expect(VisitIdSchema.parse("visit_12")).toBe("visit_12");
  });

  it.each(["visit_", "visit_a", "xvisit_1", "visit_1x"])(
    "rejects %s",
    (value) => {
      expect(VisitIdSchema.safeParse(value).success).toBe(false);
    }
  );
});
