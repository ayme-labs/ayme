import { describe, expect, it } from "vitest";

import { selectionHighlight } from "../../navigation/domain";

// Unit tests: what a member selection highlights. When it is stale is
// staleSelection.test.ts's, and which runs are in its scope runScope.test.ts's.

describe("a member selection", () => {
  it("highlights the member's path: a locator's element, a collection's items", () => {
    expect(
      selectionHighlight({ kind: "member", path: "ListPage.newItemInput" })
    ).toEqual({ path: "ListPage.newItemInput" });
    expect(
      selectionHighlight({ kind: "member", path: "ListPage.items" })
    ).toEqual({ path: "ListPage.items" });
  });
});
