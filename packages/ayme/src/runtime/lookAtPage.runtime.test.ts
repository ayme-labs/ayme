import { describe, expect, it } from "vitest";

import {
  hostOn,
  pageShowing,
  useChromium,
  lookAtPage,
} from "../../testing/nodeHost.testSupport";

useChromium();

describe("a look at the page of a Node Host", () => {
  it("captures a link whose accessible name starts and ends with a slash", async () => {
    const page = await pageShowing('<a id="home" href="/">/</a>');
    const ayme = await hostOn(page, []);

    const text = (await lookAtPage(ayme)).text;

    const homeRef = text.match(/(?:^|\s)(e\d+) link "\/"/)?.[1];
    if (!homeRef) throw new Error("Expected a Structural Ref for the link.");
    expect(await page.locator(`ayme-ref=${homeRef}`).getAttribute("id")).toBe(
      "home"
    );
  });
});
