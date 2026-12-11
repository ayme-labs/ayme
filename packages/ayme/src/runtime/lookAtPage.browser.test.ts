import { elementOfRef } from "../../testing/elementRefs.testSupport";
import { describe, expect, it } from "vitest";

import { lookAtPage } from "../../testing/agentCalls.testSupport";
import { AriaRefSchema } from "@ayme-dev/core/structural-observation";

describe("a look at the page in Chromium", () => {
  it("captures a link whose accessible name starts and ends with a slash", async () => {
    document.body.innerHTML = '<a id="home" href="/">/</a>';

    const { text } = await lookAtPage();

    const homeRef = text.match(/(?:^|\s)(e\d+) link "\/"/)?.[1];
    if (!homeRef) throw new Error("Expected a Structural Ref for the link.");
    expect(await elementOfRef(AriaRefSchema.parse(homeRef))).toBe(
      document.querySelector("#home")
    );
  });
});
